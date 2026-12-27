import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import type { createProductClient } from '@platfolio/ui/sdk';
import type { appRemovalWorker } from './app-removal-worker.ts';

type Headers = { Authorization: string };
type Plan = components['schemas']['Plan'];

export async function verifyAppRemoval({ client, mcp, path, owner, outside, store, worker, markStale }: {
  client: () => ReturnType<typeof createProductClient>; mcp: Client;
  path: { teamId: string; appId: string; environment: string }; owner: Headers; outside: Headers;
  store: () => Pick<Store, 'bindCapability' | 'unbindCapability' | 'publishCapability' | 'createInstance' |
    'reserveIdentityClient' | 'releaseIdentityClient' | 'getIdentityClient' | 'hasAppRemovalFence' | 'withAppDeploymentExecution'>;
  worker: ReturnType<typeof appRemovalWorker>; markStale: () => Promise<void>;
}) {
  const header = (key = randomUUID()) => ({ 'Idempotency-Key': key });
  const get = (scope = path) => client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}', { headers: owner, params: { path: scope } });
  const stage = (await get()).data?.applied;
  const productionPath = { ...path, environment: 'production' };
  const production = (await get(productionPath)).data?.applied;
  assert.ok(stage && production);
  const input = { action: 'remove', expectedAppliedDigest: stage.digest } as const;
  const plan = (key = randomUUID(), headers = owner) => client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans', {
    headers, params: { path, header: header(key) }, body: input,
  });
  const approve = (saved: Plan) => client().POST('/plans/{planId}/approvals', {
    headers: owner, params: { path: { planId: saved.id }, header: header() }, body: { digest: saved.digest },
  });
  const apply = (saved: Plan, approvalId: string) => client().POST('/plans/{planId}/applications', {
    headers: owner, params: { path: { planId: saved.id }, header: header() }, body: { digest: saved.digest, approvalId },
  });
  const workerRequests = worker.requests();
  const consumer = await store().createInstance({ teamId: path.teamId, name: 'removal-consumer-fixture', template: 'starter-web' });
  assert.ok(consumer.ok);
  const capability = 'fixture-api';
  assert.ok((await store().publishCapability({ instanceId: path.appId, teamId: path.teamId, capability, outputs: [] })).ok);
  const bind = () => store().bindCapability({ consumerInstanceId: consumer.value.id, capability,
    providerInstanceId: path.appId, destinations: [], boundBy: 'fixture-owner' });
  await store().withAppDeploymentExecution(path.appId, async () => {
    assert.equal((await bind()).ok, false, 'binding must use the same lock as removal');
  });
  assert.equal((await plan(randomUUID(), outside)).response.status, 404);
  const requestKey = randomUUID();
  const reviewed = await plan(requestKey);
  assert.ok(reviewed.data, JSON.stringify(reviewed.error));
  const saved = reviewed.data;
  assert.deepEqual(saved.blockers, []);
  assert.ok(saved.changes.some((line) => line.includes('/data')));
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_deployment', arguments: { ...path, requestKey, input } })).structuredContent,
    { ok: true, result: saved });
  const allowed = await approve(saved);
  assert.ok(allowed.data, JSON.stringify(allowed.error));

  assert.ok((await bind()).ok);
  assert.equal((await plan()).data?.blockers[0]?.code, 'dependency_in_use');
  await markStale();
  const refused = await plan();
  assert.equal(refused.data?.blockers[0]?.code, 'dependency_in_use');
  assert.equal((await approve(refused.data!)).response.status, 422);
  assert.equal((await apply(saved, allowed.data.id)).response.status, 412, 'a dependency added after review blocks apply');
  assert.equal(worker.requests(), workerRequests);
  assert.ok((await store().unbindCapability(consumer.value.id, capability)).ok);

  assert.ok((await store().publishCapability({ instanceId: consumer.value.id, teamId: path.teamId, capability: 'identity', outputs: [] })).ok);
  const identity = await store().bindCapability({ consumerInstanceId: path.appId, providerInstanceId: consumer.value.id,
    capability: 'identity', destinations: [], boundBy: 'fixture-owner' });
  assert.ok(identity.ok);
  const signIn = { consumerInstanceId: path.appId, providerInstanceId: consumer.value.id, teamId: path.teamId,
    boundAt: identity.value.boundAt, providerEnvironment: 'production', clientType: 'confidential', environment: 'staging' } as const;
  assert.ok(await store().reserveIdentityClient(signIn));
  assert.equal((await plan()).data?.blockers[0]?.code, 'dependency_in_use');
  await store().releaseIdentityClient(signIn);
  assert.ok(await store().reserveIdentityClient({ ...signIn, environment: 'production' }));

  const accepted = await Promise.all([apply(saved, allowed.data.id), apply(saved, allowed.data.id)]);
  assert.ok(accepted.every(({ response, data }) => response.status === 202 && data?.id === saved.id));
  const target = { operationId: saved.id };
  const retry = () => client().POST('/operations/{operationId}/retries', { headers: owner, params: { path: target, header: header() } });
  const read = () => client().GET('/operations/{operationId}', { headers: owner, params: { path: target } });
  async function waitFor(state: components['schemas']['OperationState']) {
    const deadline = Date.now() + 7500;
    do {
      const result = await read();
      if (result.data?.state === state) return result.data;
      await delay(50);
    } while (Date.now() < deadline);
    assert.fail('Expected removal operation to reach ' + state + ': ' + JSON.stringify(await read()));
  }
  await waitFor('uncertain');
  assert.equal((await retry()).response.status, 202);
  const pending = await waitFor('uncertain');
  assert.match(pending.evidence[0]?.reference ?? '', /Volumes pending deletion 1/);
  assert.deepEqual(pending.railwayAppRemoval, { disksHeldForDeletion: 1 });
  const force = (headers: Headers) => client().POST('/operations/{operationId}/railway-project-removal', {
    headers, params: { path: target, header: header() }, body: { projectName: 'fixture-staging' },
  });
  assert.equal((await force(outside)).response.status, 404);
  assert.equal((await force(owner)).response.status, 409, 'a scoped removal cannot delete the sibling environment’s project');
  assert.equal((await bind()).ok, false, 'pending removal keeps the provider fenced');
  assert.equal(await store().reserveIdentityClient(signIn), undefined, 'the selected environment cannot gain a sign-in client during removal');
  assert.equal(await store().hasAppRemovalFence(path.appId, 'production'), false);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: target })).structuredContent,
    { ok: true, result: pending });

  return async () => {
    assert.deepEqual((await read()).data, pending, 'pending evidence survives gateway restart');
    assert.equal((await bind()).ok, false, 'the persisted fence survives gateway restart');
    worker.confirm();
    assert.equal((await retry()).response.status, 202);
    const complete = await waitFor('succeeded');
    assert.ok(complete.evidence.some(({ result }) => result === 'verified'));
    assert.equal(complete.observed, undefined);
    const removed = await get();
    assert.equal(removed.response.status, 200, JSON.stringify(removed.error));
    assert.equal(removed.data?.applied, undefined);
    assert.equal(removed.data?.evidence[0]?.link?.rel, 'environment-removal');
    assert.deepEqual((await get(productionPath)).data?.applied, production);
    assert.ok(await store().getIdentityClient(path.appId, 'production'), 'the sibling sign-in reservation remains');
    assert.equal(worker.requests(), workerRequests + 3);
  };
}
