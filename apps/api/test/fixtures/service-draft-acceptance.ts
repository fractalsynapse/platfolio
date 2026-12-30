import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';
import type { Client } from '@modelcontextprotocol/client';

export async function verifyServiceDrafts(client: ReturnType<typeof createProductClient>,
  scope: { teamId: string; appId: string; environment: string }, consumer: typeof scope,
  auth: (subject: string, clientId?: string) => { Authorization: string }, mcp: Client,
  setRemote: (catalog: components['schemas']['ServiceContractPage'] | undefined) => void, submissions: unknown[]) {
  const route = '/teams/{teamId}/apps/{appId}/environments/{environment}/services' as const;
  const header = { 'Idempotency-Key': randomUUID() };
  const input: components['schemas']['ServiceWrite'] = { name: 'Shared Identity', capability: 'identity', version: '1.0',
    audience: 'allowed_teams', availability: 'connect_running', allowedHubTeamIds: ['eligible'], publicDescription: 'Sign-in for approved teams.' };
  const save = (subject = 'draft-owner', body = input) => client.POST(route, { params: { path: scope, header }, headers: auth(subject), body });
  const list = (subject = 'draft-owner', path = scope) => client.GET(route, { params: { path }, headers: auth(subject) });
  assert.deepEqual((await list()).data, { items: [] });
  assert.equal((await save('outside-team')).response.status, 404);
  assert.equal((await save('deployment-reviewer')).response.status, 403);
  assert.equal((await save('draft-owner', { ...input, allowedHubTeamIds: [] })).response.status, 422);
  const [first, retry] = await Promise.all([save(), save()]);
  assert.equal(first.response.status, 201, JSON.stringify(first.error));
  assert.deepEqual(retry.data, first.data);
  assert.ok(first.data?.id);
  assert.deepEqual(first.data, { id: first.data.id, name: input.name, version: input.version, capability: input.capability,
    audience: input.audience, availability: input.availability, publicationState: 'draft' });
  assert.deepEqual((await list('deployment-reviewer')).data, { items: [first.data] });
  assert.equal((await list('outside-team')).response.status, 404);
  assert.equal((await list('draft-owner', { ...scope, environment: 'absent' })).response.status, 404);
  assert.equal((await save('draft-owner', { ...input, version: '2.0' })).response.status, 409);

  const propose = (serviceId: string, requestKey: string, person = 'draft-owner') => client.POST(
    '/teams/{teamId}/apps/{appId}/environments/{environment}/service-publication-plans', {
      params: { path: scope, header: { 'Idempotency-Key': requestKey } }, headers: auth(person),
      body: { serviceId, contractVersion: '1.0' },
    });
  const external = await propose(first.data.id, randomUUID());
  assert.equal(external.response.status, 201, JSON.stringify(external.error));
  assert.deepEqual(external.data?.blockers.map(({ code }) => code), ['integration_unverified']);
  const local = await client.POST(route, { params: { path: scope, header: { 'Idempotency-Key': randomUUID() } },
    headers: auth('draft-owner'), body: { name: 'Workspace Identity', capability: 'identity', version: '1.0', audience: 'workspace',
      availability: 'connect_running', publicDescription: 'Sign-in for workspace apps.' } });
  assert.ok(local.data);
  const discover = (subject = 'draft-owner', teamId = scope.teamId) => client.GET('/shared-services', {
    params: { query: { capability: 'identity', teamId } }, headers: auth(subject),
  });
  const serviceId = local.data.id;
  const get = (subject = 'draft-owner', id = serviceId) => client.GET('/shared-services/{serviceId}', {
    params: { path: { serviceId: id } }, headers: auth(subject),
  });
  assert.deepEqual((await discover()).data, { items: [] });
  assert.equal((await get()).response.status, 404);
  async function publishLocal(serviceId: string) {
    const requestKey = randomUUID();
    assert.equal((await propose(serviceId, requestKey, 'deployment-reviewer')).response.status, 403);
    const reviewed = await propose(serviceId, requestKey);
    assert.equal(reviewed.response.status, 201, JSON.stringify(reviewed.error));
    const plan = reviewed.data!;
    assert.equal(plan.action, 'publish_service');
    assert.deepEqual(plan.blockers, []);
    assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_service_publication', arguments: {
      ...scope, requestKey, input: { serviceId, contractVersion: '1.0' },
    } })).structuredContent, { ok: true, result: plan });
    const apply = (approvalId: string, clientId = 'platfolio-web') => client.POST('/plans/{planId}/applications', {
      params: { path: { planId: plan.id }, header: { 'Idempotency-Key': randomUUID() } }, headers: auth('draft-owner', clientId),
      body: { digest: plan.digest, approvalId },
    });
    assert.equal((await apply(randomUUID())).response.status, 412);
    const approved = await client.POST('/plans/{planId}/approvals', {
      params: { path: { planId: plan.id }, header: { 'Idempotency-Key': randomUUID() } },
      headers: auth('draft-owner'), body: { digest: plan.digest },
    });
    assert.equal(approved.response.status, 200, JSON.stringify(approved.error));
    assert.equal((await get('draft-owner', serviceId)).response.status, 404);
    if (serviceId === local.data?.id) assert.deepEqual((await discover()).data, { items: [] });
    assert.equal((await apply(approved.data!.id, 'automation-client')).response.status, 403);
    const published = await apply(approved.data!.id);
    assert.equal(published.response.status, 202, JSON.stringify(published.error));
    assert.equal(published.data?.id, plan.id);
    assert.deepEqual((await apply(approved.data!.id)).data, published.data);
    return { plan, published };
  }
  const { plan, published } = await publishLocal(serviceId);
  assert.equal((await discover('outside-team')).response.status, 404);
  assert.equal((await discover('deployment-reviewer', 'other-team')).response.status, 404);
  assert.equal((await get('outside-team')).response.status, 404);
  assert.equal((await get('draft-owner', first.data.id)).response.status, 404);
  const contract = await get('deployment-reviewer');
  assert.equal(contract.data?.publicationState, 'published');
  const listed = await discover('deployment-reviewer');
  assert.deepEqual(listed.data, { items: [contract.data] });
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_discover_shared_services', arguments: { teamId: scope.teamId, capability: 'identity' } })).structuredContent,
    { ok: true, result: listed.data });
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_shared_service', arguments: { serviceId } })).structuredContent,
    { ok: true, result: contract.data });
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: { operationId: plan.id } })).structuredContent,
    { ok: true, result: published.data });

  async function requestApproval(serviceId: string) {
    const requestHeader = { 'Idempotency-Key': randomUUID() };
    const requestLocal = () => client.POST('/teams/{teamId}/apps/{appId}/environments/{environment}/binding-requests', {
      params: { path: consumer, header: requestHeader }, headers: auth('draft-owner'),
      body: { serviceId, contractVersion: '1.0' },
    });
    const requested = await requestLocal();
    assert.equal(requested.response.status, 201, JSON.stringify(requested.error));
    assert.equal(requested.data?.state, 'requested');
    assert.deepEqual((await requestLocal()).data, requested.data);
    const localRequests = await client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}/services/{serviceId}/requests', {
      params: { path: { ...scope, serviceId } }, headers: auth('draft-owner'),
    });
    assert.equal(localRequests.response.status, 200, JSON.stringify(localRequests.error));
    assert.equal(localRequests.data?.items.length, 1);
    const requestId = localRequests.data!.items[0]!.id;
    const decide = (decision: 'approve' | 'deny') => client.POST(
      '/teams/{teamId}/apps/{appId}/environments/{environment}/services/{serviceId}/requests/{requestId}/decision', {
        params: { path: { ...scope, serviceId, requestId }, header: { 'Idempotency-Key': randomUUID() } },
        headers: auth('draft-owner'), body: { decision },
      });
    return { requested, decide };
  }
  // The generic web and queue deployment has no Keycloak provider. Publishing
  // an identity offer must not allow the provider to approve that binding.
  const setup = await client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}/identity-provider', {
    params: { path: scope }, headers: auth('draft-owner'),
  });
  assert.equal(setup.data?.state, 'needs_deployment', JSON.stringify(setup.error));
  const localBindings = () => client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}/bindings', {
    params: { path: consumer }, headers: auth('draft-owner'),
  });
  const identity = await requestApproval(serviceId);
  assert.equal((await identity.decide('approve')).response.status, 409);
  assert.deepEqual((await localBindings()).data?.items.find(({ id }) => id === identity.requested.data?.id), identity.requested.data);
  const denied = await identity.decide('deny');
  assert.equal(denied.response.status, 200, JSON.stringify(denied.error));
  assert.equal(denied.data?.state, 'denied');
  assert.deepEqual((await identity.decide('deny')).data, denied.data);

  // Verify the same approval and readback with an eligible workspace service.
  const storage = await client.POST(route, { params: { path: scope, header: { 'Idempotency-Key': randomUUID() } },
    headers: auth('draft-owner'), body: { name: 'Workspace Storage', capability: 'storage', version: '1.0', audience: 'workspace',
      availability: 'connect_running', publicDescription: 'Storage for workspace apps.' } });
  assert.ok(storage.data, JSON.stringify(storage.error));
  await publishLocal(storage.data.id);
  const storageApproval = await requestApproval(storage.data.id);
  const approved = await storageApproval.decide('approve');
  assert.equal(approved.response.status, 200, JSON.stringify(approved.error));
  assert.equal(approved.data?.state, 'approved');
  const bindings = await localBindings();
  assert.equal(bindings.data?.items.find(({ id }) => id === identity.requested.data?.id)?.state, 'failed');
  assert.equal(bindings.data?.items.find(({ id }) => id === storageApproval.requested.data?.id)?.state, 'approved');
  assert.deepEqual(submissions, []);

  const advertised: components['schemas']['ServiceContract'] = { id: 'advertised-identity', name: 'Advertised Identity',
    version: '1.0', capability: 'identity', audience: 'allowed_teams', availability: 'connect_running', publicationState: 'published' };
  setRemote({ items: [advertised] });
  const { teamId } = scope;
  const remoteList = (cursor?: string) => client.GET('/shared-services', { headers: auth('draft-owner'),
    params: { query: { teamId, capability: 'identity', limit: 1, ...(cursor ? { cursor } : {}) } } });
  const localPage = (await remoteList()).data;
  assert.equal(localPage?.items[0]?.name, 'Workspace Identity');
  assert.ok(localPage?.nextCursor);
  assert.deepEqual((await remoteList(localPage.nextCursor)).data, { items: [advertised] });
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_discover_shared_services', arguments: {
    teamId, capability: 'identity', limit: 1, cursor: localPage.nextCursor,
  } })).structuredContent, { ok: true, result: { items: [advertised] } });
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_shared_service', arguments: { serviceId: advertised.id } })).structuredContent,
    { ok: true, result: advertised });
  assert.equal((await get('outside-team', advertised.id)).response.status, 404);
  const hubReview = (await propose(first.data.id, randomUUID())).data;
  assert.ok(hubReview);
  assert.deepEqual(hubReview.blockers, []);
  const hubApprove = await client.POST('/plans/{planId}/approvals', {
    params: { path: { planId: hubReview.id }, header: { 'Idempotency-Key': randomUUID() } }, headers: auth('draft-owner'), body: { digest: hubReview.digest },
  });
  assert.ok(hubApprove.data);
  assert.deepEqual(submissions, []);
  const applyHub = await client.POST('/plans/{planId}/applications', {
    params: { path: { planId: hubReview.id }, header: { 'Idempotency-Key': randomUUID() } }, headers: auth('draft-owner'),
    body: { digest: hubReview.digest, approvalId: hubApprove.data.id },
  });
  assert.equal(applyHub.data?.state, 'uncertain', JSON.stringify(applyHub.error));
  assert.equal((await list()).data?.items.find(({ id }) => id === first.data.id)?.publicationState, 'draft');
  assert.deepEqual((await propose(first.data.id, randomUUID())).data, hubReview);
  const retryHub = (subject: string, clientId?: string) => client.POST('/operations/{operationId}/retries', {
    params: { path: { operationId: hubReview.id }, header: { 'Idempotency-Key': randomUUID() } }, headers: auth(subject, clientId),
  });
  assert.equal((await retryHub('outside-team')).response.status, 404);
  assert.equal((await retryHub('draft-owner', 'automation-client')).response.status, 403);
  const completed = await retryHub('draft-owner');
  assert.equal(completed.data?.state, 'succeeded', JSON.stringify(completed.error));
  assert.deepEqual((await retryHub('draft-owner')).data, completed.data);
  assert.deepEqual(submissions, Array.from({ length: 2 }, () => ({ hubTeamId: 'fixture-hub-team', requestKey: hubReview.id,
    advertisement: { serviceId: first.data.id, name: input.name, version: input.version, capability: input.capability,
      audience: input.audience, availability: input.availability, description: input.publicDescription, allowedHubTeamIds: input.allowedHubTeamIds },
  })));
  setRemote(undefined);
}
