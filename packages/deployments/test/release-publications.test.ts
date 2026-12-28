import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateResponse } from '@platfolio/api-contract';
import { readProductContract } from '@platfolio/api-contract/product';
import { MemoryStore } from '@platfolio/contracts';
import type { AppBuild } from '../../contracts/src/app-build.ts';
import type { AppDraft } from '../../contracts/src/app-draft.ts';
import type { AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import type { AppEnvironmentDraft } from '../../contracts/src/app-environment.ts';
import { appSourcePin } from '../src/app-drafts.ts';
import type { DeploymentReview } from '../src/deployment-reviews.ts';
import { compileHostingPlan } from '../src/hosting-plan.ts';
import { releasePublications } from '../src/release-publications.ts';
import { verifiedBuildPin } from '../src/verified-build.ts';

const origin = 'https://workspace.example.test';
const teamId = 'release-owner-team';
const installationId = 'private-spoke';
const environment = 'staging';
const timestamp = new Date().toISOString();
const service = 'web';
const digest = 'sha256:' + 'e30a'.repeat(16);
const repository = 'docker.io/platfolio-fixtures/web';
const privateRepository = 'private-registry.example.test/scope/web';
const source = 'services:\n  web:\n    build: .\n    expose: [4000]\n    environment: { APP_SECRET: "\${APP_SECRET}" }\n';
const contract = readProductContract({
  sitemap: readFileSync('design/sitemap.yaml', 'utf8'), openapi: readFileSync('design/openapi.yaml', 'utf8'), mcp: readFileSync('design/mcp.yaml', 'utf8'),
});

test('a local publication review freezes the exact image and recipe, and omits the publisher configuration', async () => {
  const store = new MemoryStore();
  const owner = await store.resolvePerson({ issuer: origin, subject: 'owner' });
  assert.ok(owner.ok);
  const personId = owner.value.person.id;
  const scope = { teamId, personId };
  assert.equal((await store.seedInstallationTeam({ id: teamId, name: 'publisher', personId })).ok, true);
  const definition = 'sha256:' + createHash('sha256').update(source).digest('hex');
  const git = { repository: 'platfolio-fixtures/web', commit: 'a'.repeat(40), tag: '1.0.0-rc.1', composePath: 'compose.yaml' };
  const id = randomUUID();
  const app: AppDraft = { id, teamId, authorId: personId, operationId: randomUUID(), slug: 'example-web', displayName: 'Example Web',
    requestDigest: definition, inputDigest: definition, createdAt: timestamp, kind: 'hosted_application',
    compose: { digest: definition, text: source, filename: 'compose.yaml', repositorySource: git } };
  await store.reserveAppDraft(app);
  const mapping: AppEnvironmentDraft = { teamId, appId: id, name: environment, revision: '"env"', mappings: { definitionDigest: definition,
    services: [{ service, runtime: 'container', exposure: 'https', containerPort: 4000, volumes: [], inputs: [
      { source: 'secret', name: 'APP_SECRET', input: 'APP_SECRET' }, { source: 'variable', name: 'APP_ORIGIN', input: 'APP_ORIGIN' },
    ] }] }, nonsecretValues: [{ name: 'APP_ORIGIN', value: 'https://private-service.example.test' }] };
  const compiled = compileHostingPlan(app, mapping, () => privateRepository + ':verified@' + digest);
  assert.deepEqual(compiled.issues, []);
  assert.ok(compiled.plan);
  const build: AppBuild = { id: randomUUID(), appId: id, teamId, actorId: personId, environment, createdAt: timestamp, updatedAt: timestamp,
    nextCheck: timestamp, revision: 2, attempt: 1, requestKey: '1'.repeat(64), state: 'succeeded', source: { ...git, workflow: 'build.yaml' },
    composeDigest: definition, definitionCommit: git.commit, pinDigest: appSourcePin(app.compose)!.digest,
    upstream: { web: repository + '@' + digest }, verifiedArtifacts: { verifiedAt: timestamp,
      artifacts: [{ service, repository: privateRepository, digest, mediaType: 'application/vnd.oci.image.manifest.v1+json' }] } };
  const pin = verifiedBuildPin(build)!;
  const deployment = randomUUID();
  const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
  const review = { kind: 'deployment', buildId: build.id, mappingRevision: mapping.revision, providerPlan: compiled.plan,
    plan: { id: deployment, action: 'deploy', digest: pin.digest, scope: { installationId, teamId, environment, appId: id }, proposed: pin,
      expiresAt, approval: 'human', blockers: [], changes: [] } } satisfies DeploymentReview;
  await store.reserveWorkspaceReview({ id: deployment, teamId, actorId: personId, requestKey: '2'.repeat(64),
    digest: pin.digest, intentDigest: pin.digest, expiresAt, document: review });
  const record: AppDeploymentRecord = { id: deployment, teamId, actorId: personId, appId: id, environment, action: 'deploy',
    state: 'succeeded', createdAt: timestamp, updatedAt: timestamp, revision: 1, attempts: 1,
    observed: [{ service, digest, deploymentId: 'provider-deploy' }] };
  const described = Object.assign(store, {
    async readAppBuild(buildId: string) { return buildId === build.id ? build : undefined; },
    async readAppDeploymentEvidence(address: { id: string }) {
      if (address.id === deployment) return { record, review };
    },
  });
  let publicChecks = 0;
  const publications = releasePublications(described, origin, installationId, {
    hubRegistry: 'marketplace-registry.example.test',
    async submit() { return assert.fail('A publication plan must leave the image in the spoke until approval'); },
    async checkPublicImage(image) {
      publicChecks++;
      return image === repository + '@' + digest;
    },
  });
  const listingInput = { slug: app.slug, title: app.displayName, kind: app.kind, summary: 'A fixture app.' };
  const listing = await publications.writeListing(scope, listingInput, 'listing-request-key');
  assert.ok('body' in listing && listing.status === 201);
  assert.equal(validateResponse(contract.api, 'createListing', 201, listing.body).ok, true);
  const selected = { listingId: listing.body.id, deploymentId: deployment, delivery: 'public_upstream', visibility: 'published' } as const;
  assert.equal((await publications.createDraft({ ...scope, personId: 'outsider' }, selected, 'draft-request-key')).status, 404);
  assert.equal((await publications.createDraft(scope, { ...selected, deploymentId: randomUUID() }, 'draft-request-key')).status, 404);
  const draft = await publications.createDraft(scope, selected, 'draft-request-key');
  assert.ok('body' in draft && draft.status === 201);
  assert.equal(validateResponse(contract.api, 'draftRelease', 201, draft.body).ok, true);
  assert.equal(draft.body.version, git.tag);
  const request = { draftReleaseId: draft.body.id, expectedPinDigest: pin.digest };
  const plan = await publications.plan(scope, request, 'plan-request-key');
  assert.ok('body' in plan && plan.status === 201);
  assert.equal(validateResponse(contract.api, 'planPublication', 201, plan.body).ok, true);
  const projection = plan.body.publication!;
  assert.equal(publicChecks, 1);
  assert.equal(projection.images?.[0]?.repository, repository);
  assert.equal(projection.images?.[0]?.digest, digest);
  assert.doesNotMatch(JSON.stringify(projection), /private-registry|private-service|provider-deploy/);
  assert.match(projection.recipe!.compose, /APP_SECRET: \$\{APP_SECRET\}/);
  assert.equal(projection.recipe?.inputs.find(({ name }) => name === 'APP_SECRET')?.kind, 'secret');
  assert.deepEqual(await publications.plan(scope, request, 'plan-request-key'), plan);
  assert.deepEqual(await store.readMarketplaceCatalogPublications(), []);
  assert.equal((await publications.plan(scope, { ...request, expectedPinDigest: 'sha256:' + '0'.repeat(64) }, 'stale-request-key')).status, 409);
  const retained = await publications.createDraft(scope, { ...selected, delivery: 'hub_registry', offer: 'maintenance' }, 'retained-draft-key');
  assert.ok('body' in retained);
  const retainedPlan = await publications.plan(scope, { ...request, draftReleaseId: retained.body.id }, 'retained-plan-key');
  assert.ok('body' in retainedPlan);
  assert.deepEqual(retainedPlan.body.blockers, []);
  assert.equal(retainedPlan.body.publication?.delivery, 'hub_registry');
  assert.equal(retainedPlan.body.publication?.offer, 'maintenance');
  assert.deepEqual(await store.readMarketplaceCatalogPublications(), []);
  await publications.writeListing(scope, { ...listingInput, summary: 'Changed draft.' }, 'update-request-key',
    { id: listing.body.id, previousRevision: listing.etag });
  assert.equal((await publications.plan(scope, request, 'stale-request-key')).status, 409);
});

test('source publication observes the approved run after a lost dispatch reply', async () => {
  const store = new MemoryStore();
  const owner = await store.resolvePerson({ issuer: origin, subject: 'source-owner' });
  assert.ok(owner.ok);
  const personId = owner.value.person.id;
  const scope = { teamId, personId };
  assert.ok((await store.seedInstallationTeam({ id: teamId, name: 'publisher', personId })).ok);
  const definition = 'sha256:' + createHash('sha256').update(source).digest('hex');
  const git = { repository: 'platfolio-fixtures/source-starter', commit: 'a'.repeat(40), tag: '0.1.0', composePath: 'compose.yaml' };
  const app: AppDraft = { id: randomUUID(), teamId, authorId: personId, operationId: randomUUID(),
    slug: 'source-starter', displayName: 'Source starter', requestDigest: definition, inputDigest: definition,
    createdAt: timestamp, kind: 'starter_template', compose: { digest: definition, text: source, filename: 'compose.yaml', repositorySource: git } };
  await store.reserveAppDraft(app);
  const workflow = '.github/workflows/build.yaml';
  const materials = { repository: git.repository, repositoryId: 967, commit: git.commit,
    compose: { path: git.composePath, digest: definition }, overrides: [], profiles: [],
    publicationWorkflow: workflow, workflows: [{ path: workflow, digest }] };
  let dispatches = 0;
  let observations = 0;
  let submissions = 0;
  let approved: string;
  const service = releasePublications(store, origin, installationId, {
    async checkPublicSource(selection) {
      assert.equal(selection.tag, git.tag);
      assert.equal(selection.commit, git.commit);
      return materials;
    },
    sourceCi: {
      async dispatch(command) {
        dispatches++;
        assert.equal(command.buildId, approved);
        assert.equal(command.workflow, 'build.yaml');
        assert.equal(command.tag, git.tag);
        return { state: 'unconfirmed' };
      },
      async observe(command) {
        observations++;
        assert.equal(command.buildId, approved);
        assert.equal(command.commit, git.commit);
        return { state: 'built', repositoryId: observations === 1 ? 123 : materials.repositoryId, runId: 182 };
      },
    },
    async submit() {
      submissions++;
      assert.equal(observations, 2);
      return { status: 200, release: { id: 'source-release', listingId: 'public-starter', version: git.tag, kind: 'starter_template',
        pin: { kind: 'source', digest, sourceCommit: git.commit, composeDigest: definition },
        status: 'published', delivery: 'source', sourceMaterials: materials } };
    },
  });
  const listing = await service.writeListing(scope, {
    slug: app.slug, title: app.displayName, kind: app.kind, summary: 'A reviewed starter.',
  }, randomUUID());
  assert.ok('body' in listing);
  const draft = await service.createDraft(scope, { listingId: listing.body.id, pin: appSourcePin(app.compose)!,
    version: git.tag, delivery: 'source' }, randomUUID());
  assert.ok('body' in draft);
  const result = await service.plan(scope, { draftReleaseId: draft.body.id, expectedPinDigest: draft.body.pin.digest }, randomUUID());
  assert.ok('body' in result);
  assert.deepEqual(result.body.blockers, []);
  assert.deepEqual(result.body.publication?.sourceMaterials, materials);
  assert.equal(dispatches, 0);
  approved = result.body.id;
  const approval = randomUUID();
  const saved = await store.approveWorkspaceReview(approved, personId, result.body.digest, approval, new Date().toISOString());
  assert.ok(saved);
  const review = saved.document as Parameters<typeof service.apply>[0];
  async function status(expected: string) {
    for (let attempt = 0; attempt < 25; attempt++) {
      const read = await service.readSubmission(review, saved!);
      if (read?.body.state === expected) return read.body;
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    assert.fail('The publication did not reach ' + expected);
  }
  await service.apply(review, saved, approval);
  await status('uncertain');
  await service.apply(review, saved, approval, true);
  await status('uncertain');
  assert.equal(submissions, 0);
  await service.apply(review, saved, approval, true);
  const finished = await status('succeeded');
  assert.equal(finished.evidence[0]?.link?.href, 'https://github.com/' + git.repository + '/actions/runs/182');
  assert.equal(dispatches, 1);
  assert.equal(submissions, 1);
  assert.equal((await service.apply(review, saved, approval, true)).status, 202);
  assert.equal(submissions, 1);
  await store.close();
});
