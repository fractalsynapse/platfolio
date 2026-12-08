import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';
import { physicalServiceName } from '@platfolio/contracts';
import { observeAppliedAppAvailability } from '../../src/observe-app-availability.ts';
import { prepareInboxRules } from './notification-inbox-acceptance.ts';
import type { retainedLifecycleFixture } from './retained-lifecycle-worker.ts';

type Headers = { Authorization: string };
type Plan = components['schemas']['Plan'];

export async function verifyRetainedLifecycle({ client, mcp, path, owner, outside, worker, store, personId }: {
  client: () => ReturnType<typeof createProductClient>; mcp: Client;
  path: { teamId: string; appId: string; environment: string }; owner: Headers; outside: Headers;
  worker: ReturnType<typeof retainedLifecycleFixture>;
  store: Parameters<typeof observeAppliedAppAvailability>[0];
  personId: string;
}) {
  const get = (scope = path) => client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}', { headers: owner, params: { path: scope } });
  const pin = (await get()).data?.applied;
  assert.ok(pin);
  const production = (await get({ ...path, environment: 'production' })).data?.applied;
  await prepareInboxRules(client(), owner, path);
  const notices = async () => (await client().GET('/account/notifications', { headers: owner, params: { query: { limit: 100 } } })).data?.items
    .filter(({ event }) => event.target.appId === path.appId && event.target.environment === path.environment);
  assert.deepEqual(await notices(), []);
  const keyHeader = (key = randomUUID()) => ({ 'Idempotency-Key': key });
  const plan = (action: components['schemas']['LifecycleKind'], key = randomUUID(), headers = owner, expectedAppliedDigest = pin.digest) =>
    client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans', {
      headers, params: { path, header: keyHeader(key) }, body: { action, expectedAppliedDigest },
    });
  const approve = (saved: Plan) => client().POST('/plans/{planId}/approvals', {
    headers: owner, params: { path: { planId: saved.id }, header: keyHeader() }, body: { digest: saved.digest },
  });
  const apply = (saved: Plan, approvalId: string) => client().POST('/plans/{planId}/applications', {
    headers: owner, params: { path: { planId: saved.id }, header: keyHeader() }, body: { digest: saved.digest, approvalId },
  });
  async function wait(id: string, expected: components['schemas']['OperationState']) {
    const deadline = Date.now() + 7500;
    do {
      const found = await client().GET('/operations/{operationId}', { headers: owner, params: { path: { operationId: id } } });
      if (found.data?.state === expected) return found.data;
      await new Promise((done) => setTimeout(done, 50));
    } while (Date.now() < deadline);
    assert.fail('Lifecycle operation did not reach ' + expected);
  }

  assert.equal((await plan('resume')).response.status, 422);
  assert.equal((await plan('stop_keep_data', randomUUID(), outside)).response.status, 404);
  assert.equal((await plan('stop_keep_data', randomUUID(), owner, 'sha256:' + 'f'.repeat(64))).response.status, 409);
  const requestKey = randomUUID();
  const stop = await plan('stop_keep_data', requestKey);
  assert.equal(stop.response.status, 201, JSON.stringify(stop.error));
  assert.deepEqual(stop.data?.blockers, []);
  assert.deepEqual(stop.data?.proposed, pin);
  assert.ok(stop.data?.changes.some((change) => change.includes('/data')));
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_deployment', arguments: { ...path, requestKey,
    input: { action: 'stop_keep_data', expectedAppliedDigest: pin.digest } } })).structuredContent, { ok: true, result: stop.data });
  assert.equal(worker.counts().stopWrites, 0);
  const approved = await approve(stop.data!);
  assert.equal(approved.response.status, 200, JSON.stringify(approved.error));
  const applied = await Promise.all([apply(stop.data!, approved.data!.id), apply(stop.data!, approved.data!.id)]);
  assert.ok(applied.every(({ response, data }) => response.status === 202 && data?.id === stop.data!.id));
  await wait(stop.data!.id, 'uncertain');
  assert.equal((await client().POST('/operations/{operationId}/retries', {
    headers: owner, params: { path: { operationId: stop.data!.id }, header: keyHeader() },
  })).response.status, 202);
  await wait(stop.data!.id, 'succeeded');
  assert.equal(worker.counts().stopWrites, 1);
  assert.equal((await plan('stop_keep_data', requestKey)).data?.id, stop.data!.id);
  const stopped = await get();
  assert.equal(stopped.data?.state, 'stopped');
  assert.deepEqual(stopped.data?.applied, pin);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_environment', arguments: path })).structuredContent,
    { ok: true, result: stopped.data });
  const paused = await store.latestAppDeployment(path);
  assert.ok(paused?.projectId);
  const recorded = await store.notificationInbox.availability({ ...path, personId });
  for (const time of [Date.now() - 1000, Date.now()]) {
    const capturedAt = new Date(time).toISOString();
    const services = (paused.observed ?? []).map(({ service, deploymentId, digest }) => ({
      name: physicalServiceName(service, path.environment), environment: path.environment,
      externalId: service, status: 'crashed' as const, deployedDigest: digest, deploymentId, image: 'fixture', numReplicas: 0,
    }));
    await observeAppliedAppAvailability(store, path.teamId, async ({ id }) => id === path.appId ? {
      instanceId: path.appId, projectExternalId: paused.projectId!, capturedAt, domains: [], ceilings: [], services,
    } : undefined, () => new Date(time));
  }
  assert.deepEqual(await store.notificationInbox.availability({ ...path, personId }), recorded);
  assert.deepEqual(await notices(), []);
  assert.equal((await plan('redeploy')).response.status, 422);
  worker.allowImage(false);
  const blocked = await plan('resume');
  assert.equal(blocked.data?.blockers[0]?.code, 'artifact_verification_failed');
  assert.equal((await approve(blocked.data!)).response.status, 422);
  assert.equal(worker.counts().resumeWrites, 0);
  worker.allowImage(true);
  const resume = await plan('resume');
  assert.deepEqual(resume.data?.blockers, []);
  assert.deepEqual(resume.data?.proposed, pin);
  const permit = await approve(resume.data!);
  assert.equal((await apply(resume.data!, permit.data!.id)).response.status, 202);
  const complete = await wait(resume.data!.id, 'succeeded');
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: { operationId: complete.id } })).structuredContent,
    { ok: true, result: complete });
  assert.deepEqual(worker.counts(), { stopWrites: 1, resumeWrites: 1 });
  const resumed = await get();
  assert.equal(resumed.data?.state, 'healthy');
  assert.deepEqual(resumed.data?.applied, pin);
  assert.deepEqual((await get({ ...path, environment: 'production' })).data?.applied, production);
  assert.deepEqual(await notices(), [], 'a stop or resume must not notify users of a new release');
  const activity = await client().GET('/teams/{teamId}/activity', { headers: owner,
    params: { path: { teamId: path.teamId }, query: { type: 'deployment', limit: 20 } } });
  assert.equal(activity.response.status, 200);
  const labels = activity.data?.items.filter(({ target }) => target.appId === path.appId && target.environment === path.environment)
    .map(({ summary }) => summary);
  assert.ok(labels?.includes('Stopped with storage retained'));
  assert.ok(labels?.includes('Resume verified on the saved release'));
}
