import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { signToken, type createIdentityFixture } from '@platfolio/contracts';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';
import type { fixtureAppAccessGrants } from './app-access-grants.ts';

type Buyer = {
  path: { teamId: string; appId: string; environment: string };
  api: string;
  identity: ReturnType<typeof createIdentityFixture>;
  auth: (subject?: string, azp?: string) => { Authorization: string };
  client: () => ReturnType<typeof createProductClient>;
  localOrigin: () => string;
  grants: ReturnType<typeof fixtureAppAccessGrants>;
};

async function verifyPrivateOperation(buyer: Buyer, operationId: string, privateValues: string[]) {
  const mcp = new Client({ name: 'app-access-acceptance', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  try {
    const token = signToken(buyer.identity, { subject: 'owner', audience: buyer.api + '/mcp', scope: 'platfolio.user plan:read' });
    await mcp.connect(new StreamableHTTPClientTransport(new URL('/mcp', buyer.localOrigin()),
      { requestInit: { headers: { Authorization: 'Bearer ' + token } } }));
    const result = await mcp.callTool({ name: 'platfolio_get_operation', arguments: { operationId } });
    assert.equal(result.isError, true);
    assert.match(JSON.stringify(result.structuredContent), /404/);
    for (const value of privateValues) assert.ok(!JSON.stringify(result).includes(value));
  } finally { await mcp.close(); }
}

export async function verifyAppAccessRevocation(buyer: Buyer, grantId: string, address: string, restart?: () => Promise<void>) {
  const key = randomUUID();
  const header = (requestKey = randomUUID()) => ({ 'Idempotency-Key': requestKey });
  const preview = (id = grantId, actor = 'owner', client = 'platfolio-web', requestKey = key, environment = buyer.path.environment) =>
    buyer.client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/app-access/plans', {
      headers: buyer.auth(actor, client), params: { path: { ...buyer.path, environment }, header: header(requestKey) },
      body: { action: 'revoke_app_grant', grantId: id },
    });
  const approve = (plan: components['schemas']['Plan']) => buyer.client().POST('/plans/{planId}/approvals', {
    headers: buyer.auth(), params: { path: { planId: plan.id }, header: header() }, body: { digest: plan.digest },
  });
  const apply = (plan: components['schemas']['Plan'], approvalId: string, client = 'platfolio-web') =>
    buyer.client().POST('/plans/{planId}/applications', { headers: buyer.auth('owner', client),
      params: { path: { planId: plan.id }, header: header() }, body: { digest: plan.digest, approvalId } });
  const read = (planId: string, actor = 'owner', client = 'platfolio-web') => buyer.client().GET('/operations/{operationId}', {
    headers: buyer.auth(actor, client), params: { path: { operationId: planId } },
  });

  assert.equal((await preview(grantId, 'member')).response.status, 403);
  assert.equal((await preview(grantId, 'outside')).response.status, 404);
  assert.equal((await preview(grantId, 'owner', 'automation-client')).response.status, 403);
  assert.equal((await preview(grantId, 'owner', 'platfolio-web', randomUUID(), 'staging')).response.status, 409);
  assert.equal((await preview(randomUUID(), 'owner', 'platfolio-web', randomUUID())).response.status, 404);
  const initial = await preview();
  assert.equal(initial.response.status, 201, JSON.stringify(initial.error));
  assert.equal(initial.data?.changes[0], address);
  const plan = initial.data!;
  assert.deepEqual((await preview()).data, plan);
  assert.equal((await apply(plan, randomUUID())).response.status, 412);
  assert.equal((await buyer.client().GET('/plans/{planId}', {
    headers: buyer.auth('owner', 'automation-client'), params: { path: { planId: plan.id } },
  })).response.status, 404);
  const approval = await approve(plan);
  assert.equal(approval.response.status, 200, JSON.stringify(approval.error));
  assert.equal((await apply(plan, approval.data!.id, 'automation-client')).response.status, 403);
  buyer.grants.active(grantId);
  const stale = await apply(plan, approval.data!.id);
  assert.equal(stale.data?.state, 'failed', JSON.stringify(stale.error));
  assert.match(stale.data?.blockers[0]?.message ?? '', /grant changed/);
  const drift = (await preview(grantId, 'owner', 'platfolio-web', randomUUID())).data!;
  const driftApproval = (await approve(drift)).data!;
  buyer.grants.host('replaced-hosting-deployment');
  assert.match((await apply(drift, driftApproval.id)).data?.blockers[0]?.message ?? '', /deployment or sign-in connection changed/);
  assert.equal(buyer.grants.changes(), 0);

  const fresh = (await preview(grantId, 'owner', 'platfolio-web', randomUUID())).data!;
  const freshApproval = (await approve(fresh)).data!;
  buyer.grants.loseNextRevocation();
  assert.equal((await apply(fresh, freshApproval.id)).data?.state, 'uncertain');
  if (restart) await restart();
  assert.equal((await read(fresh.id)).data?.state, 'uncertain');
  assert.equal((await read(fresh.id, 'member')).response.status, 404);
  const retried = await buyer.client().POST('/operations/{operationId}/retries', { headers: buyer.auth(),
    params: { path: { operationId: fresh.id }, header: header() } });
  assert.equal(retried.data?.state, 'succeeded', JSON.stringify(retried.error));
  assert.equal(retried.data?.evidence[0]?.source, 'application');
  assert.deepEqual((await apply(fresh, freshApproval.id)).data, retried.data);
  assert.equal(buyer.grants.changes(), 1);
  assert.equal((await read(fresh.id, 'owner', 'automation-client')).response.status, 404);
  await verifyPrivateOperation(buyer, fresh.id, [address]);
}

export async function verifyReviewedEnrollment(buyer: Buyer) {
  const publicChange = { action: 'change_enrollment', mode: 'public', defaultRole: 'member' } as const;
  const change = (body: components['schemas']['AppAccessChange'] = publicChange) =>
    buyer.client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/app-access/plans', {
      headers: buyer.auth(), params: { path: buyer.path, header: { 'Idempotency-Key': randomUUID() } }, body,
    });
  const approve = (plan: components['schemas']['Plan']) => buyer.client().POST('/plans/{planId}/approvals', {
    headers: buyer.auth(), params: { path: { planId: plan.id }, header: { 'Idempotency-Key': randomUUID() } }, body: { digest: plan.digest },
  });
  const apply = (plan: components['schemas']['Plan'], approvalId: string) => buyer.client().POST('/plans/{planId}/applications', {
    headers: buyer.auth(), params: { path: { planId: plan.id }, header: { 'Idempotency-Key': randomUUID() } }, body: { digest: plan.digest, approvalId },
  });
  buyer.grants.registrations(false);
  const blocked = await change();
  assert.equal(blocked.response.status, 201, JSON.stringify(blocked.error));
  assert.equal(blocked.data?.blockers[0]?.code, 'integration_unverified');
  assert.equal((await approve(blocked.data!)).response.status, 422);
  buyer.grants.registrations(true);
  assert.equal((await change({ ...publicChange, defaultRole: 'owner' })).data?.blockers[0]?.code, 'integration_unverified');
  const fresh = (await change()).data!;
  const approval = (await approve(fresh)).data!;
  buyer.grants.registrations(false);
  const lostSupport = await apply(fresh, approval.id);
  assert.equal(lostSupport.data?.state, 'failed', JSON.stringify(lostSupport.error));
  assert.equal(buyer.grants.policy().mode, 'invite_only');
  buyer.grants.registrations(true);
  const reviewed = (await change()).data!;
  const pendingClose = (await change({ action: 'change_enrollment', mode: 'closed' })).data!;
  const enabled = await apply(reviewed, (await approve(reviewed)).data!.id);
  assert.equal(enabled.data?.state, 'succeeded', JSON.stringify(enabled.error));
  assert.equal(buyer.grants.policy().defaultRole, 'member');
  await verifyPrivateOperation(buyer, reviewed.id, reviewed.changes.slice(3));
  const stale = await apply(pendingClose, (await approve(pendingClose)).data!.id);
  assert.equal(stale.data?.state, 'failed');
  assert.match(stale.data?.blockers[0]?.message ?? '', /policy changed/);
  const close = (await change({ action: 'change_enrollment', mode: 'closed' })).data!;
  assert.equal((await apply(close, (await approve(close)).data!.id)).data?.state, 'succeeded');
  assert.equal(buyer.grants.policy().mode, 'closed');
}

export async function verifyAppAccessRecovery(buyer: Buyer & { recoveryDispatches: string[] }, grantId: string, address: string) {
  const header = () => ({ 'Idempotency-Key': randomUUID() });
  const preview = (actor = 'owner', client = 'platfolio-web') =>
    buyer.client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/app-access/plans', {
      headers: buyer.auth(actor, client), params: { path: buyer.path, header: header() },
      body: { action: 'recover_app_account', grantId },
    });
  assert.equal((await preview()).response.status, 409);
  buyer.grants.active(grantId, randomUUID());
  assert.equal((await preview('member')).response.status, 403);
  assert.equal((await preview('owner', 'automation-client')).response.status, 403);
  const planned = await preview();
  assert.equal(planned.response.status, 201, JSON.stringify(planned.error));
  const plan = planned.data!;
  assert.equal(plan.action, 'recover_app_account');
  assert.ok(!JSON.stringify(plan).includes(address));
  const path = { planId: plan.id };
  const recipient = (actor = 'owner', client = 'platfolio-web') => buyer.client().GET('/plans/{planId}/app-access-recipient', {
    headers: buyer.auth(actor, client), params: { path },
  });
  assert.deepEqual((await recipient()).data, { address });
  assert.equal((await recipient('member')).response.status, 404);
  assert.equal((await recipient('owner', 'automation-client')).response.status, 403);
  assert.deepEqual(buyer.recoveryDispatches, []);
  const approval = await buyer.client().POST('/plans/{planId}/approvals', {
    headers: buyer.auth(), params: { path, header: header() }, body: { digest: plan.digest },
  });
  assert.equal(approval.response.status, 200, JSON.stringify(approval.error));
  const apply = () => buyer.client().POST('/plans/{planId}/applications', {
    headers: buyer.auth(), params: { path, header: header() }, body: { digest: plan.digest, approvalId: approval.data!.id },
  });
  const sent = await apply();
  assert.equal(sent.response.status, 202, JSON.stringify(sent.error));
  assert.equal(sent.data?.state, 'succeeded');
  assert.ok(!JSON.stringify(sent.data).includes(address));
  assert.deepEqual((await apply()).data, sent.data);
  assert.deepEqual(buyer.recoveryDispatches, [plan.id]);
  await verifyPrivateOperation(buyer, plan.id, [address]);
}
