import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';
import type { ReviewedRedeploy } from '../../../../packages/contracts/src/customer-hosting-commands.ts';
import type { StateSnapshot } from '@platfolio/contracts';

export function coldDeploymentFixture() {
  let dispatches = 0;
  let visible = false;
  let available = false;
  return {
    dispatch({ target, environment, previous, checkOnly }: ReviewedRedeploy) {
      assert.equal(target.workspaceId, 'fixture-hosting-target');
      assert.equal(environment, 'production');
      assert.equal(previous[0]?.deploymentId, 'fixture-deployment');
      if (checkOnly) return Response.json(available ? 'ready' : 'registry');
      dispatches++;
      return new Response(null, { status: 503 });
    },
    observe(snapshot: object | undefined) {
      if (!snapshot) return new Response(null, { status: 204 });
      const state = snapshot as StateSnapshot;
      return Response.json(visible ? { ...state, services: state.services.map((row) =>
        row.environment === 'production' ? { ...row, deploymentId: 'fixture-redeploy' } : row) } : state);
    },
    reveal() { visible = true; },
    restoreRegistry() { available = true; },
    attempts: () => dispatches,
  };
}

export async function verifyColdRedeploy(options: {
  applied: components['schemas']['Operation']; client: () => ReturnType<typeof createProductClient>;
  headers: { Authorization: string }; mcp: Client; provider: ReturnType<typeof coldDeploymentFixture>;
}) {
  const { applied, client, headers, mcp, provider } = options;
  const pin = applied.observed!;
  const scope = { teamId: applied.scope.teamId!, appId: applied.scope.appId!, environment: applied.scope.environment! };
  const idempotency = () => ({ 'Idempotency-Key': randomUUID() });
  const requestKey = randomUUID();
  const input = { action: 'redeploy' as const, expectedAppliedDigest: pin.digest };
  const preview = (key: string, expectedAppliedDigest = pin.digest) => client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans', {
    headers, body: { ...input, expectedAppliedDigest }, params: { path: scope, header: { 'Idempotency-Key': key } },
  });
  assert.equal((await preview(randomUUID(), 'sha256:' + 'f'.repeat(64))).response.status, 412);
  const missing = await preview(randomUUID());
  assert.equal(missing.data?.blockers[0]?.code, 'artifact_verification_failed');
  assert.equal((await client().POST('/plans/{planId}/approvals', { headers,
    params: { path: { planId: missing.data!.id }, header: idempotency() }, body: { digest: missing.data!.digest },
  })).response.status, 422);
  assert.equal(provider.attempts(), 0);
  provider.restoreRegistry();
  const review = await preview(requestKey);
  assert.equal(review.response.status, 201, JSON.stringify(review.error));
  assert.deepEqual(review.data?.expected, pin);
  assert.deepEqual(review.data?.proposed, pin);
  assert.deepEqual(review.data?.blockers, []);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_deployment', arguments: { ...scope, requestKey, input } })).structuredContent,
    { ok: true, result: review.data });
  const competing = await preview(randomUUID());
  const filtered = await client().GET('/teams/{teamId}/deployments', {
    headers, params: { path: { teamId: scope.teamId }, query: { state: 'needs_attention' } },
  });
  assert.equal(filtered.response.status, 200, JSON.stringify(filtered.error));
  assert.equal(filtered.data?.items.find(({ id }) => id === review.data?.id)?.review?.status, 'awaiting_approval');
  assert.equal(filtered.data?.items.find(({ id }) => id === missing.data?.id)?.review?.status, 'blocked');


  async function submit(plan: components['schemas']['Plan']) {
    const path = { planId: plan.id };
    const approval = await client().POST('/plans/{planId}/approvals', {
      headers, params: { path, header: idempotency() }, body: { digest: plan.digest },
    });
    const apply = () => client().POST('/plans/{planId}/applications', { headers, params: { path, header: idempotency() },
      body: { digest: plan.digest, approvalId: approval.data!.id } });
    return { approval, apply };
  }
  const { approval, apply } = await submit(review.data!);
  assert.equal(approval.response.status, 200);
  const submissions = await Promise.all([apply(), apply()]);
  assert.ok(submissions.every(({ response, data }) => response.status === 202 && data?.id === review.data!.id));
  const path = { operationId: review.data!.id };
  async function observes(state: components['schemas']['OperationState']) {
    const deadline = Date.now() + 7500;
    do {
      const read = await client().GET('/operations/{operationId}', { headers, params: { path } });
      if (read.data?.state === state) return read.data;
      await new Promise((done) => setTimeout(done, 50));
    } while (Date.now() < deadline);
    assert.fail('Expected the cold redeploy operation to reach ' + state);
  }
  assert.equal((await observes('uncertain')).action, 'redeploy');
  assert.equal(provider.attempts(), 1);
  const queuedConflict = await submit(competing.data!);
  assert.equal((await queuedConflict.apply()).response.status, 409);
  provider.reveal();
  assert.equal((await client().POST('/operations/{operationId}/retries', { headers, params: { path, header: idempotency() } })).response.status, 202);
  const verified = await observes('succeeded');
  assert.deepEqual(verified.observed, pin);
  assert.deepEqual(verified.before, pin);
  assert.equal(provider.attempts(), 1);
  assert.equal((await queuedConflict.apply()).response.status, 412);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: path })).structuredContent, { ok: true, result: verified });
}
