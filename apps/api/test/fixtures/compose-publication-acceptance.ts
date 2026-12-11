import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { CustomerHostingCommand } from '@platfolio/contracts';
import type { createProductClient } from '@platfolio/ui/sdk';
import { registryBuildNamespace } from '../../../../packages/contracts/src/spoke-registry-key.ts';
import { sourcePromotionProvider } from './source-promotion.ts';

const repository = 'platfolio-fixtures/publisher';
const sourceTag = '1.2.0-rc.1';
const composePath = 'infra/compose.yaml';
const sourceCommit = 'ce'.repeat(20);
const text = 'services:\n  web:\n    build: .\n    expose: [4000]\n';
const slug = 'compose-release';
const digest = 'sha256:' + '9fca'.repeat(16);
const upstream = 'docker.io/platfolio-fixtures/publisher';
const image = upstream + '@' + digest;

export function composePublicationWorker(teamId: string) {
  const provider = sourcePromotionProvider();
  const builds = new Map<string, string>();
  let gathers = 0;
  let checks = 0;
  const source = { repository, tag: sourceTag, commit: sourceCommit, composePath };
  return {
    counts: () => ({ gathers, checks }),
    reply(command: CustomerHostingCommand) {
      if (command.action === 'github-compose-source' && command.body.repository === repository) {
        return Response.json({ ...source, text });
      }
      if (command.action === 'github-release-image' && command.body.source.repository === repository) {
        assert.equal(command.body.service, 'web');
        assert.deepEqual(command.body.source, source);
        return Response.json({ service: 'web', image });
      }
      if (command.action === 'registry-resolve-source-image' && command.body.image === image) return Response.json({ image });
      if (command.action === 'registry-collect-source-image' && command.body.app === slug) {
        assert.equal(command.body.image, image);
        gathers++;
        return Response.json({ upstream: image, verifiedAt: new Date().toISOString(), artifact: { service: 'web', digest,
          repository: 'registry.fixture.test/' + registryBuildNamespace(teamId, slug) + '/web', mediaType: 'application/vnd.oci.image.manifest.v1+json' } });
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
  const environment = 'staging';
  const target = { ...app, environment };
  assert.equal((await client.POST('/teams/{teamId}/apps/{appId}/environments', {
    headers, params: { path: app, header: header() }, body: { name: environment },
  })).response.status, 201);
  const mappings = '/teams/{teamId}/apps/{appId}/environments/{environment}/hosting-mappings' as const;
  const configuration = await client.GET(mappings, { headers, params: { path: target } });
  assert.ok(configuration.data);
  const definitionDigest = configuration.data.mappings.definitionDigest;
  const updated = await client.PUT(mappings, { headers, params: { path: target, header: { ...header(), 'If-Match': configuration.data.revision } },
    body: { definitionDigest, connectionId: 'railway', services: [{ service: 'web', runtime: 'container', exposure: 'https',
      containerPort: 4000, imageSource: { kind: 'publisher_release' }, inputs: [], volumes: [] }] },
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
  assert.deepEqual(worker.counts(), { gathers: 1, checks: 0 });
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
    body: { slug, title: 'Compose release', kind: 'hosted_application', summary: 'An exact private publication review.' } });
  assert.ok(listing.data, JSON.stringify(listing.error));
  const draftInput = { listingId: listing.data.id, deploymentId: applied.data.id, visibility: 'published', delivery: 'public_upstream' } as const;
  const draft = await client.POST('/teams/{teamId}/release-drafts', { headers, params: { path, header: header() }, body: draftInput });
  assert.ok(draft.data, JSON.stringify(draft.error));
  const request = { draftReleaseId: draft.data.id, expectedPinDigest: draft.data.pin.digest };
  const planKey = randomUUID();
  const plan = await client.POST('/teams/{teamId}/publication-plans', { headers, params: { path, header: header(planKey) }, body: request });
  assert.ok(plan.data, JSON.stringify(plan.error));
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_release_publication', arguments: { teamId, requestKey: planKey, input: request } }))
    .structuredContent, { ok: true, result: plan.data });
  assert.equal(plan.data.publication?.version, sourceTag);
  assert.match(plan.data.publication!.recipe!.compose, new RegExp(digest));
  assert.equal(plan.data.publication?.images?.[0]?.repository, upstream);
  assert.doesNotMatch(JSON.stringify(plan.data.publication), /registry\.fixture\.test|sourceCommit/);
  const params = { path: { planId: plan.data.id } };
  assert.equal((await client.GET('/plans/{planId}', { headers: outside, params })).response.status, 404);
  assert.deepEqual((await client.GET('/plans/{planId}', { headers, params })).data, plan.data);
}
