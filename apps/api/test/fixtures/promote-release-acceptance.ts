import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { verifyStageRelease } from './stage-release-acceptance.ts';

type Context = Parameters<typeof verifyStageRelease>[0];
type Plan = components['schemas']['Plan'];
type State = components['schemas']['OperationState'];

export async function verifyPromotion({ current, production, client, auth, mcp, delivery, withWorkerHeld }: Context & {
  withWorkerHeld(run: () => Promise<void>): Promise<boolean | undefined>;
}) {
  const previous = production.proposed!;
  const priorPromotions = delivery.promotionAttempts();
  const path = { teamId: current.scope.teamId!, appId: current.scope.appId!, environment: 'production' };
  const input = { action: 'promote_release' as const, expectedAppliedDigest: previous.digest, stagingDeploymentId: current.id };
  const headers = auth('draft-owner');
  const header = (key = randomUUID().toString()) => ({ 'Idempotency-Key': key });
  const preview = (body = input, key?: string, operator = headers) => client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans', {
    headers: operator, params: { path, header: header(key) }, body,
  });
  assert.equal((await preview(input, undefined, auth('outside-team'))).response.status, 404);
  assert.equal((await preview({ ...input, stagingDeploymentId: production.id })).response.status, 404);
  assert.equal((await preview({ ...input, expectedAppliedDigest: 'sha256:' + '1'.repeat(64) })).response.status, 412);
  delivery.blockPromotion('staging-changed');
  const blocked = await preview();
  assert.match(blocked.data?.blockers[0]?.message ?? '', /Staging no longer matches/);
  assert.equal(delivery.promotionAttempts(), priorPromotions);
  delivery.blockPromotion();
  const key = randomUUID();
  const draft = await preview(input, key);
  assert.equal(draft.response.status, 201, JSON.stringify(draft.error));
  assert.deepEqual(draft.data?.blockers, []);
  assert.deepEqual(draft.data?.expected, previous);
  assert.deepEqual(draft.data?.proposed, current.proposed);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_deployment', arguments: { ...path, input, requestKey: key } })).structuredContent,
    { ok: true, result: draft.data });
  async function approve(plan: Plan) {
    const selected = { planId: plan.id };
    const approved = await client().POST('/plans/{planId}/approvals', {
      headers, params: { path: selected, header: header() }, body: { digest: plan.digest },
    });
    assert.equal(approved.response.status, 200, JSON.stringify(approved.error));
    return (operator = headers) => client().POST('/plans/{planId}/applications', {
      headers: operator, params: { path: selected, header: header() }, body: { digest: plan.digest, approvalId: approved.data!.id },
    });
  }
  const cancel = (plan: Plan, operator = headers) => client().POST('/operations/{operationId}/cancellation', {
    headers: operator, params: { path: { operationId: plan.id }, header: header() },
  });
  const approved = await approve(draft.data!);
  assert.equal((await approved(auth('draft-owner', 'automation-client'))).response.status, 403);
  assert.equal(await withWorkerHeld(async () => {
    const queued = await approved();
    assert.equal(queued.data?.state, 'queued');
    assert.equal(queued.data?.cancellable, true);
    assert.equal((await cancel(draft.data!, auth('outside-team'))).response.status, 404);
    assert.equal((await cancel(draft.data!, auth('draft-owner', 'automation-client'))).response.status, 403);
    const tool = await mcp.callTool({ name: 'platfolio_cancel_operation', arguments: { operationId: draft.data!.id, requestKey: randomUUID() } });
    const replay = await cancel(draft.data!);
    assert.equal(replay.data?.state, 'cancelled');
    assert.deepEqual(tool.structuredContent, { ok: true, result: replay.data });
  }), true);
  assert.equal(delivery.promotionAttempts(), priorPromotions);

  const fresh = await preview();
  assert.deepEqual(fresh.data?.blockers, []);
  const plan = fresh.data!;
  const apply = await approve(plan);
  const [a, b] = await Promise.all([apply(), apply()]);
  assert.equal(a.data?.id, b.data?.id);
  const opPath = { operationId: plan.id };
  const wait = async (state: State) => {
    for (let trial = 0; trial < 60; trial++) {
      const result = await client().GET('/operations/{operationId}', { headers, params: { path: opPath } });
      if (result.data?.state === state) return result.data;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.fail('Production promotion did not reach ' + state);
  };
  assert.equal((await wait('uncertain')).observed, undefined);
  assert.equal(delivery.promotionAttempts(), priorPromotions + 1);
  assert.equal((await cancel(plan)).response.status, 409);
  delivery.revealProduction();
  assert.equal((await client().POST('/operations/{operationId}/retries', {
    headers, params: { path: opPath, header: header() },
  })).response.status, 202);
  const confirmed = await wait('succeeded');
  assert.deepEqual(confirmed.observed, current.proposed);
  assert.equal(delivery.promotionAttempts(), priorPromotions + 1);
  const active = await client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}', { headers, params: { path } });
  assert.deepEqual(active.data?.applied, current.proposed);
  const historical = await client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments/{deploymentId}', {
    headers, params: { path: { ...path, deploymentId: production.id } },
  });
  assert.deepEqual(historical.data?.applied, previous);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: opPath })).structuredContent, { ok: true, result: confirmed });
  return plan;
}
