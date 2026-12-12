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
  sitemap: readFileSync('docs/sitemap.yaml', 'utf8'), openapi: readFileSync('docs/openapi.yaml', 'utf8'), mcp: readFileSync('docs/mcp.yaml', 'utf8'),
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
  const retained = await publications.createDraft(scope, { ...selected, delivery: 'hub_registry' }, 'retained-draft-key');
  assert.ok('body' in retained);
  const retainedPlan = await publications.plan(scope, { ...request, draftReleaseId: retained.body.id }, 'retained-plan-key');
  assert.ok('body' in retainedPlan);
  assert.deepEqual(retainedPlan.body.blockers, []);
  assert.equal(retainedPlan.body.publication?.delivery, 'hub_registry');
  assert.deepEqual(await store.readMarketplaceCatalogPublications(), []);
  await publications.writeListing(scope, { ...listingInput, summary: 'Changed draft.' }, 'update-request-key',
    { id: listing.body.id, previousRevision: listing.etag });
  assert.equal((await publications.plan(scope, request, 'stale-request-key')).status, 409);
});
