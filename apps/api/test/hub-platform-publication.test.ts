import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateResponse } from '@platfolio/api-contract';
import { readProductContract } from '@platfolio/api-contract/product';
import { MemoryStore, PostgresStore } from '@platfolio/contracts';
import { publicCatalog } from '@platfolio/catalog';
import { releasePublications, type ReleasePublicationReview } from '@platfolio/deployments/release-publications';
import { applyMigrations, dropSchema } from '../../../packages/contracts/src/migrations.ts';
import { prepareTaggedPlatformRelease } from '../../../packages/deployments/src/tagged-platform-release.ts';
import { bindTaggedPlatformAutomation, hubPlatformPublication } from '../src/hub-platform-publication.ts';

const origin = 'https://hub.example.test';
const installation = 'fixture-hub';
const tag = '1.4.0';
const nextTag = '1.4.1';
const workflow = '.github/workflows/marketplace.yml';
const workflowDigest = 'sha256:' + '2a'.repeat(32);
const integrationDigest = 'sha256:' + '3a'.repeat(32);
const repo = 'example/widget';
const tree = '1'.repeat(40);
const commits = ['2'.repeat(40), '3'.repeat(40)];
const image = 'ghcr.io/example/widget@sha256:' + '1a2b'.repeat(16);
const path = 'compose.platfolio.yaml';
const compose = `services:
  web:
    image: ${image}
    expose: [4000]
    volumes: [widget-data:/var/lib/widget]
    environment:
      PORT: "4000"
      APP_SECRET:
    x-platfolio:
      public: true
      healthPath: /health/ready
volumes:
  widget-data: {}
`;
const contractFiles = ['sitemap', 'openapi', 'mcp'] as const;
const contract = readProductContract(Object.fromEntries(contractFiles.map(name =>
  [name, readFileSync('design/' + name + '.yaml', 'utf8')])) as Record<typeof contractFiles[number], string>);

function githubSource() {
  let commit = commits[0]!;
  let mode = '100644';
  let text = compose;
  const request: typeof fetch = async input => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://api.github.com');
    const endpoint = url.pathname.split('/').slice(4).join('/');
    const blob = createHash('sha1').update('blob ' + Buffer.byteLength(text) + '\0').update(text).digest('hex');
    const selectedCommit = endpoint === 'git/commits/' + commits[1] ? commits[1] : commit;
    const response = new Map<string, object>([
      ['', { id: 823, full_name: repo, visibility: 'public', private: false }],
      ['git/ref/tags/' + tag, { ref: 'refs/tags/' + tag, object: { type: 'commit', sha: commit } }],
      ['git/ref/tags/' + nextTag, { ref: 'refs/tags/' + nextTag, object: { type: 'commit', sha: commits[1] } }],
      ['git/commits/' + selectedCommit, { sha: selectedCommit, tree: { sha: tree } }],
      ['git/trees/' + tree, { sha: tree, tree: [{ path, type: 'blob', mode, size: Buffer.byteLength(text), sha: blob }] }],
      ['git/blobs/' + blob, { sha: blob, encoding: 'base64', size: Buffer.byteLength(text), content: Buffer.from(text).toString('base64') }],
    ]).get(endpoint);
    return response ? Response.json(response) : new Response(null, { status: 404 });
  };
  return { request, move() { commit = commits[1]!; }, replace(contents: string) { text = contents; }, symlink() { mode = '120000'; } };
}
const listing = { slug: 'widget', kind: 'shared_service', title: 'Widget', summary: 'A portable shared widget.' } as const;
const selection = { repository: repo, tag, composePath: path };

test('tagged Compose requires an exact regular file and image digest', async () => {
  const source = githubSource();
  const compiled = await prepareTaggedPlatformRelease(selection, listing, source.request);
  assert.deepEqual(compiled.refs, [image]);
  assert.match(compiled.recipe.compose, /widget-data:\/var\/lib\/widget/);
  assert.equal(compiled.recipe.inputs.find(({ name }) => name === 'APP_SECRET')?.kind, 'secret');
  source.replace(compose.replace(image, 'ghcr.io/example/widget:latest'));
  await assert.rejects(prepareTaggedPlatformRelease(selection, listing, source.request), /immutable public image/);
  source.replace(compose);
  source.symlink();
  await assert.rejects(prepareTaggedPlatformRelease(selection, listing, source.request), /GitHub could not verify/);
});

async function exercise(store: MemoryStore | PostgresStore, source = githubSource(), move = false, automated = false) {
  const owner = await store.resolvePerson({ issuer: origin, subject: 'owner' });
  assert.ok(owner.ok);
  const scope = { teamId: 'publisher-team', personId: owner.value.person.id };
  assert.ok((await store.seedInstallationTeam({ id: scope.teamId, personId: scope.personId, name: 'publisher' })).ok);
  let activeRevision = 4;
  const prepared = hubPlatformPublication(store, installation,
    (selection, listing) => prepareTaggedPlatformRelease(selection, listing, source.request), async reference => reference === image,
    automated ? async (teamId, proof) => {
      if (teamId !== scope.teamId) return;
      const claims = proof ? { repository: repo, repository_id: '823', event_name: 'push', ref_type: 'tag',
        ref: 'refs/tags/' + nextTag, workflow_ref: repo + '/' + workflow + '@refs/tags/' + nextTag,
        sha: commits[1], workflow_sha: commits[1] } : undefined;
      if (proof && (proof.token !== 'valid-test-workflow' ||
          !proof.audience.startsWith(origin + '/api/v2/publishing/github/platform-releases#' + teamId + '/'))) return;
      return { revision: activeRevision, bundleDigest: integrationDigest, ...(claims ? { claims } : {}) };
    } : undefined, async (_source, path) => path === workflow ? workflowDigest : undefined);
  const publications = releasePublications(store, origin, installation, prepared);
  const created = await publications.writeListing(scope, listing, randomUUID());
  assert.ok('body' in created && created.status === 201);
  const request = { listingId: created.body.id, taggedCompose: selection, delivery: 'public_upstream', visibility: 'published',
    ...(automated ? { automation: { workflow, tagPrefix: '1.4.' } } : {}) } as const;
  assert.equal((await publications.createDraft({ ...scope, personId: 'other' }, request, randomUUID())).status, 404);
  const drafted = await publications.createDraft(scope, request, randomUUID());
  assert.ok('body' in drafted && drafted.status === 201);
  assert.ok(validateResponse(contract.api, 'draftRelease', 201, drafted.body).ok);
  const planned = await publications.plan(scope, { draftReleaseId: drafted.body.id, expectedPinDigest: drafted.body.pin.digest }, randomUUID());
  assert.ok('body' in planned && planned.status === 201);
  const { id, digest } = planned.body;
  assert.ok(validateResponse(contract.api, 'planPublication', 201, planned.body).ok);
  assert.equal(planned.body.scope.environment, undefined);
  assert.equal(planned.body.publication?.taggedCompose?.commit, commits[0]);
  assert.deepEqual(await store.readMarketplaceCatalogPublications(), []);
  const review = await store.readWorkspaceReview(id, scope.personId);
  assert.ok(review);
  const document = review.document as ReleasePublicationReview;
  assert.equal((await publications.apply(document, review, randomUUID())).status, 409);
  const approval = randomUUID();
  const approved = await store.approveWorkspaceReview(id, scope.personId, digest, approval, new Date().toISOString());
  assert.ok(approved);
  if (move) source.move();
  assert.equal((await publications.apply(document, approved, approval)).status, 202);
  await publications.close();
  const operation = await publications.readSubmission(document, approved);
  const found = await store.readMarketplaceCatalogPublications();
  if (move) {
    assert.equal(operation?.body.state, 'failed');
    assert.deepEqual(found, []);
    return;
  }
  assert.equal(operation?.body.state, 'succeeded');
  const [record] = found;
  assert.ok(record);
  assert.deepEqual(record.descriptor.images, [image]);
  assert.equal(publicCatalog(found).getPlatformRelease(record.platform.id, record.releaseId)?.version, tag);
  assert.equal((await publications.apply(document, approved, approval)).status, 202);
  assert.deepEqual(await store.readMarketplaceCatalogPublications(), found);
  if (automated) {
    const route = bindTaggedPlatformAutomation(contract, prepared, origin);
    const post = (token: string, tag: string) => route.request(new Request(origin + route.path, { method: 'POST', headers: {
      Authorization: 'Bearer ' + token, 'Content-Type': 'application/json',
    }, body: JSON.stringify({ teamId: scope.teamId, platformId: record.platform.id, tag }) }));
    assert.equal((await post('unverified', nextTag)).status, 401);
    assert.equal((await post('valid-test-workflow', '3.0.0')).status, 404);
    const first = await post('valid-test-workflow', nextTag);
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), await (await post('valid-test-workflow', nextTag)).json());
    const [latest, original] = (await store.readMarketplaceCatalogPublications())
      .sort((left, right) => right.descriptor.version.localeCompare(left.descriptor.version));
    assert.deepEqual(original, record);
    assert.equal(latest?.descriptor.version, nextTag);
    assert.deepEqual(latest?.descriptor.images, [image]);
    activeRevision++;
    assert.equal((await post('valid-test-workflow', nextTag)).status, 401);
  }

}

test('hub owner approves and publishes the exact release without a deployment or paired spoke', async () => {
  await exercise(new MemoryStore());
});
test('a reviewed automatic policy scopes CI to the exact workflow, tag sequence and enabled integration pin', async () => {
  await exercise(new MemoryStore(), githubSource(), false, true);
});
test('a moved Git tag cannot finalize an already reviewed publication', async () => {
  await exercise(new MemoryStore(), githubSource(), true);
});
test('PostgreSQL records the same approved hub catalog release', { skip: !process.env.PLATFOLIO_DB_URL }, async () => {
  const connectionString = process.env.PLATFOLIO_DB_URL!;
  const schema = 'test_hub_publication_' + randomUUID().replaceAll('-', '');
  await applyMigrations({ connectionString, schema });
  const store = new PostgresStore({ connectionString, schema });
  try {
    await exercise(store, githubSource(), false, true);
  } finally {
    await store.close();
    await dropSchema(connectionString, schema);
  }
});
