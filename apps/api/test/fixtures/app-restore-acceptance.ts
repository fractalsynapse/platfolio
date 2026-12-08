import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';
import type { stagedReleaseWorker } from './staged-release-worker.ts';

type ClientFactory = () => ReturnType<typeof createProductClient>;
type Types = components['schemas'];
const key = () => ({ 'Idempotency-Key': randomUUID() });
const address = (plan: Types['Plan']) => ({ teamId: plan.scope.teamId!, appId: plan.scope.appId!, environment: plan.scope.environment! });
type Headers = { Authorization: string };

async function waitFor(client: ClientFactory, headers: Headers, operationId: string,
  state: Types['OperationState'], result?: (operation: Types['Operation']) => boolean) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const reply = await client().GET('/operations/{operationId}', { headers, params: { path: { operationId } } });
    assert.equal(reply.response.status, 202, JSON.stringify(reply.error));
    if (reply.data?.state === state && (!result || result(reply.data))) return reply.data;
    await delay(100);
  }
  assert.fail('The restore journal did not reach ' + state);
}

export async function recordAppPoint(client: ClientFactory, headers: Headers, original: Types['Plan']) {
  const path = address(original);
  const created = await client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/restore-points', {
    headers, params: { path, header: key() }, body: { dataScopes: [] },
  });
  assert.equal(created.response.status, 202, JSON.stringify(created.error));
  await waitFor(client, headers, created.data!.id, 'succeeded');
  return created.data!.id;
}

export async function verifyAppRestore({ client, auth, mcp, delivery, original, current, point }: {
  client: ClientFactory; auth: (subject: string) => Headers; mcp: Client; delivery: ReturnType<typeof stagedReleaseWorker>;
  original: Types['Plan']; current: Types['Plan']; point: string;
}) {
  const scope = address(original);
  assert.notEqual(current.proposed?.digest, original.proposed?.digest);
  const headers = auth('draft-owner');
  const intent = { action: 'restore' as const, restorePointId: point, expectedAppliedDigest: current.proposed!.digest };
  const header = key();
  const preview = (path = scope, credentials = headers, expected = intent.expectedAppliedDigest) => client()
    .POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans', {
      headers: credentials, params: { path, header }, body: { ...intent, expectedAppliedDigest: expected },
    });
  assert.equal((await preview({ ...scope, environment: scope.environment === 'production' ? 'staging' : 'production' })).response.status, 404);
  assert.equal((await preview(scope, auth('outside-team'))).response.status, 404);
  if (scope.environment === 'production') {
    const missing = await preview();
    assert.equal(missing.response.status, 422);
    assert.match(missing.error?.title ?? '', /currently applied production release/);
    await recordAppPoint(client, headers, current);
  }
  assert.equal((await preview(scope, headers, 'sha256:' + '0'.repeat(64))).response.status, 412);
  const planned = await preview();
  assert.equal(planned.response.status, 201, JSON.stringify(planned.error));
  assert.deepEqual(planned.data?.blockers, []);
  assert.deepEqual(planned.data?.expected, current.proposed);
  assert.deepEqual(planned.data?.proposed, original.proposed);
  assert.equal(Boolean(planned.data?.evidence?.find(({ link }) => link?.rel === 'safety-checkpoint')), scope.environment === 'production');
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_deployment',
    arguments: { ...scope, requestKey: header['Idempotency-Key'], input: intent } })).structuredContent,
  { ok: true, result: planned.data });
  const { id, digest } = planned.data!;
  const path = { planId: id };
  const approve = await client().POST('/plans/{planId}/approvals', { headers, params: { path, header: key() }, body: { digest } });
  assert.equal(approve.response.status, 200, JSON.stringify(approve.error));
  const apply = () => client().POST('/plans/{planId}/applications', { headers, params: { path, header: key() },
    body: { digest, approvalId: approve.data!.id } });
  const started = await Promise.all([apply(), apply()]);
  assert.ok(started.every(({ data }) => data?.id === id));
  await waitFor(client, headers, id, 'uncertain', ({ blockers }) => blockers[0]?.code === 'provider_authorization_required');
  assert.equal(delivery.restoreWrites(scope.environment), 0);
  delivery.confirmSwap(scope.environment);
  const retry = () => client().POST('/operations/{operationId}/retries', {
    headers, params: { path: { operationId: id }, header: key() },
  });
  assert.equal((await retry()).response.status, 202);
  await waitFor(client, headers, id, 'uncertain', ({ blockers }) => blockers[0]?.code === 'provider_unavailable');
  assert.equal(delivery.restoreWrites(scope.environment), 1);
  assert.equal((await retry()).response.status, 202);
  const completed = await waitFor(client, headers, id, 'succeeded');
  assert.deepEqual(completed.observed, original.proposed);
  assert.equal(delivery.restoreWrites(scope.environment), 1);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: { operationId: id } })).structuredContent,
    { ok: true, result: completed });
  assert.ok(completed.evidence.some(({ reference }) => reference === 'Replacement volume, application data and health'));
  assert.doesNotMatch(JSON.stringify(completed), /replacement-attachment|original-storage|\bab{20}/);
  return planned.data!;
}
