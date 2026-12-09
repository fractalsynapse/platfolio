import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { createProductClient } from '@platfolio/ui/sdk';

type Authorization = { Authorization: string };

export async function verifyMarketplaceReenrollment({ rest, mcp, team, ownerHeaders, strangerHeaders, owner, headers, hubTeamId,
  freshAuthorization, enroll, waitForOperation, revocations }: {
  rest: ReturnType<typeof createProductClient>; mcp: Client; team: { teamId: string }; owner: string;
  ownerHeaders: Authorization; strangerHeaders: Authorization; headers(subject: string, client?: string): Authorization;
  hubTeamId: string; freshAuthorization: string; enroll(key: string): Promise<{ response: Response }>;
  waitForOperation(operationId: string, expected: string): Promise<void>; revocations(): number;
}) {
  const requestKey = randomUUID();
  const preview = (headers = ownerHeaders) => rest.POST('/teams/{teamId}/marketplace-connection/disconnection-plans', {
    headers, params: { path: team, header: { 'Idempotency-Key': requestKey } },
  });
  assert.equal((await preview(strangerHeaders)).response.status, 404);
  const planned = await preview();
  assert.ok(planned.data, JSON.stringify(planned.error));
  const plan = planned.data;
  const proposal = await mcp.callTool({ name: 'platfolio_plan_marketplace_disconnection', arguments: { ...team, requestKey } });
  assert.deepEqual(proposal.structuredContent, { ok: true, result: plan });
  assert.equal(revocations(), 0);
  const reviewParams = { path: { planId: plan.id }, header: { 'Idempotency-Key': randomUUID() } };
  const approval = await rest.POST('/plans/{planId}/approvals', { headers: ownerHeaders, params: reviewParams, body: { digest: plan.digest } });
  assert.ok(approval.data, JSON.stringify(approval.error));
  const apply = (approvalId: string, headers = ownerHeaders) => rest.POST('/plans/{planId}/applications', {
    headers, params: reviewParams, body: { digest: plan.digest, approvalId },
  });
  const approved = approval.data.id;
  assert.equal((await apply(randomUUID())).response.status, 412);
  assert.equal((await apply(approved, headers(owner, 'machine-fixture'))).response.status, 403);
  const [firstReceipt, secondReceipt] = await Promise.all([apply(approved), apply(approved)]);
  assert.ok(firstReceipt.data, JSON.stringify(firstReceipt.error));
  assert.deepEqual(secondReceipt.data, firstReceipt.data);
  assert.equal(revocations(), 1);
  assert.equal(firstReceipt.data.state, 'succeeded');
  assert.equal((await rest.GET('/teams/{teamId}/marketplace-connection', { headers: ownerHeaders, params: { path: team } })).data?.state, 'revoked');
  assert.equal((await rest.GET('/setup', { headers: ownerHeaders })).data?.currentStep, 'ready');
  assert.equal((await enroll('retry-revoked-marketplace')).response.status, 409);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: { operationId: plan.id } })).structuredContent,
    { ok: true, result: firstReceipt.data });
  const fresh = (key: string, enrollmentIntentId: string = freshAuthorization) =>
    rest.POST('/teams/{teamId}/marketplace-connection', { headers: ownerHeaders,
      params: { path: team, header: { 'Idempotency-Key': key } },
      body: { enable: true, hubTeamId, enrollmentIntentId } });
  assert.equal((await fresh(randomUUID(), 'invalid-handoff')).response.status, 422);
  const authorized = (await fresh(randomUUID())).data;
  assert.ok(authorized);
  await waitForOperation(authorized.id, 'succeeded');
  const after = await rest.GET('/teams/{teamId}/marketplace-connection', { headers: ownerHeaders, params: { path: team } });
  assert.deepEqual(after.data, { state: 'connected', hubTeamId });
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_marketplace_connection', arguments: team })).structuredContent,
    { ok: true, result: after.data });
  assert.equal(revocations(), 1);
}
