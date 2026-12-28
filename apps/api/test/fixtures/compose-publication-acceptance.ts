import { listingDecisionWorker, verifyListingDecisionGateways } from './listing-decision-acceptance.ts';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { CustomerHostingCommand } from '@platfolio/contracts';
import type { createProductClient } from '@platfolio/ui/sdk';
import { approvedArtifactNamespace } from '../../../../packages/contracts/src/marketplace-publication.ts';
import { registryBuildNamespace } from '../../../../packages/contracts/src/spoke-registry-key.ts';
import { sourcePromotionProvider } from './source-promotion.ts';

const repository = 'platfolio-fixtures/publisher';
const sourceTag = '1.2.0-rc.1';
const composePath = 'infra/compose.yaml';
const sourceCommit = 'ce'.repeat(20);
const slug = 'compose-release';
const releaseNotes = 'Verified web and worker images from the same Compose release.';
const digest = 'sha256:' + '9fca'.repeat(16);
const workerDigest = 'sha256:' + '9fcb'.repeat(16);
const upstream = 'docker.io/platfolio-fixtures/publisher';
const image = upstream + '@' + digest;
const privateImage = 'source-registry.example.test/platform/worker@' + workerDigest;
const text = 'services:\n  web:\n    build: .\n    expose: [4000]\n  worker:\n    image: ' + privateImage + '\n';
export const publicationRegistry = 'marketplace.fixture.test';
const retained = [{ service: 'worker', digest: workerDigest }];
const publishedWorker = publicationRegistry + '/' + approvedArtifactNamespace(slug, sourceTag, retained) + '/worker';

const starterRepository = 'platfolio-fixtures/publisher-starter';
const starterSlug = 'publisher-starter';
const starterWorkflow = '.github/workflows/build.yaml';
const starterText = 'services:\n  web:\n    build: .\n    expose: [4000]\n';
const starterMaterials = {
  repository: starterRepository, repositoryId: 977, commit: sourceCommit,
  compose: { path: composePath, digest: 'sha256:' + createHash('sha256').update(starterText).digest('hex') },
  overrides: [], profiles: [], workflows: [{ path: starterWorkflow, digest }], publicationWorkflow: starterWorkflow,
};

export function composePublicationWorker(teamId: string) {
  const provider = sourcePromotionProvider('compose');
  const decisions = listingDecisionWorker();
  const builds = new Map<string, string>();
  let gathers = 0;
  let checks = 0;
  let submits = 0;
  let starterDispatches = 0;
  let starterObservations = 0;
  let starterSubmissions = 0;
  let sourceBuildId: string | undefined;
  const source = { repository, tag: sourceTag, commit: sourceCommit, composePath };
  const composeResponse = (repository: string, text: string,
    request: Extract<CustomerHostingCommand, { action: 'github-compose-source' }>['body']) => {
    const path = 'hostingDefaultsPath' in request ? request.hostingDefaultsPath : undefined;
    return Response.json({ ...source, repository, text,
      ...(path ? { hostingDefaults: { state: 'missing', filename: path } } : {}) });
  };
  return {
    counts: () => ({ gathers, checks }),
    submissionCalls: () => submits,
    decisions,
    starterActivity: () => ({ dispatches: starterDispatches, observations: starterObservations, submissions: starterSubmissions }),
    reply(command: CustomerHostingCommand) {
      const decision = decisions.reply(command);
      if (decision) return decision;
      if (command.action === 'github-compose-source' && command.body.repository === starterRepository) {
        return composeResponse(starterRepository, starterText, command.body);
      }
      if (command.action === 'github-public-tag' && command.body.repository === starterRepository) {
        assert.equal(command.body.commit, starterMaterials.commit);
        assert.equal(command.body.tag, sourceTag);
        return Response.json(starterMaterials);
      }
      if (command.action === 'github-build-dispatch' && command.body.repository === starterRepository) {
        starterDispatches++;
        sourceBuildId = command.body.buildId;
        assert.equal(command.body.workflow, 'build.yaml');
        return Response.json({ state: 'unconfirmed' });
      }
      if (command.action === 'github-build-observe' && command.body.repository === starterRepository) {
        assert.equal(command.body.buildId, sourceBuildId);
        starterObservations++;
        return Response.json({ state: 'built', repositoryId: starterMaterials.repositoryId, runId: 875 });
      }
      if (command.action === 'github-compose-source' && command.body.repository === repository) {
        return composeResponse(repository, text, command.body);
      }
      if (command.action === 'github-release-image' && command.body.source.repository === repository) {
        assert.equal(command.body.service, 'web');
        assert.deepEqual(command.body.source, source);
        return Response.json({ service: 'web', image });
      }
      if (command.action === 'registry-resolve-source-image' && [image, privateImage].includes(command.body.image)) {
        return Response.json({ image: command.body.image });
      }
      if (command.action === 'registry-collect-source-image' && command.body.app === slug) {
        const service = command.body.service;
        const expectedImage = service === 'worker' ? privateImage : image;
        assert.equal(command.body.image, expectedImage);
        gathers++;
        return Response.json({ upstream: expectedImage, verifiedAt: new Date().toISOString(), artifact: { service,
          digest: service === 'worker' ? workerDigest : digest,
          repository: 'registry.fixture.test/' + registryBuildNamespace(teamId, slug) + '/' + service, mediaType: 'application/vnd.oci.image.manifest.v1+json' } });
      }
      if (command.action === 'marketplace-submit-release') {
        const { projection } = command.body;
        const reviewed = projection as components['schemas']['ReleasePublicationProjection'];
        if (reviewed.delivery === 'source') {
          starterSubmissions++;
          assert.equal(command.body.planId, sourceBuildId);
          assert.equal(starterObservations, 1);
          assert.deepEqual(reviewed.sourceMaterials, starterMaterials);
          assert.equal(reviewed.images, undefined);
          return Response.json({ id: 'fixture-approved-starter', listingId: 'fixture-starter-listing', version: sourceTag,
            status: 'published', kind: 'starter_template', delivery: 'source', sourceMaterials: starterMaterials,
            pin: { kind: 'source', digest, sourceCommit, composeDigest: starterMaterials.compose.digest } });
        }
        submits++;
        assert.equal(reviewed.version, sourceTag);
        assert.equal(reviewed.listing.kind, 'shared_service');
        assert.equal(reviewed.delivery, 'mixed');
        assert.equal(reviewed.images?.find(({ service }) => service === 'worker')?.repository, publishedWorker);
        assert.doesNotMatch(JSON.stringify(reviewed), /source-registry\.example\.test|registry\.fixture\.test|sourceCommit/);
        if (submits === 1) return Response.json({ error: 'Hub timeout' }, { status: 503 });
        return Response.json({ id: 'fixture-approved-release', listingId: 'fixture-published-listing', version: sourceTag,
          status: 'published', kind: 'shared_service', delivery: 'mixed', publishedAt: new Date().toISOString(),
          pin: { kind: 'release', digest, releaseId: 'fixture-approved-release', recipeDigest: reviewed.recipe!.digest,
            images: [{ service: 'web', digest }, ...retained] } });
      }
      if (command.action === 'registry-check-public-image' && command.body.image === image) {
        checks++;
        return Response.json(true);
      }
      if (command.action === 'hosting-apply' && command.body.target.name === slug) {
        if (command.body.target.build) builds.set(command.body.target.id, command.body.target.build.id);
        return provider.reply(command);
      }
      if (command.action === 'hosting-observe' && command.body.name === slug && builds.has(command.body.id)) return provider.reply(command);
    },
  };
}

export async function verifyComposePublication(client: ReturnType<typeof createProductClient>, mcp: Client, teamId: string,
  headers: { Authorization: string }, outside: { Authorization: string }, worker: ReturnType<typeof composePublicationWorker>) {
  const header = (key = randomUUID()) => ({ 'Idempotency-Key': key });
  const created = await client.POST('/teams/{teamId}/apps', {
    headers, params: { path: { teamId }, header: header() }, body: { slug, displayName: 'Compose release',
      source: { kind: 'compose', repository, tag: sourceTag, composePath } },
  });
  assert.equal(created.response.status, 202, JSON.stringify(created.error));
  const app = { teamId, appId: created.data!.scope.appId! };
  const environment = 'production';
  const target = { ...app, environment };
  assert.equal((await client.POST('/teams/{teamId}/apps/{appId}/environments', {
    headers, params: { path: app, header: header() }, body: { name: environment },
  })).response.status, 201);
  const mappings = '/teams/{teamId}/apps/{appId}/environments/{environment}/hosting-mappings' as const;
  const configuration = await client.GET(mappings, { headers, params: { path: target } });
  assert.ok(configuration.data);
  const definitionDigest = configuration.data.mappings.definitionDigest;
  const updated = await client.PUT(mappings, { headers, params: { path: target, header: { ...header(), 'If-Match': configuration.data.revision } },
    body: { definitionDigest, connectionId: 'railway', services: [
      { service: 'web', runtime: 'container', exposure: 'https', containerPort: 4000, imageSource: { kind: 'publisher_release' }, inputs: [], volumes: [] },
      { service: 'worker', runtime: 'container', exposure: 'private', imageSource: { kind: 'compose_image' }, inputs: [], volumes: [] },
    ] },
  });
  assert.ok(updated.data, JSON.stringify(updated.error));
  const buildKey = randomUUID();
  const body = { definitionDigest, hostingRevision: updated.data.revision };
  const builds = await client.POST('/teams/{teamId}/apps/{appId}/environments/{environment}/builds', {
    headers, params: { path: target, header: header(buildKey) }, body,
  });
  assert.equal(builds.response.status, 202, JSON.stringify(builds.error));
  async function verified(operationId: string) {
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      const operation = await client.GET('/operations/{operationId}', { headers, params: { path: { operationId } } });
      if (operation.data?.state === 'succeeded') return operation.data;
      assert.ok(operation.data && !['failed', 'uncertain'].includes(operation.data.state), JSON.stringify(operation.error ?? operation.data));
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error('Expected the prepared image or deployment to verify');
  }
  const prepared = await verified(builds.data!.id);
  assert.equal(prepared.imagePreparation?.[0]?.state, 'verified');
  assert.equal(prepared.imagePreparation?.[0]?.artifact?.digest, digest);
  assert.deepEqual(worker.counts(), { gathers: 2, checks: 0 });
  const deployment = await client.POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans', {
    headers, params: { path: target, header: header() }, body: { action: 'deploy' },
  });
  assert.deepEqual(deployment.data?.blockers, [], JSON.stringify(deployment.error ?? deployment.data));
  const review = { planId: deployment.data!.id };
  const approval = await client.POST('/plans/{planId}/approvals', {
    headers, params: { path: review, header: header() }, body: { digest: deployment.data!.digest },
  });
  assert.ok(approval.data, JSON.stringify(approval.error));
  const applied = await client.POST('/plans/{planId}/applications', {
    headers, params: { path: review, header: header() }, body: { digest: deployment.data!.digest, approvalId: approval.data.id },
  });
  assert.ok(applied.data, JSON.stringify(applied.error));
  await verified(applied.data.id);
  const path = { teamId };
  const listing = await client.POST('/teams/{teamId}/listings', { headers, params: { path, header: header() },
    body: { slug, title: 'Compose release', kind: 'shared_service', summary: 'An exact private publication review.' } });
  assert.ok(listing.data, JSON.stringify(listing.error));
  const draftInput = { listingId: listing.data.id, deploymentId: applied.data.id, visibility: 'published', changes: releaseNotes } as const;
  const retainedDraft = await client.POST('/teams/{teamId}/release-drafts', {
    headers, params: { path, header: header() }, body: { ...draftInput, delivery: 'hub_registry' },
  });
  assert.ok(retainedDraft.data, JSON.stringify(retainedDraft.error));
  const retainedReview = await client.POST('/teams/{teamId}/publication-plans', { headers, params: { path, header: header() },
    body: { draftReleaseId: retainedDraft.data.id, expectedPinDigest: retainedDraft.data.pin.digest } });
  assert.equal(retainedReview.data?.publication?.delivery, 'hub_registry');
  assert.deepEqual(retainedReview.data?.blockers, [], JSON.stringify(retainedReview.error ?? retainedReview.data?.blockers));
  const draft = await client.POST('/teams/{teamId}/release-drafts', { headers, params: { path, header: header() },
    body: { ...draftInput, delivery: 'mixed' } });
  assert.ok(draft.data, JSON.stringify(draft.error));
  const request = { draftReleaseId: draft.data.id, expectedPinDigest: draft.data.pin.digest };
  const planKey = randomUUID();
  const plan = await client.POST('/teams/{teamId}/publication-plans', { headers, params: { path, header: header(planKey) }, body: request });
  assert.ok(plan.data, JSON.stringify(plan.error));
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_release_publication', arguments: { teamId, requestKey: planKey, input: request } }))
    .structuredContent, { ok: true, result: plan.data });
  assert.equal(plan.data.publication?.version, sourceTag);
  assert.equal(plan.data.publication?.delivery, 'mixed');
  assert.deepEqual(plan.data.blockers, []);
  assert.match(plan.data.publication!.recipe!.compose, new RegExp(digest));
  assert.equal(plan.data.publication?.images?.find(({ service }) => service === 'web')?.repository, upstream);
  assert.equal(plan.data.publication?.images?.find(({ service }) => service === 'worker')?.repository, publishedWorker);
  assert.doesNotMatch(JSON.stringify(plan.data.publication), /source-registry\.example\.test|registry\.fixture\.test|sourceCommit/);
  const params = { path: { planId: plan.data.id } };
  assert.equal((await client.GET('/plans/{planId}', { headers: outside, params })).response.status, 404);
  assert.deepEqual((await client.GET('/plans/{planId}', { headers, params })).data, plan.data);
  const address = { path: params.path, header: header() };
  const apply = (approvalId: string) => client.POST('/plans/{planId}/applications', {
    headers, params: address, body: { approvalId, digest: plan.data!.digest },
  });
  assert.equal((await apply(randomUUID())).response.status, 412);
  assert.equal(worker.submissionCalls(), 0);
  const approved = await client.POST('/plans/{planId}/approvals', {
    headers, params: address, body: { digest: plan.data.digest },
  });
  assert.ok(approved.data, JSON.stringify(approved.error));
  const submitted = await apply(approved.data.id);
  assert.equal(submitted.response.status, 202, JSON.stringify(submitted.error));
  const operationId = submitted.data!.id;
  const deadline = Date.now() + 4000;
  let retryable = false;
  while (Date.now() < deadline) {
    const operation = await client.GET('/operations/{operationId}', { headers, params: { path: { operationId } } });
    assert.equal(operation.response.status, 202, JSON.stringify(operation.error));
    if ((retryable = operation.data?.retryable === true)) break;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  assert.ok(retryable, 'failed worker call must leave an approved submission that can retry');
  const retry = await client.POST('/operations/{operationId}/retries', {
    headers, params: { path: { operationId }, header: header() },
  });
  assert.equal(retry.response.status, 202, JSON.stringify(retry.error));
  assert.equal((await verified(operationId)).action, 'publish_release');
  assert.equal((await apply(approved.data.id)).data?.state, 'succeeded');
  assert.equal(worker.submissionCalls(), 2);
  const published = await client.GET('/teams/{teamId}/listings/{listingId}/releases', {
    headers, params: { path: { ...path, listingId: listing.data.id } },
  });
  const entry = published.data?.items[0];
  assert.ok(entry);
  assert.equal(entry.status, 'published');
  assert.equal(entry.pin.kind, 'release');
  assert.equal(entry.id, draft.data.id);
  assert.equal(entry.pin.releaseId, 'fixture-approved-release');
  assert.equal(entry.pin.recipeDigest, plan.data.publication?.recipe?.digest);
  assert.ok(entry.publishedAt);
  assert.equal(entry.delivery, 'mixed');
  assert.equal(entry.changes, releaseNotes);
  assert.deepEqual(entry.pin.images, [{ service: 'web', digest, repository: upstream },
    { service: 'worker', digest: workerDigest, repository: publishedWorker }]);
  assert.doesNotMatch(JSON.stringify(entry), /source-registry\.example\.test|registry\.fixture\.test|sourceCommit/);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_list_publishing_releases',
    arguments: { ...path, listingId: listing.data.id } })).structuredContent, { ok: true, result: published.data });
  await verifyListingDecisionGateways(client, mcp, { ...path, listingId: listing.data.id }, headers, outside, worker.decisions);

  await verifySourceStarterPublication(client, mcp, teamId, headers, outside, worker);
}

async function verifySourceStarterPublication(client: ReturnType<typeof createProductClient>, mcp: Client, teamId: string,
  headers: { Authorization: string }, outside: { Authorization: string }, worker: ReturnType<typeof composePublicationWorker>) {
  const scoped = { path: { teamId }, header: { 'Idempotency-Key': randomUUID() } };
  const app = await client.POST('/teams/{teamId}/apps', {
    headers, params: scoped, body: { slug: starterSlug, displayName: 'Publisher starter',
      source: { kind: 'compose', repository: starterRepository, tag: sourceTag, composePath } },
  });
  assert.equal(app.response.status, 202, JSON.stringify(app.error));
  const starter = await client.GET('/teams/{teamId}/app-addresses/{appSlug}', {
    headers, params: { path: { teamId, appSlug: starterSlug } },
  });
  assert.ok(starter.data?.source);
  const listing = await client.POST('/teams/{teamId}/listings', { headers, params: scoped,
    body: { slug: starterSlug, title: 'Publisher starter', summary: 'An exact source example.', kind: 'starter_template' } });
  assert.ok(listing.data, JSON.stringify(listing.error));
  const input = { listingId: listing.data.id, version: sourceTag, pin: starter.data.source,
    delivery: 'source' as const, publicationWorkflow: starterWorkflow };
  const draft = await client.POST('/teams/{teamId}/release-drafts', { headers, params: scoped, body: input });
  assert.ok(draft.data, JSON.stringify(draft.error));
  assert.deepEqual(draft.data.sourceMaterials, starterMaterials);
  const planInput = { draftReleaseId: draft.data.id, expectedPinDigest: draft.data.pin.digest };
  const plan = await client.POST('/teams/{teamId}/publication-plans', { headers, params: scoped, body: planInput });
  assert.ok(plan.data, JSON.stringify(plan.error));
  assert.deepEqual(plan.data.blockers, []);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_release_publication',
    arguments: { teamId, requestKey: scoped.header['Idempotency-Key'], input: planInput } })).structuredContent,
  { ok: true, result: plan.data });
  assert.deepEqual(plan.data.publication?.sourceMaterials, starterMaterials);
  assert.deepEqual(worker.starterActivity(), { dispatches: 0, observations: 0, submissions: 0 });
  const address = { ...scoped, path: { planId: plan.data.id } };
  assert.equal((await client.GET('/plans/{planId}', { headers: outside, params: { path: address.path } })).response.status, 404);
  const approval = await client.POST('/plans/{planId}/approvals', {
    headers, params: address, body: { digest: plan.data.digest },
  });
  assert.ok(approval.data, JSON.stringify(approval.error));
  const applied = await client.POST('/plans/{planId}/applications', { headers, params: address,
    body: { digest: plan.data.digest, approvalId: approval.data.id } });
  assert.equal(applied.response.status, 202, JSON.stringify(applied.error));
  const operation = { ...scoped, path: { operationId: applied.data!.id } };
  async function wait(state: 'uncertain' | 'succeeded') {
    for (let attempt = 0; attempt < 100; attempt++) {
      const snapshot = await client.GET('/operations/{operationId}', { headers, params: { path: operation.path } });
      assert.equal(snapshot.response.status, 202, JSON.stringify(snapshot.error));
      if (snapshot.data?.state === state) return snapshot.data;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    assert.fail('Expected source publication state ' + state);
  }
  await wait('uncertain');
  assert.deepEqual(worker.starterActivity(), { dispatches: 1, observations: 0, submissions: 0 });
  assert.equal((await client.POST('/operations/{operationId}/retries', { headers, params: operation })).response.status, 202);
  const completed = await wait('succeeded');
  assert.match(completed.evidence[0]?.link?.href ?? '', /actions\/runs\/875$/);
  assert.deepEqual(worker.starterActivity(), { dispatches: 1, observations: 1, submissions: 1 });
}
