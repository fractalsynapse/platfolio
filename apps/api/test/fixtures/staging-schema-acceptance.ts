import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';
import type { stagedReleaseWorker } from './staged-release-worker.ts';

type Schemas = components['schemas'];
export async function verifyStagingSchemaUpgrade({ current, point, foreignPoint, client, auth, mcp, delivery }: {
  current: Schemas['Plan']; point: string; foreignPoint: string; client: () => ReturnType<typeof createProductClient>;
  auth: (subject: string) => { Authorization: string }; mcp: Client; delivery: ReturnType<typeof stagedReleaseWorker>;
}) {
  const { teamId, appId } = current.scope;
  const path = { teamId: teamId!, appId: appId!, environment: 'staging' };
  const headers = auth('draft-owner');
  const key = (value = randomUUID().toString()) => ({ 'Idempotency-Key': value });
  const acquired = await client().POST('/teams/{teamId}/receipts', { headers, params: { path, header: key() },
    body: { releaseId: delivery.upgrade.receipt.releaseId } });
  assert.ok(acquired.data, JSON.stringify(acquired.error));
  const input = { action: 'stage_release' as const, candidateReleaseId: acquired.data.releaseId, expectedAppliedDigest: current.proposed!.digest };
  const review = (restorePointId?: string, requestKey?: string) => client()
    .POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans', { headers, params: { path, header: key(requestKey) },
      body: { ...input, ...(restorePointId ? { restorePointId } : {}) } });
  assert.match((await review()).data?.blockers[0]?.message ?? '', /Select the verified checkpoint/);
  assert.match((await review(foreignPoint)).data?.blockers[0]?.message ?? '', /this staging environment/);
  const requestKey = randomUUID();
  const planned = await review(point, requestKey);
  assert.equal(planned.response.status, 201, JSON.stringify(planned.error));
  const plan = planned.data!;
  assert.deepEqual(plan.blockers, []);
  assert.equal(plan.restorePointId, point);
  assert.equal(plan.stagingSchemaUpgrade?.currentSchema, 'starter-v1');
  assert.equal(plan.stagingSchemaUpgrade?.candidateSchema, 'starter-v2');
  assert.deepEqual(plan.expected, current.proposed);
  assert.equal(plan.proposed?.digest, acquired.data.pin.digest);
  assert.equal((await review(foreignPoint, requestKey)).response.status, 409);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_deployment',
    arguments: { ...path, requestKey, input: { ...input, restorePointId: point } } })).structuredContent, { ok: true, result: plan });
  assert.equal(delivery.upgradeWrites(), 0);
  const approval = await client().POST('/plans/{planId}/approvals', { headers,
    params: { path: { planId: plan.id }, header: key() }, body: { digest: plan.digest } });
  assert.ok(approval.data, JSON.stringify(approval.error));
  const apply = () => client().POST('/plans/{planId}/applications', { headers,
    params: { path: { planId: plan.id }, header: key() }, body: { digest: plan.digest, approvalId: approval.data!.id } });
  const started = await Promise.all([apply(), apply()]);
  assert.ok(started.every(({ data }) => data?.id === plan.id));
  const operation = { operationId: plan.id };
  const waitFor = async (state: Schemas['OperationState'], verify?: (result: Schemas['Operation']) => boolean) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const reply = await client().GET('/operations/{operationId}', { headers, params: { path: operation } });
      if (reply.data?.state === state && (!verify || verify(reply.data))) return reply.data;
      await delay(50);
    }
    assert.fail('The staging schema upgrade did not reach ' + state);
  };
  const retry = () => client().POST('/operations/{operationId}/retries', { headers, params: { path: operation, header: key() } });
  assert.equal((await waitFor('uncertain')).observed, undefined);
  assert.equal((await retry()).response.status, 202);
  assert.equal((await waitFor('uncertain', ({ blockers }) => Boolean(blockers?.[0]?.message.includes('expected data')))).observed, undefined);
  delivery.verifyUpgrade();
  assert.equal((await retry()).response.status, 202);
  const verified = await waitFor('succeeded');
  assert.deepEqual(verified.observed, plan.proposed);
  assert.equal(delivery.upgradeWrites(), 1);
  assert.equal(delivery.upgradeReads(), 2);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: operation })).structuredContent, { ok: true, result: verified });
  const previous = await client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments/{deploymentId}', {
    headers, params: { path: { ...path, deploymentId: current.id } },
  });
  assert.deepEqual(previous.data?.applied, current.proposed);

  const recovery = await client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans', { headers,
    params: { path, header: key() }, body: { action: 'restore', restorePointId: point, expectedAppliedDigest: plan.proposed!.digest } });
  assert.ok(recovery.data, JSON.stringify(recovery.error));
  assert.deepEqual(recovery.data.proposed, current.proposed);
  const restoreId = recovery.data.id;
  const restorePath = { planId: restoreId };
  const restoreApproval = await client().POST('/plans/{planId}/approvals', { headers, params: { path: restorePath, header: key() },
    body: { digest: recovery.data.digest } });
  assert.ok(restoreApproval.data, JSON.stringify(restoreApproval.error));
  const restore = await client().POST('/plans/{planId}/applications', { headers, params: { path: restorePath, header: key() },
    body: { digest: recovery.data.digest, approvalId: restoreApproval.data.id } });
  assert.equal(restore.data?.id, restoreId);
  operation.operationId = restoreId;
  await waitFor('uncertain');
  assert.equal((await retry()).response.status, 202);
  assert.deepEqual((await waitFor('succeeded')).observed, current.proposed);
}
