import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import { signToken, type Store, type createIdentityFixture } from '@platfolio/contracts';
import type { ServiceBindingSuccessorCommand } from '../../../../packages/contracts/src/customer-hosting-commands.ts';
import type { ServiceBindingSuccessorResult } from '../../../../packages/contracts/src/service-binding-peer.ts';
import type { createProductClient } from '@platfolio/ui/sdk';
import { fixtureCallback } from './service-binding-provider-acceptance.ts';
import type { fixtureAppAccessGrants } from './app-access-grants.ts';
import { verifyAppAccessRecovery, verifyAppAccessRevocation, verifyReviewedEnrollment } from './app-access-revocation.ts';

type DTO = components['schemas'];
type Buyer = {
  owner: string;
  path: { teamId: string; appId: string; environment: string };
  scope: { installationId: string; teamId: string; appId: string; environment: string };
  api: string;
  identity: ReturnType<typeof createIdentityFixture>;
  auth: (subject?: string, azp?: string) => { Authorization: string };
  client: () => ReturnType<typeof createProductClient>;
  localOrigin: () => string;
  store: () => Pick<Store, 'serviceRequests' | 'latestAppDeployment'>;
  mail: (address: string) => Promise<{ text: string }[]>;
  grants: ReturnType<typeof fixtureAppAccessGrants>;
  recoveryDispatches: string[];
};

export function fixtureSuccessorDelivery(observeDeployment: (id: string) => void) {
  const calls: ServiceBindingSuccessorCommand[] = [];
  let verdict: ServiceBindingSuccessorResult['state'] = 'pending';
  let drop = true;
  let dropRestore = true;
  const expiry = new Date(Date.now() + 10 * 60_000).toISOString();
  return {
    calls,
    set(next: ServiceBindingSuccessorResult['state']) { verdict = next; },
    command(command: ServiceBindingSuccessorCommand): ServiceBindingSuccessorResult | undefined {
      calls.push(command);
      if (drop) { drop = false; return; }
      if (command.mode === 'restore' && dropRestore) { dropRestore = false; return; }
      const state = command.mode === 'restore' ? 'restored' : command.mode === 'retire' && verdict === 'verified' ? 'retired' : verdict;
      const proof = { state, expiresAt: expiry, observedAt: new Date().toISOString() };
      if (state !== 'restored' && state !== 'retired') return proof;
      const deploymentId = 'fixture-web-' + state;
      observeDeployment(deploymentId);
      return { ...proof, deploymentId };
    },
  };
}

export async function verifySuccessorReview(t: TestContext, buyer: Buyer, deployment: { id: string; pin: DTO['Plan']['expected'] },
  delivery: ReturnType<typeof fixtureSuccessorDelivery>,
  until: <T>(read: () => Promise<T | undefined>, description: string) => Promise<T>, restart?: () => Promise<void>) {
  const activeId = randomUUID();
  const successorId = randomUUID();
  const serviceId = 'approved-identity-successor';
  const previousApproval = randomUUID();
  const successorApproval = randomUUID();
  const origin = 'https://provider-api.fixture.test';
  const at = new Date().toISOString();
  const lookup = { installationId: buyer.scope.installationId, id: activeId };
  const reserve = (id: string, selectedService: string, messageId: string, active: boolean) => buyer.store().serviceRequests.reserve({
    id, requestId: id, key: id, direction: 'outgoing', scope: buyer.scope, consumer: buyer.scope, serviceId: selectedService,
    contractVersion: '1.0', peerId: 'provider-fixture', appName: 'Starter Web', teamName: 'Consumer team', startedAt: at,
    bindingCallback: fixtureCallback, decision: { choice: 'approve', messageId, providerApiOrigin: origin, at },
    ...(active ? { placement: 'placed' as const, consumerWork: { bind: { state: 'succeeded' as const, planId: randomUUID(),
      actorId: buyer.owner, approvalId: previousApproval, startedAt: at } } } : {}),
  });
  assert.ok(await reserve(activeId, 'current-identity-service', previousApproval, true));
  assert.ok(await reserve(successorId, serviceId, successorApproval, false));
  const appAccess = (subject = 'owner', environment = buyer.path.environment) =>
    buyer.client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/app-access', {
      headers: buyer.auth(subject), params: { path: { ...buyer.path, environment } },
    });
  const access = await appAccess();
  assert.equal(access.response.status, 200, JSON.stringify(access.error));
  assert.equal(access.data?.enrollment, 'verified');
  assert.equal(access.data?.mode, 'invite_only');
  assert.equal(access.data?.callback, fixtureCallback);
  assert.equal(access.data?.identityBindingId, activeId);
  assert.deepEqual(access.data?.roles, ['member']);
  assert.equal((await appAccess('member')).response.status, 403);
  assert.equal((await appAccess('outside')).response.status, 404);
  const separate = await appAccess('owner', 'staging');
  assert.equal(separate.response.status, 200, JSON.stringify(separate.error));
  assert.equal(separate.data?.enrollment, 'unconfigured');
  assert.deepEqual(separate.data?.roles, []);
  assert.equal(separate.data?.identityBindingId, undefined);
  assert.equal((await appAccess('owner', 'missing')).response.status, 404);
  const address = 'invite@fixture.test';
  const invitePath = '/teams/{teamId}/apps/{appId}/environments/{environment}/app-access/grants' as const;
  const invitationKey = randomUUID();
  const invite = (subject = 'owner', client = 'platfolio-web', selected = buyer.path, email = address) => buyer.client().POST(invitePath, {
    headers: buyer.auth(subject, client), params: { path: selected, header: { 'Idempotency-Key': invitationKey } },
    body: { address: email, role: 'member' },
  });
  assert.equal((await invite('member')).response.status, 403);
  assert.equal((await invite('outside')).response.status, 404);
  assert.equal((await invite('owner', 'automation-client')).response.status, 403);
  assert.equal((await invite('owner', 'platfolio-web', { ...buyer.path, environment: 'staging' })).response.status, 409);
  const created = await invite();
  assert.equal(created.response.status, 201, JSON.stringify(created.error));
  assert.equal(created.data?.delivery, 'sent');
  assert.equal(created.data?.status, 'pending');
  assert.deepEqual((await invite()).data, created.data);
  assert.equal((await invite('owner', 'platfolio-web', buyer.path, 'other@fixture.test')).response.status, 409);
  const messages = await buyer.mail(address);
  assert.equal(messages.length, 1);
  assert.ok(messages[0]?.text.includes(new URL('/invite/' + created.data!.id, fixtureCallback).href));
  const list = (subject = 'owner', environment = buyer.path.environment) => buyer.client().GET(invitePath, {
    headers: buyer.auth(subject), params: { path: { ...buyer.path, environment } },
  });
  assert.deepEqual((await list()).data, { items: [created.data] });
  assert.deepEqual((await list('owner', 'staging')).data, { items: [] });
  assert.equal((await list('member')).response.status, 403);
  await verifyAppAccessRecovery(buyer, created.data!.id, address);
  await verifyAppAccessRevocation(buyer, created.data!.id, address, restart);
  await verifyReviewedEnrollment(buyer);
  const header = (key = randomUUID()) => ({ 'Idempotency-Key': key });
  const request = randomUUID();
  const input = { action: 'replace', bindingId: activeId, replacementServiceId: serviceId } as const;
  const preview = (option: DTO['BindingPlan'] = input, actor = 'owner', environment = buyer.path.environment, key = request) =>
    buyer.client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/binding-plans', {
      headers: buyer.auth(actor), params: { path: { ...buyer.path, environment }, header: header(key) }, body: option,
    });
  const approve = (plan: DTO['Plan'], client?: string) => buyer.client().POST('/plans/{planId}/approvals', {
    headers: buyer.auth('owner', client), params: { path: { planId: plan.id }, header: header() }, body: { digest: plan.digest },
  });
  const apply = (plan: DTO['Plan'], approvalId: string) => buyer.client().POST('/plans/{planId}/applications', {
    headers: buyer.auth(), params: { path: { planId: plan.id }, header: header() }, body: { digest: plan.digest, approvalId },
  });
  const read = (id: string, subject = 'owner') => buyer.client().GET('/operations/{operationId}',
    { headers: buyer.auth(subject), params: { path: { operationId: id } } });
  const cancel = (id: string, subject = 'owner', key = randomUUID()) => buyer.client().POST('/operations/{operationId}/cancellation',
    { headers: buyer.auth(subject), params: { path: { operationId: id }, header: header(key) } });
  const selected = await preview();
  assert.equal(selected.response.status, 201, JSON.stringify(selected.error));
  const plan = selected.data!;
  assert.equal(plan.action, 'verify_service_successor');
  assert.deepEqual(plan.blockers, []);
  assert.deepEqual(plan.expected, deployment.pin);
  assert.deepEqual(plan.proposed, deployment.pin);
  assert.equal((await preview(input, 'member')).response.status, 403);
  assert.equal((await preview(input, 'owner', 'staging', randomUUID())).response.status, 404);
  assert.equal((await preview({ ...input, replacementServiceId: 'other' })).response.status, 409);
  assert.equal((await apply(plan, randomUUID())).response.status, 412);
  assert.equal((await approve(plan, 'automation-client')).response.status, 403);
  const mcp = new Client({ name: 'successor-review-acceptance', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  t.after(() => mcp.close());
  const token = signToken(buyer.identity, { subject: 'owner', audience: buyer.api + '/mcp', scope: 'platfolio.user bindings:plan' });
  await mcp.connect(new StreamableHTTPClientTransport(new URL('/mcp', buyer.localOrigin()),
    { requestInit: { headers: { Authorization: 'Bearer ' + token } } }));
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_binding', arguments: { ...buyer.path, requestKey: request,
    input } })).structuredContent, { ok: true, result: plan });
  await mcp.close();
  assert.equal(delivery.calls.length, 0);
  const approved = await approve(plan);
  assert.equal(approved.response.status, 200, JSON.stringify(approved.error));
  assert.equal((await apply(plan, approved.data!.id)).data?.state, 'queued');
  const awaitOperation = (id: string, expected: string) => until(async () => {
    const result = (await read(id)).data;
    return result && (result.state === expected || result.evidence.some(({ reference }) => reference === expected)) ? result : undefined;
  }, 'Identity operation did not reach ' + expected);
  const check = (expected: string) => awaitOperation(plan.id, expected);
  await check('uncertain');
  if (restart) { await restart(); await check('uncertain'); }
  assert.equal((await read(plan.id, 'member')).response.status, 404);
  const retry = await buyer.client().POST('/operations/{operationId}/retries', {
    headers: buyer.auth(), params: { path: { operationId: plan.id }, header: header() },
  });
  assert.equal(retry.data?.state, 'queued');
  const pending = await check('pending');
  assert.equal(pending.evidence.find(({ link }) => link?.rel === 'test_successor')?.link?.href,
    new URL('/auth/verify-successor', fixtureCallback).href);
  assert.equal((await preview({ action: 'revoke', bindingId: activeId }, 'owner', buyer.path.environment, randomUUID())).response.status, 409);
  delivery.set('role_mismatch');
  assert.match((await check('role_mismatch')).blockers[0]!.message, /expected app role/);
  delivery.set('verified');
  assert.deepEqual((await check('succeeded')).observed, deployment.pin);
  const [first, repeated, ...observations] = delivery.calls;
  assert.ok(first && repeated && observations.length >= 2);
  assert.deepEqual(first, repeated);
  assert.deepEqual(first.previous, { requestId: activeId, approvalId: previousApproval, providerApiOrigin: origin });
  assert.equal(first.requestId, successorId);
  assert.equal(first.approvalId, successorApproval);
  assert.ok(observations.every(({ mode, operationKey, deploymentId }) => mode === 'observe' && operationKey === first.operationKey && deploymentId === deployment.id));
  assert.equal((await buyer.store().serviceRequests.get(lookup))?.placement, 'placed');
  assert.equal((await buyer.store().serviceRequests.get({ ...lookup, id: successorId }))?.placement, undefined);
  const switchPreview = await preview(input, 'owner', buyer.path.environment, randomUUID());
  assert.equal(switchPreview.response.status, 201, JSON.stringify(switchPreview.error));
  const switching = switchPreview.data!;
  assert.equal(switching.action, 'switch_service_successor');
  assert.notEqual(switching.id, plan.id);
  assert.deepEqual((await preview()).data, plan);
  assert.equal((await apply(switching, randomUUID())).response.status, 412);
  const switchApproval = await approve(switching);
  assert.equal(switchApproval.response.status, 200, JSON.stringify(switchApproval.error));
  delivery.set('pending');
  const switchCheck = (expected: string) => awaitOperation(switching.id, expected);
  assert.equal((await apply(switching, switchApproval.data!.id)).data?.state, 'queued');
  await switchCheck('pending');
  if (restart) { await restart(); await switchCheck('pending'); }
  delivery.set('role_mismatch');
  assert.equal((await switchCheck('role_mismatch')).cancellable, true);
  assert.ok(!delivery.calls.some(({ mode }) => mode === 'retire'));
  assert.equal((await cancel(switching.id, 'member')).response.status, 404);
  const cancellation = new Client({ name: 'successor-cancellation-acceptance', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  t.after(() => cancellation.close());
  const cancelToken = signToken(buyer.identity, { subject: 'owner', audience: buyer.api + '/mcp', scope: 'platfolio.user plan:cancel' });
  await cancellation.connect(new StreamableHTTPClientTransport(new URL('/mcp', buyer.localOrigin()),
    { requestInit: { headers: { Authorization: 'Bearer ' + cancelToken } } }));
  const key = randomUUID();
  const queued = (await cancellation.callTool({ name: 'platfolio_cancel_operation',
    arguments: { operationId: switching.id, requestKey: key } })).structuredContent;
  assert.ok(queued && typeof queued === 'object' && 'ok' in queued && queued.ok === true, JSON.stringify(queued));
  await cancellation.close();
  const interrupted = await switchCheck('uncertain');
  assert.equal(interrupted.retryable, true);
  assert.match(interrupted.blockers[0]!.message, /retry restoration/);
  assert.equal((await buyer.store().serviceRequests.get(lookup))?.placement, 'placed');
  if (restart) { await restart(); await switchCheck('uncertain'); }
  const resumed = await buyer.client().POST('/operations/{operationId}/retries', {
    headers: buyer.auth(), params: { path: { operationId: switching.id }, header: header() },
  });
  assert.equal(resumed.data?.state, 'queued');
  const restored = await switchCheck('cancelled');
  assert.equal(restored.cancellable, false);
  assert.deepEqual(restored.observed, deployment.pin);
  assert.equal((await buyer.store().latestAppDeployment(buyer.scope))?.observed?.[0]?.deploymentId, 'fixture-web-restored');
  const checkHealth = async () => {
    const result = await buyer.client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/checks', {
      headers: buyer.auth(), params: { path: buyer.path, header: header() }, body: { kind: 'health' },
    });
    assert.equal(result.response.status, 202, JSON.stringify(result.error));
    assert.equal(result.data?.state, 'succeeded');
    assert.deepEqual(result.data?.before, deployment.pin);
  };
  await checkHealth();
  assert.ok(restored.evidence.some(({ reference }) => reference === 'Previous sign-in restored on the reviewed release'));
  assert.deepEqual((await cancel(switching.id, 'owner', key)).data, restored);
  assert.equal((await buyer.store().serviceRequests.get(lookup))?.placement, 'placed');
  assert.equal((await buyer.store().serviceRequests.get({ ...lookup, id: successorId }))?.placement, undefined);
  const restoreCalls = delivery.calls.filter(({ mode }) => mode === 'restore');
  assert.equal(restoreCalls.length, 2);
  assert.deepEqual(restoreCalls[0], restoreCalls[1]);

  const fresh = (await preview(input, 'owner', buyer.path.environment, randomUUID())).data!;
  assert.equal(fresh.action, 'verify_service_successor');
  assert.notEqual(fresh.id, plan.id);
  delivery.set('verified');
  const freshApproval = await approve(fresh);
  assert.equal((await apply(fresh, freshApproval.data!.id)).data?.state, 'queued');
  await awaitOperation(fresh.id, 'succeeded');
  const nextSwitch = (await preview(input, 'owner', buyer.path.environment, randomUUID())).data!;
  assert.equal(nextSwitch.action, 'switch_service_successor');
  assert.notEqual(nextSwitch.id, switching.id);
  const nextApproval = await approve(nextSwitch);
  const requests = buyer.store().serviceRequests;
  const completeCutover = requests.completeCutover.bind(requests);
  requests.completeCutover = async (intent) => {
    assert.equal(intent.planId, nextSwitch.id);
    requests.completeCutover = completeCutover;
    return false;
  };
  assert.equal((await apply(nextSwitch, nextApproval.data!.id)).data?.state, 'queued');
  await awaitOperation(nextSwitch.id, 'uncertain');
  assert.equal((await buyer.store().latestAppDeployment(buyer.scope))?.observed?.[0]?.deploymentId, 'fixture-web-retired');
  if (restart) await restart();
  const resumedSwitch = await buyer.client().POST('/operations/{operationId}/retries', {
    headers: buyer.auth(), params: { path: { operationId: nextSwitch.id }, header: header() },
  });
  assert.equal(resumedSwitch.data?.state, 'queued');
  const done = await awaitOperation(nextSwitch.id, 'succeeded');
  assert.deepEqual(done.observed, deployment.pin);
  assert.ok(done.evidence.some(({ reference }) => reference === 'Previous client revoked and its Vault copy removed'));
  assert.ok(delivery.calls.some((entry) => entry.mode === 'retire' && entry.preparationPlanId === fresh.id));
  assert.equal((await buyer.store().serviceRequests.get(lookup))?.placement, 'revoked');
  assert.equal((await buyer.store().serviceRequests.get({ ...lookup, id: successorId }))?.placement, 'placed');
  assert.deepEqual((await apply(nextSwitch, nextApproval.data!.id)).data, done);
  assert.equal((await cancel(nextSwitch.id)).response.status, 409);
  assert.deepEqual((await read(switching.id)).data, restored);
  assert.deepEqual((await cancel(switching.id)).data, restored);
  const preparationHistory = (await read(fresh.id)).data;
  assert.equal(preparationHistory?.state, 'succeeded');
  assert.ok(!preparationHistory.evidence.some(({ link }) => link?.rel === 'review_cutover'));
  assert.ok(preparationHistory.evidence.some(({ link }) => link?.rel === 'successor_cutover' && link.href.endsWith('/' + nextSwitch.id)));
  const current = await buyer.store().latestAppDeployment(buyer.scope);
  assert.equal(current?.id, deployment.id);
  assert.equal(current?.observed?.[0]?.deploymentId, 'fixture-web-retired');
  await checkHealth();
}
