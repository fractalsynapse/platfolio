import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { Client } from '@modelcontextprotocol/client';
import { HostingProjectNotFound, type CustomerHostingCommand, type HostingTarget } from '@platfolio/contracts';
import type { createProductClient } from '@platfolio/ui/sdk';
import { RailwayMock } from '../../../../packages/contracts/test/railway-mock.ts';
import { privateRailwayExecution } from '../../../../packages/deployments/src/hosting/private-railway-execution.ts';
import type { fixtureOciAcquisition } from './oci-acquisition.ts';

type Acquired = ReturnType<typeof fixtureOciAcquisition>;
const mappingsPath = '/teams/{teamId}/apps/{appId}/environments/{environment}/hosting-mappings' as const;
const readinessPath = '/realms/master';

export function sharedServiceWorker(teamId: string, release: Acquired, workerKey: string) {
  const mock = new RailwayMock({ allowWorkspaceServiceActions: true, settleAfter: 0 });
  mock.placementWorkspaces.set('fixture-hosting-target', { id: 'fixture-hosting-target', name: 'Fixture Railway workspace' });
  const images = new Map(release.acquisition.release.images.map((image) =>
    [image, 'registry.fixture.test/' + image.slice(image.indexOf('/') + 1)]));
  let retained = false;
  const execution = privateRailwayExecution(teamId, async () => ({ token: 'fixture', workspaceId: 'fixture-hosting-target' }), {
    retained: async ({ receiptId }, verify) => {
      assert.equal(receiptId, release.receipt.id);
      assert.equal(verify, true);
      if (!retained) return;
      return { images, credential: async () => ({ username: 'fixture-pull-user', password: 'fixture-pull-password' }) };
    },
    published: async () => assert.fail('The shared-service deployment uses the verified private registry'),
  }, mock, workerKey);
  let target: HostingTarget | undefined;
  let losePreparationResponse = true;
  let loseFirstApplyResponse = true;
  return {
    provider: mock,
    restorePrivateCopy() { retained = true; },
    async reply(command: CustomerHostingCommand): Promise<Response | undefined> {
      if (command.action === 'hosting-apply' && command.body.target.artifact?.receiptId === release.receipt.id) {
        target = command.body.target;
        assert.equal(target.teamId, teamId);
        assert.deepEqual(command.body.plan.environments.map(({ name }) => name), ['production']);
        assert.deepEqual(command.body.plan.environments[0]?.domains.map(({ service, port }) => ({ service, port })), [{ service: 'web', port: 8080 }]);
        const queue = command.body.plan.environments[0]?.services.find(({ name }) => name === 'queue');
        assert.ok(queue);
        assert.equal(queue.port, undefined);
        assert.equal(queue.healthPath, undefined);
        if (!retained) return Response.json(await execution.bindInstance!(target)!.applyPlan(command.body.plan));
        if (losePreparationResponse) {
          losePreparationResponse = false;
          const [environment] = command.body.plan.environments;
          const prepared = { ...command.body.plan, environments: [{ ...environment!, services: environment!.services.map((service) => ({
            ...service, secrets: [{ name: 'FIXTURE_BOOTSTRAP_SECRET', source: 'customer-held' as const }],
          })) }] };
          const { workerReport: _workerReport, ...preparedTarget } = target;
          const result = await execution.bindInstance!(preparedTarget)!.applyPlan(prepared);
          assert.ok(result.failures.some(({ code }) => code === 'secret-unavailable'));
          return new Response(null, { status: 503 });
        }
        assert.equal(command.body.plan.environments[0]?.services.find(({ name }) => name === 'web')?.healthPath, readinessPath);
        const result = await execution.bindInstance!(target)!.applyPlan(command.body.plan);
        if (loseFirstApplyResponse) {
          loseFirstApplyResponse = false;
          return new Response(null, { status: 503 });
        }
        return Response.json(result);
      }
      if (command.action === 'hosting-volume-check' && target?.id === command.body.target.id) {
        return Response.json(await execution.verifyVolumes(command.body));
      }
      if (command.action === 'hosting-volume-choices' && target?.id === command.body.target.id) {
        const choices = await execution.listVolumes(command.body);
        return Response.json(choices ?? null, { status: choices ? 200 : 503 });
      }
      if (command.action === 'hosting-observe' && target?.id === command.body.id) {
        try {
          return Response.json(await (command.body.settledOnly ? execution.observeSettled(target)
            : execution.bindInstance!(target)!.readState(target.id)));
        } catch (error) {
          if (!(error instanceof HostingProjectNotFound)) throw error;
          return new Response(null, { status: 204 });
        }
      }
      if (command.action === 'hosting-redeploy-reviewed' && target?.id === command.body.target.id) {
        return Response.json(await execution.redeployReviewed(command.body));
      }
    },
  };
}

export async function verifySharedServiceDeployment({ client, mcp, owner, outside, teamId, release, worker }: {
  client: () => ReturnType<typeof createProductClient>; mcp: Client;
  owner: { Authorization: string }; outside: { Authorization: string }; teamId: string;
  release: Acquired['receipt']; worker: ReturnType<typeof sharedServiceWorker>;
}) {
  const { provider } = worker;
  const key = () => ({ 'Idempotency-Key': randomUUID() });
  const { id: receiptId, releaseId, pin } = release;
  const receipt = await client().POST('/teams/{teamId}/receipts', {
    headers: owner, params: { path: { teamId }, header: key() }, body: { releaseId },
  });
  assert.equal(receipt.data?.id, receiptId);
  const service = await mcp.callTool({ name: 'platfolio_prepare_app_draft', arguments: { teamId, requestKey: randomUUID(), input: {
    slug: 'shared-identity', displayName: 'Shared Identity', source: { kind: 'acquisition', receiptId, releaseId },
  } } });
  assert.equal(service.isError, false, JSON.stringify(service.structuredContent));
  const operation = (service.structuredContent as { result: components['schemas']['Operation'] }).result;
  assert.equal(operation.state, 'succeeded');
  assert.ok(operation.scope.appId);
  const path = { teamId, appId: operation.scope.appId };
  const app = await client().GET('/teams/{teamId}/apps/{appId}', { headers: owner, params: { path } });
  assert.equal(app.data?.kind, 'shared_service');
  assert.deepEqual(app.data?.source, pin);
  const scope = { ...path, environment: 'production' };
  assert.equal((await client().POST('/teams/{teamId}/apps/{appId}/environments', {
    headers: owner, params: { path, header: key() }, body: { name: 'production', hostingConnectionId: 'railway' },
  })).response.status, 201);
  const input = { action: 'deploy' as const, hostingConnectionId: 'railway' };
  async function begin(healthPath?: string) {
    const header = key();
    const review = await client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans', {
      headers: owner, params: { path: scope, header }, body: input,
    });
    assert.equal(review.response.status, 201, JSON.stringify(review.error));
    assert.deepEqual(review.data?.blockers, []);
    assert.deepEqual(review.data?.proposed, pin);
    assert.deepEqual(review.data?.services, [
      { service: 'web', kind: 'web', change: 'create', public: true, imageDigest: pin.images?.find(({ service }) => service === 'web')?.digest,
        ...(healthPath ? { healthPath } : {}) },
      { service: 'queue', kind: 'worker', change: 'create', public: false, imageDigest: pin.images?.find(({ service }) => service === 'queue')?.digest },
    ]);
    assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_deployment', arguments: { ...scope, requestKey: header['Idempotency-Key'], input } }))
      .structuredContent, { ok: true, result: review.data });
    const reviewPath = { planId: review.data!.id };
    const digest = review.data!.digest;
    const approved = await client().POST('/plans/{planId}/approvals', {
      headers: owner, params: { path: reviewPath, header: key() }, body: { digest },
    });
    assert.equal(approved.response.status, 200, JSON.stringify(approved.error));
    const request = () => client().POST('/plans/{planId}/applications', {
      headers: owner, params: { path: reviewPath, header: key() }, body: { digest, approvalId: approved.data!.id },
    });
    const applies = await Promise.all([request(), request()]);
    assert.ok(applies.every(({ data, response }) => response.status === 202 && data?.id === reviewPath.planId));
    return { ...scope, deploymentId: reviewPath.planId };
  }
  const prepared = await begin();
  const operationPath = { operationId: prepared.deploymentId };
  const blocked = await waitForOperation(client, owner, prepared.deploymentId, 'failed');
  assert.equal(blocked.blockers?.[0]?.code, 'artifact_verification_failed');
  assert.equal(blocked.retryable, true);
  assert.equal(provider.projects.size, 0);
  assert.equal(provider.deploys, 0);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: operationPath })).structuredContent,
    { ok: true, result: blocked });
  worker.restorePrivateCopy();
  const retry = await client().POST('/operations/{operationId}/retries', {
    headers: owner, params: { path: operationPath, header: key() },
  });
  assert.equal(retry.data?.id, prepared.deploymentId, JSON.stringify(retry.error));
  const preparation = await waitForOperation(client, owner, prepared.deploymentId, 'uncertain');
  assert.equal(preparation.cancellable, true);
  const cancelled = await client().POST('/operations/{operationId}/cancellation', {
    headers: owner, params: { path: { operationId: prepared.deploymentId }, header: key() },
  });
  assert.equal(cancelled.data?.state, 'cancelled', JSON.stringify(cancelled.error));
  assert.equal(provider.deploys, 0);
  assert.equal(provider.projects.size, 1);
  const { data: initial } = await client().GET(mappingsPath, { headers: owner, params: { path: scope } });
  assert.ok(initial);
  const mappings = (healthPath: string): components['schemas']['HostingMappings'] => ({ ...initial.mappings,
    services: [{ service: 'web', runtime: 'container', exposure: 'https', containerPort: 8080, healthPath, inputs: [], volumes: [] }],
  });
  const header = { ...key(), 'If-Match': initial.revision };
  const save = (body: components['schemas']['HostingMappings']) => client().PUT(mappingsPath,
    { headers: owner, params: { path: scope, header }, body });
  assert.equal((await save(mappings('//other.fixture.test/'))).response.status, 400);
  const configured = await save(mappings(readinessPath));
  assert.equal(configured.response.status, 200, JSON.stringify(configured.error));
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_set_hosting_mappings', arguments: {
    ...scope, requestKey: header['Idempotency-Key'], revision: initial.revision, input: mappings(readinessPath),
  } })).structuredContent, { ok: true, result: configured.data });
  const deployment = await begin(readinessPath);
  const read = (headers = owner) => client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments/{deploymentId}', {
    headers, params: { path: deployment },
  });
  async function retryAfterResave() {
    // The fixture lost its response after Railway started both pinned images.
    // Even an owner cannot cancel after that boundary.
    const cancel = (headers = owner) => client().POST('/operations/{operationId}/cancellation', {
      headers, params: { path: { operationId: deployment.deploymentId }, header: key() },
    });
    assert.equal((await cancel(outside)).response.status, 404);
    assert.equal((await cancel()).response.status, 409);
    const original = await client().GET(mappingsPath, { headers: owner, params: { path: scope } });
    assert.ok(original.data);
    const originalMappings = original.data.mappings;
    const save = (revision: string, mappings: components['schemas']['HostingMappings']) =>
      client().PUT(mappingsPath, { headers: owner,
        params: { path: scope, header: { ...key(), 'If-Match': revision } }, body: mappings });
    const changed = await save(original.data.revision, { ...originalMappings,
      services: [{ service: 'web', runtime: 'container', exposure: 'private', inputs: [], volumes: [] }] });
    assert.ok(changed.data, JSON.stringify(changed.error));
    const retry = () => client().POST('/operations/{operationId}/retries', {
      headers: owner, params: { path: { operationId: deployment.deploymentId }, header: key() },
    });
    assert.equal((await retry()).response.status, 409);
    const same = await save(changed.data.revision, originalMappings);
    assert.ok(same.data, JSON.stringify(same.error));
    assert.notEqual(same.data.revision, original.data.revision);
    const resumed = await retry();
    assert.equal(resumed.response.status, 202, JSON.stringify(resumed.error));
    assert.equal(resumed.data?.id, deployment.deploymentId);
  }
  let retried = false;
  const deadline = Date.now() + 9000;
  do {
    const { data } = await read();
    if (data?.state === 'uncertain' && !retried) {
      await retryAfterResave();
      retried = true;
      continue;
    }
    if (data?.state === 'succeeded') {
      assert.equal(retried, true);
      assert.deepEqual(data.applied, pin);
      assert.equal((await read(outside)).response.status, 404);
      assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_deployment', arguments: deployment })).structuredContent,
        { ok: true, result: data });
      assert.equal(provider.projects.size, 1);
      assert.equal(provider.deploys, 2);
      assert.equal(provider.operations.filter((entry) => entry.startsWith('serviceDomainCreate:')).length, 1);
      await verifyVolumeMapping(client, mcp, owner, outside, scope, provider);
      return deployment;
    }
    if (data?.state === 'failed' || data?.state === 'uncertain') assert.fail(JSON.stringify(data.evidence));
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (Date.now() < deadline);
  assert.fail(JSON.stringify((await read()).data));
}

async function waitForOperation(client: () => ReturnType<typeof createProductClient>, owner: { Authorization: string },
  operationId: string, state: 'failed' | 'uncertain') {
  const deadline = Date.now() + 9000;
  do {
    const { data } = await client().GET('/operations/{operationId}', { headers: owner, params: { path: { operationId } } });
    if (data?.state === state) return data;
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (Date.now() < deadline);
  assert.fail('The prepared deployment did not become ' + state);
}

async function verifyVolumeMapping(client: () => ReturnType<typeof createProductClient>, mcp: Client,
  owner: { Authorization: string }, outside: { Authorization: string },
  scope: { teamId: string; appId: string; environment: string }, provider: RailwayMock) {
  const disk = provider.volumes[0];
  assert.ok(disk);
  const path = mappingsPath;
  const initial = await client().GET(path, { headers: owner, params: { path: scope } });
  assert.ok(initial.data);
  assert.deepEqual(initial.data.eligibleVolumes?.map(({ service, volume, resourceId, mountPath }) =>
    ({ service, volume, resourceId, mountPath })), [{ service: 'web', volume: 'state', resourceId: disk.id, mountPath: disk.mountPath }]);
  assert.equal((await client().GET(path, { headers: outside, params: { path: scope } })).response.status, 404);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_hosting_mappings', arguments: scope })).structuredContent,
    { ok: true, result: initial.data });
  const settings = (resourceId: string): components['schemas']['HostingMappings'] => ({
    definitionDigest: initial.data!.mappings.definitionDigest, connectionId: 'railway', services: [{
      service: 'web', runtime: 'container', exposure: 'https', containerPort: 8080, inputs: [],
      volumes: [{ volume: 'state', storage: 'existing', resourceId }],
    }],
  });
  const header = { 'Idempotency-Key': randomUUID(), 'If-Match': initial.data.revision };
  const save = (id: string, headers = owner) => client().PUT(path, { headers, params: { path: scope, header }, body: settings(id) });
  assert.equal((await save(disk.id, outside)).response.status, 404);
  assert.equal((await save('foreign-volume')).response.status, 422);
  const saved = await save(disk.id);
  assert.equal(saved.response.status, 200, JSON.stringify(saved.error));
  assert.deepEqual(saved.data?.mappings, settings(disk.id));
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_set_hosting_mappings', arguments: {
    ...scope, requestKey: header['Idempotency-Key'], revision: header['If-Match'], input: settings(disk.id),
  } })).structuredContent, { ok: true, result: saved.data });
  const before = provider.volumes[0];
  assert.deepEqual(before, disk);
  assert.equal(provider.volumes.length, 1);
}
