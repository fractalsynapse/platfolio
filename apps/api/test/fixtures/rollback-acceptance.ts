import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { verifyStageRelease } from './stage-release-acceptance.ts';

type Context = Parameters<typeof verifyStageRelease>[0];

export async function verifyRollback({ client, mcp, auth, current, production, delivery }: Context) {
  const { teamId, appId } = production.scope;
  const path = { teamId: teamId!, appId: appId!, environment: 'production' };
  const input = { action: 'rollback_images' as const, expectedAppliedDigest: current.proposed!.digest, previousDeploymentId: production.id };
  const operator = auth('draft-owner');
  const key = () => ({ 'Idempotency-Key': randomUUID() });
  const draft = (body = input, header = key(), headers = operator) =>
    client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans', { params: { path, header }, body, headers });
  assert.equal((await draft(input, key(), auth('outside-team'))).response.status, 404);
  assert.equal((await draft({ ...input, previousDeploymentId: current.id })).response.status, 404);
  assert.equal((await draft({ ...input, expectedAppliedDigest: production.proposed!.digest })).response.status, 412);
  delivery.blockRollback('rollback-recovery-required');
  const blocked = await draft();
  assert.equal(blocked.response.status, 201);
  assert.match(blocked.data?.blockers[0]?.message ?? '', /compatible.*checkpoint/i);
  assert.equal(delivery.rollbackAttempts(), 0);
  delivery.blockRollback();
  const header = key();
  const prepared = await draft(input, header);
  const plan = prepared.data;
  assert.ok(plan, JSON.stringify(prepared.error));
  assert.deepEqual(plan.blockers, []);
  assert.deepEqual(plan.expected, current.proposed);
  assert.deepEqual(plan.proposed, production.proposed);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_deployment', arguments: { ...path, input,
    requestKey: header['Idempotency-Key'] } })).structuredContent, { ok: true, result: plan });
  const planPath = { planId: plan.id };
  const approved = await client().POST('/plans/{planId}/approvals', {
    headers: operator, params: { path: planPath, header: key() }, body: { digest: plan.digest },
  });
  assert.ok(approved.data, JSON.stringify(approved.error));
  const apply = () => client().POST('/plans/{planId}/applications', {
    headers: operator, params: { path: planPath, header: key() }, body: { digest: plan.digest, approvalId: approved.data!.id },
  });
  const [one, two] = await Promise.all([apply(), apply()]);
  assert.equal(one.data?.id, plan.id);
  assert.equal(two.data?.id, plan.id);
  const opPath = { operationId: plan.id };
  const wait = async (state: 'succeeded' | 'uncertain') => {
    for (let check = 0; check < 60; check++) {
      const { data } = await client().GET('/operations/{operationId}', { headers: operator, params: { path: opPath } });
      if (data?.state === state) return data;
      await delay(50);
    }
    assert.fail('Image rollback did not reach ' + state);
  };
  assert.equal((await wait('uncertain')).observed, undefined);
  const read = (environment: string) => client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}',
    { headers: operator, params: { path: { ...path, environment } } });
  assert.deepEqual((await read('production')).data?.applied, current.proposed);
  assert.equal(delivery.rollbackAttempts(), 1);
  delivery.revealRollback();
  assert.equal((await client().POST('/operations/{operationId}/retries', {
    headers: operator, params: { path: opPath, header: key() },
  })).response.status, 202);
  const confirmed = await wait('succeeded');
  assert.deepEqual(confirmed.observed, production.proposed);
  assert.equal(delivery.rollbackAttempts(), 1);
  assert.deepEqual((await read('staging')).data?.applied, current.proposed);
  assert.deepEqual((await read('production')).data?.applied, production.proposed);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: opPath })).structuredContent,
    { ok: true, result: confirmed });
}
