import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';

type Headers = { Authorization: string };
type Plan = components['schemas']['Plan'];
type Operation = components['schemas']['Operation'];

export async function verifyWorkspaceRemoval(input: {
  rest: ReturnType<typeof createProductClient>; mcp: Client; teamId: string; spokeId: string; projectId: string; unrelatedSpokeId: string;
  owner: Headers; automation: Headers; outside: Headers; installedRelease: string;
  simulateInventoryChange: (changed: boolean) => void; writes: () => number;
  waitFor: (id: string, state: Extract<Operation['state'], 'uncertain' | 'succeeded'>) => Promise<Operation>;
}) {
  const { rest, mcp, owner, automation, outside, teamId, spokeId, unrelatedSpokeId, installedRelease, waitFor, writes } = input;
  const team = { teamId };
  const action = { action: 'remove', spokeId, checkpointIds: [] } as const;
  const header = (key = randomUUID()) => ({ 'Idempotency-Key': key });
  const review = (headers = owner, key = randomUUID(), checkpointIds: string[] = []) => rest.POST('/teams/{teamId}/spoke-plans', {
    headers, params: { path: team, header: header(key) }, body: { ...action, checkpointIds },
  });
  const approve = (plan: Plan) => rest.POST('/plans/{planId}/approvals', { headers: owner,
    params: { path: { planId: plan.id }, header: header() }, body: { digest: plan.digest } });
  const apply = (plan: Plan, approvalId: string, headers = owner) => rest.POST('/plans/{planId}/applications', { headers,
    params: { path: { planId: plan.id }, header: header() }, body: { digest: plan.digest, approvalId } });
  const get = (id: string, headers = owner) => rest.GET('/teams/{teamId}/spokes/{spokeId}', {
    headers, params: { path: { ...team, spokeId: id } },
  });
  assert.equal((await review(outside)).response.status, 404);
  assert.equal((await review(owner, randomUUID(), ['unverified-private-checkpoint'])).response.status, 422);
  const requestKey = randomUUID();
  const preview = await review(owner, requestKey);
  assert.ok(preview.data, JSON.stringify(preview.error));
  assert.equal(preview.data.expected?.releaseId, installedRelease);
  assert.equal(preview.data.evidence?.[0]?.reference, input.projectId);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_spoke_change', arguments: {
    teamId, requestKey, input: action,
  } })).structuredContent, { ok: true, result: preview.data });
  const permitted = await approve(preview.data);
  assert.ok(permitted.data);
  assert.equal((await apply(preview.data, permitted.data.id, automation)).response.status, 403);
  input.simulateInventoryChange(true);
  assert.equal((await apply(preview.data, permitted.data.id)).response.status, 412);
  assert.equal(writes(), 0);
  input.simulateInventoryChange(false);
  const applied = await Promise.all([apply(preview.data, permitted.data.id), apply(preview.data, permitted.data.id)]);
  assert.ok(applied.every(({ response, data }) => response.status === 202 && data?.id === preview.data?.id));
  const pending = await waitFor(preview.data.id, 'uncertain');
  assert.equal(pending.retryable, true);
  assert.equal(writes(), 1);
  const target = { operationId: pending.id };
  assert.equal((await rest.POST('/operations/{operationId}/retries', { headers: automation, params: { path: target, header: header() } })).response.status, 403);
  assert.equal((await rest.POST('/operations/{operationId}/retries', { headers: owner, params: { path: target, header: header() } })).response.status, 202);
  const complete = await waitFor(pending.id, 'succeeded');
  assert.equal(writes(), 1, 'read-back does not resubmit deletion');
  assert.ok(complete.evidence.some(({ reference, result }) => reference === 'Verify the hosting project is gone' && result === 'verified'));
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: target })).structuredContent, { ok: true, result: complete });
  const retired = await get(spokeId);
  assert.equal(retired.data?.site, undefined);
  assert.ok(retired.data?.evidence?.some(({ link, result }) => link?.rel === 'workspace-removal' && result === 'verified'));
  const list = await rest.GET('/teams/{teamId}/spokes', { headers: owner, params: { path: team } });
  assert.ok(list.data && !list.data.items.some(({ id }) => id === spokeId));
  assert.ok(list.data.items.some(({ id }) => id === unrelatedSpokeId));
  assert.equal((await get(spokeId, outside)).response.status, 404);
}
