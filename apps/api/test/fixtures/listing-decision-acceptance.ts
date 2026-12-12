import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { CustomerHostingCommand } from '@platfolio/contracts';
import type { createProductClient } from '@platfolio/ui/sdk';

const hubListingId = 'fixture-published-listing';

export function listingDecisionWorker() {
  let state: 'published' | 'unlisted' | 'retired' = 'published';
  let revision = 'published-revision';
  let coverage: components['schemas']['Coverage'] = { teamId: 'fixture-listing-buyer', listingId: hubListingId, state: 'pending' };
  let coverageRevision = 'initial';
  let writes = 0;
  return {
    count: () => writes,
    reply(command: CustomerHostingCommand) {
      if (command.action !== 'marketplace-listing-decision') return;
      const { body } = command;
      assert.equal(body.listingId, hubListingId);
      switch (body.kind) {
        case 'visibility-read': return Response.json({ state, revision, listingId: hubListingId });
        case 'visibility-write': {
          if (revision !== body.decision.expectedRevision) return Response.json({}, { status: 409 });
          writes++;
          state = body.decision.state;
          revision = 'updated-revision';
          return Response.json({ state, revision, listingId: hubListingId });
        }
        case 'coverage-read':
          assert.equal(body.buyerTeamId, coverage.teamId);
          return Response.json({ coverage, revision: coverageRevision });
        case 'buyer-coverage-read': return Response.json(coverage);
        case 'coverage-write': {
          assert.equal(body.buyerTeamId, coverage.teamId);
          if (coverageRevision !== body.decision.expectedRevision) return Response.json({}, { status: 409 });
          writes++;
          const { endsAt } = body.decision;
          coverage = { ...coverage, state: body.decision.action === 'grant' ? 'active' : 'revoked', ...(endsAt ? { endsAt } : {}) };
          coverageRevision = body.decision.planId;
          return Response.json({ coverage, revision: coverageRevision });
        }
      }
    },
  };
}

export async function verifyListingDecisionGateways(client: ReturnType<typeof createProductClient>, mcp: Client,
  scope: { teamId: string; listingId: string }, headers: { Authorization: string }, outside: { Authorization: string },
  worker: ReturnType<typeof listingDecisionWorker>) {
  const { teamId, listingId } = scope;
  const idempotency = (key = randomUUID()) => ({ 'Idempotency-Key': key });
  const visible = { listingId, state: 'retired' } as const;
  const key = randomUUID();
  const params = { path: { teamId }, header: idempotency(key) };
  assert.equal((await client.POST('/teams/{teamId}/listing-visibility-plans', { headers: outside, params, body: visible })).response.status, 404);
  const tool = await mcp.callTool({ name: 'platfolio_plan_listing_visibility', arguments: { teamId, requestKey: key, input: visible } });
  const review = await client.POST('/teams/{teamId}/listing-visibility-plans', { headers, params, body: visible });
  assert.equal(review.response.status, 201, JSON.stringify(review.error));
  assert.ok(review.data);
  assert.deepEqual(tool.structuredContent, { ok: true, result: review.data });
  assert.equal(worker.count(), 0);
  async function approveAndApply(plan: components['schemas']['Plan']) {
    const params = { path: { planId: plan.id }, header: idempotency() };
    const approve = await client.POST('/plans/{planId}/approvals', { headers, params, body: { digest: plan.digest } });
    assert.equal(approve.response.status, 200, JSON.stringify(approve.error));
    assert.ok(approve.data);
    const body = { digest: plan.digest, approvalId: approve.data.id };
    const applied = await client.POST('/plans/{planId}/applications', { headers, params, body });
    assert.equal(applied.response.status, 202, JSON.stringify(applied.error));
    assert.equal(applied.data?.state, 'succeeded');
    const observed = await client.GET('/operations/{operationId}', { headers, params: { path: { operationId: plan.id } } });
    assert.deepEqual(observed.data, applied.data);
    assert.deepEqual((await client.POST('/plans/{planId}/applications', { headers, params: { ...params, header: idempotency() }, body })).data, applied.data);
  }
  await approveAndApply(review.data);
  assert.equal(worker.count(), 1);
  const listing = await client.GET('/teams/{teamId}/listings/{listingId}', { headers, params: { path: scope } });
  assert.equal(listing.data?.status, 'retired');
  const grant = { listingId, buyerTeamId: 'fixture-listing-buyer', action: 'grant',
    endsAt: new Date(Date.now() + 300_000).toISOString() } as const;
  const coverage = await client.POST('/teams/{teamId}/coverage-plans', { headers, params: { path: { teamId }, header: idempotency() }, body: grant });
  assert.equal(coverage.response.status, 201, JSON.stringify(coverage.error));
  assert.ok(coverage.data);
  await approveAndApply(coverage.data);
  assert.equal(worker.count(), 2);
  const path = { teamId, listingId: hubListingId };
  assert.equal((await client.GET('/teams/{teamId}/coverage/{listingId}', { headers: outside, params: { path } })).response.status, 404);
  const read = await client.GET('/teams/{teamId}/coverage/{listingId}', { headers, params: { path } });
  assert.deepEqual(read.data, { ...path, state: 'active', endsAt: grant.endsAt });
  const reported = await mcp.callTool({ name: 'platfolio_get_coverage', arguments: path });
  assert.deepEqual(reported.structuredContent, { ok: true, result: read.data });
}
