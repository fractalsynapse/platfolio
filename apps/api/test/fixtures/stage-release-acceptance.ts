import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';
import type { stagedReleaseWorker } from './staged-release-worker.ts';

export async function verifyStageRelease({ current, production, client, auth, mcp, delivery }: {
  current: components['schemas']['Plan']; production: components['schemas']['Plan'];
  client: () => ReturnType<typeof createProductClient>;
  auth: (subject: string, azp?: string) => { Authorization: string };
  mcp: Client; delivery: ReturnType<typeof stagedReleaseWorker>;
}) {
  const path = { teamId: current.scope.teamId!, appId: current.scope.appId!, environment: 'staging' };
  const headers = auth('draft-owner');
  const header = (key = randomUUID().toString()) => ({ 'Idempotency-Key': key });
  const input = { action: 'stage_release' as const, candidateReleaseId: delivery.candidate.receipt.releaseId,
    expectedAppliedDigest: current.proposed!.digest };
  const preview = (body = input, key?: string, operator = headers, environment = path.environment) => client()
    .POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans', {
      headers: operator, params: { path: { ...path, environment }, header: header(key) }, body,
    });
  assert.equal((await preview()).response.status, 404, 'publishing alone does not authorize a release');
  for (const { receipt, acquisition } of [delivery.candidate, delivery.incompatible, delivery.foreign]) {
    const acquired = await client().POST('/teams/{teamId}/receipts', {
      headers, params: { path: { teamId: path.teamId }, header: header() }, body: { releaseId: receipt.releaseId },
    });
    assert.deepEqual(acquired.data, { ...receipt, teamId: path.teamId, version: acquisition.release.version,
      pin: { ...receipt.pin, images: receipt.pin.images?.map((pin) => ({
        ...pin, repository: 'ghcr.io/platfolio-fixtures/starter-web',
      })) } });
  }
  assert.equal((await preview(input, undefined, auth('outside-team'))).response.status, 404);
  assert.equal((await preview(input, undefined, headers, 'production')).response.status, 422);
  assert.equal((await preview({ ...input, expectedAppliedDigest: 'sha256:' + 'a'.repeat(64) })).response.status, 412);
  assert.equal((await preview({ ...input, candidateReleaseId: delivery.foreign.receipt.releaseId })).response.status, 404);
  const unsuitable = await preview({ ...input, candidateReleaseId: delivery.incompatible.receipt.releaseId });
  assert.ok(unsuitable.data?.blockers.some(({ message }) => message.includes('hosting recipe')), JSON.stringify(unsuitable));
  const approve = (plan: components['schemas']['Plan']) => client().POST('/plans/{planId}/approvals', {
    headers, params: { path: { planId: plan.id }, header: header() }, body: { digest: plan.digest },
  });
  const upstream = await preview();
  assert.equal(upstream.data?.blockers[0]?.code, 'artifact_verification_failed');
  assert.equal((await approve(upstream.data!)).response.status, 422);
  assert.equal(delivery.stagingAttempts(), 0);
  delivery.setRetained();
  const key = randomUUID();
  const staged = await preview(input, key);
  assert.equal(staged.response.status, 201, JSON.stringify(staged.error));
  assert.deepEqual(staged.data?.blockers, []);
  assert.deepEqual(staged.data?.expected, current.proposed);
  assert.deepEqual(staged.data?.proposed, delivery.candidate.receipt.pin);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_deployment', arguments: { ...path, input, requestKey: key } })).structuredContent,
    { ok: true, result: staged.data });
  assert.equal(delivery.stagingAttempts(), 0);
  const plan = staged.data!;
  const approval = await approve(plan);
  assert.equal(approval.response.status, 200, JSON.stringify(approval.error));
  const apply = (operator = headers) => client().POST('/plans/{planId}/applications', {
    headers: operator, params: { path: { planId: plan.id }, header: header() }, body: { digest: plan.digest, approvalId: approval.data!.id },
  });
  assert.equal((await apply(auth('draft-owner', 'automation-client'))).response.status, 403);
  delivery.setRetained(false);
  const twice = await Promise.all([apply(), apply()]);
  assert.ok(twice.every(({ response, data }) => response.status === 202 && data?.id === plan.id));
  const operation = { operationId: plan.id };
  async function waitFor(state: components['schemas']['OperationState']) {
    for (let trial = 0; trial < 60; trial++) {
      const result = await client().GET('/operations/{operationId}', { headers, params: { path: operation } });
      if (result.data?.state === state) return result.data;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.fail('The staging journal did not reach ' + state);
  }
  const retry = () => client().POST('/operations/{operationId}/retries', {
    headers, params: { path: operation, header: header() },
  });
  const missing = await waitFor('failed');
  assert.equal(missing.blockers[0]?.code, 'artifact_verification_failed');
  assert.equal(delivery.stagingAttempts(), 0);
  delivery.setRetained();
  assert.equal((await retry()).response.status, 202);
  assert.equal((await waitFor('uncertain')).observed, undefined);
  assert.equal(delivery.stagingAttempts(), 1);
  delivery.reveal();
  assert.equal((await retry()).response.status, 202);
  const verified = await waitFor('succeeded');
  assert.deepEqual(verified.observed, delivery.candidate.receipt.pin);
  assert.equal(delivery.stagingAttempts(), 1);
  const productionEvidence = await client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments/{deploymentId}', {
    headers, params: { path: { ...path, environment: 'production', deploymentId: production.id } },
  });
  assert.deepEqual(productionEvidence.data?.applied, production.proposed);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: operation })).structuredContent, { ok: true, result: verified });
  assert.equal((await preview()).response.status, 412);
  assert.deepEqual((await preview(input, key)).data, plan, 'a saved request can be replayed after the stage is applied');
  return plan;
}
