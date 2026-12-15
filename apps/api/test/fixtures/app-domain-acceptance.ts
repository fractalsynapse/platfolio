import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { createProductClient } from '@platfolio/ui/sdk';
import type { CustomerHostingCommand } from '@platfolio/contracts';

const hostname = 'starter-web.example.test';
const domain = { id: 'fixture-domain', host: hostname, dnsStatus: 'pending', certificateStatus: 'pending', endpoint: 'pending',
  records: [{ type: 'CNAME', host: 'starter-web', fqdn: hostname, zone: 'example.test', value: 'route-fixture.up.railway.app',
    status: 'propagated', purpose: 'traffic' }, { type: 'TXT', host: '_railway-verify.starter-web',
    fqdn: '_railway-verify.' + hostname, zone: 'example.test', value: 'fixture-ownership',
    status: 'requires-update', purpose: 'ownership' }] };

export function domainWorker() {
  let attached = false;
  let verifiedAddress = false;
  let writes = 0;
  let healthReads = 0;
  let health: 'verified' | 'failed' | 'unconfirmed' = 'verified';
  let activeDeploymentId = 'fixture-live-deployment-after-restart';
  return {
    writes: () => writes,
    confirmDomain: () => { verifiedAddress = true; },
    healthReads: () => healthReads,
    restart: () => { activeDeploymentId = randomUUID(); },
    setHealth: (result: typeof health) => { health = result; },
    reply(input: CustomerHostingCommand, teamId: string) {
      if (input.action !== 'hosting-app-domains') return;
      const { command, target, projectId, service, environment } = input.body;
      assert.equal(target.teamId, teamId);
      assert.equal(target.workspaceId, 'fixture-hosting-target');
      assert.equal(projectId, 'fixture-project');
      assert.equal(environment, 'production');
      assert.equal(service.service, 'web');
      assert.equal(service.port, 8080);
      if (command.action === 'health') {
        assert.equal(command.path, '/healthz');
        healthReads++;
        if (health === 'unconfirmed') return Response.json({ outcome: 'unconfirmed', observedAt: new Date().toISOString(), domains: [] });
        return Response.json({ outcome: 'observed', endpoint: health, observedAt: new Date().toISOString(), domains: [],
          address: { url: 'https://fixture.up.railway.app', https: 'ready' } });
      }
      if (command.action !== 'list') {
        assert.equal(command.hostname, hostname);
        if (service.deploymentId !== activeDeploymentId) return Response.json({
          outcome: 'changed', observedAt: new Date().toISOString(), domains: [],
        });
        attached = command.action === 'attach';
        writes++;
      }
      return Response.json({ outcome: 'observed', observedAt: '2026-12-06T12:00:00.000Z', activeDeploymentId,
        domains: attached ? [verifiedAddress ? { ...domain, dnsStatus: 'verified', certificateStatus: 'issued', endpoint: 'verified' } : domain] : [], address: { url: 'https://fixture.up.railway.app', https: 'ready' } });
    },
  };
}

export async function verifyAppHealth(client: ReturnType<typeof createProductClient>, tool: Client,
  path: { teamId: string; appId: string; environment: string },
  auth: (subject: string) => { Authorization: string }, worker: Pick<ReturnType<typeof domainWorker>, 'healthReads' | 'setHealth'>) {
  const owner = auth('draft-owner');
  const idempotencyKey = randomUUID();
  const request = (headers = owner, key = idempotencyKey) => client.POST('/teams/{teamId}/apps/{appId}/environments/{environment}/checks', {
    headers, params: { path, header: { 'Idempotency-Key': key } }, body: { kind: 'health' },
  });
  assert.equal((await request(auth('outside-team'))).response.status, 404);
  assert.equal((await request(auth('deployment-reviewer'))).response.status, 403);
  const checked = await request();
  assert.equal(checked.response.status, 202, JSON.stringify(checked.error));
  assert.equal(checked.data?.state, 'succeeded');
  assert.equal(checked.data?.evidence[0]?.source, 'application');
  assert.equal(checked.response.headers.get('Location'), checked.data?.link.href);
  assert.deepEqual((await request()).data, checked.data);
  assert.equal(worker.healthReads(), 1);
  const operation = checked.data!;
  const read = (headers = owner) => client.GET('/operations/{operationId}', { headers, params: { path: { operationId: operation.id } } });
  const readEnvironment = async () => {
    const result = await client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}', { headers: owner, params: { path } });
    assert.equal(result.response.status, 200, JSON.stringify(result.error));
    assert.deepEqual(result.data?.applied, operation.before);
    assert.deepEqual((await tool.callTool({ name: 'platfolio_get_environment', arguments: path })).structuredContent,
      { ok: true, result: result.data });
    return result.data!;
  };
  assert.deepEqual((await read()).data, operation);
  assert.equal((await read(auth('deployment-reviewer'))).response.status, 404);
  assert.deepEqual((await tool.callTool({ name: 'platfolio_get_operation', arguments: { operationId: operation.id } })).structuredContent,
    { ok: true, result: operation });
  worker.setHealth('failed');
  const failed = await request(owner, randomUUID());
  assert.equal(failed.data?.state, 'failed');
  assert.match(failed.data?.blockers[0]?.message ?? '', /endpoint failed/i);
  const readBack = await readEnvironment();
  assert.equal(readBack.evidence.find(({ source }) => source === 'application')?.result, 'failed');
  assert.equal(readBack.state, 'degraded');
  worker.setHealth('unconfirmed');
  assert.equal((await request(owner, randomUUID())).data?.state, 'uncertain');
  const unknown = await readEnvironment();
  assert.equal(unknown.state, 'unknown');
  assert.ok(unknown.evidence.some(({ source, result, freshness }) => source === 'provider' && result === 'verified' && freshness === 'current'));
  worker.setHealth('verified');
  assert.equal((await request(owner, randomUUID())).data?.state, 'succeeded');
  assert.equal((await readEnvironment()).state, 'healthy');
}

export async function verifyAppDomains(client: ReturnType<typeof createProductClient>, tool: Client,
  path: { teamId: string; appId: string; environment: string },
  auth: (subject: string, clientId?: string) => { Authorization: string }, { writes, restart, healthReads, confirmDomain }: ReturnType<typeof domainWorker>) {
  const owner = auth('draft-owner');
  const outside = auth('outside-team');
  const read = (headers = owner) =>
    client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}/domains', { params: { path }, headers });
  assert.equal((await read(outside)).response.status, 404);
  assert.deepEqual((await read()).data?.items, []);
  const review = async (input: object) => {
    const result = await tool.callTool({ name: 'platfolio_plan_domain', arguments: { ...path, requestKey: randomUUID(), input } });
    assert.equal(result.isError, false);
    const data = (result.structuredContent as { ok: boolean; result: { id: string; digest: string } });
    assert.equal(data.ok, true, JSON.stringify(data));
    return data.result;
  };
  const apply = async (plan: Awaited<ReturnType<typeof review>>, expected = 'succeeded') => {
    const params = { path: { planId: plan.id }, header: { 'Idempotency-Key': randomUUID() } };
    const approval = await client.POST('/plans/{planId}/approvals', { headers: owner, params, body: { digest: plan.digest } });
    assert.ok(approval.data, JSON.stringify(approval.error));
    const body = { digest: plan.digest, approvalId: approval.data.id };
    const dispatch = (headers: typeof owner) => client.POST('/plans/{planId}/applications', { headers, params, body });
    assert.equal((await dispatch(auth('draft-owner', 'automation-client'))).response.status, 403);
    const first = await dispatch(owner);
    assert.equal(first.data?.state, expected, JSON.stringify(first.error));
    assert.deepEqual((await dispatch(owner)).data, first.data);
    return first.data;
  };
  const input = { action: 'attach', hostname, service: 'web' };
  const stale = await review(input);
  restart();
  const refused = await apply(stale, 'failed');
  assert.match(refused?.blockers[0]?.message ?? '', /reviewed service or domain changed/i);
  const attach = await review(input);
  assert.equal(writes(), 0);
  const operation = await apply(attach);
  assert.equal(writes(), 1);
  const readOperation = await client.GET('/operations/{operationId}', { headers: owner, params: { path: { operationId: operation!.id } } });
  assert.deepEqual(readOperation.data, operation);
  const listing = await read();
  assert.deepEqual(listing.data?.items.map(({ dns, https, endpoint }) => ({ dns, https, endpoint })),
    [{ dns: 'pending', https: 'pending', endpoint: 'pending' }]);
  assert.deepEqual(listing.data?.items[0]?.records, [{
    type: 'CNAME', name: 'starter-web', value: 'route-fixture.up.railway.app',
    zone: 'example.test', fullName: hostname, status: 'verified',
  }, { type: 'TXT', name: '_railway-verify.starter-web', value: 'fixture-ownership',
    zone: 'example.test', fullName: '_railway-verify.' + hostname, status: 'action_needed' }]);
  assert.deepEqual(listing.data?.providerAddresses, [{
    url: 'https://fixture.up.railway.app', service: 'web', https: 'ready', observedAt: '2026-12-06T12:00:00.000Z',
  }]);
  assert.deepEqual((await tool.callTool({ name: 'platfolio_list_required_dns_records', arguments: path })).structuredContent,
    { ok: true, result: listing.data });
  const probe = await client.POST('/teams/{teamId}/apps/{appId}/environments/{environment}/domain-probes', {
    headers: owner, params: { path, header: { 'Idempotency-Key': randomUUID() } }, body: { domainId: domain.id },
  });
  assert.equal(probe.data?.state, 'succeeded', JSON.stringify(probe.error));
  const readEnvironment = () => client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}', { params: { path }, headers: owner });
  const mappings = () => client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}/hosting-mappings', { params: { path }, headers: owner });
  const view = (await readEnvironment()).data!;
  const revision = (await mappings()).data?.revision;
  const priorHealthReads = healthReads();
  const requestKey = randomUUID();
  const destination = { service: 'web', path: '/docs' };
  const save = (value: typeof destination | null, headers = owner, key = requestKey) =>
    client.PUT('/teams/{teamId}/apps/{appId}/environments/{environment}/open-app', {
      headers, params: { path, header: { 'Idempotency-Key': key } }, body: { destination: value },
    });
  assert.equal((await save(destination, outside)).response.status, 404);
  assert.equal((await save(destination, auth('deployment-reviewer'))).response.status, 403);
  assert.equal((await save({ service: 'db', path: '/docs' })).response.status, 422);
  assert.ok([400, 422].includes((await save({ service: 'web', path: '//external.example.test/' })).response.status));
  assert.ok([400, 422].includes((await save({ service: 'web', path: '/a/../docs' })).response.status));
  const changed = await save(destination);
  assert.equal(changed.response.status, 200, JSON.stringify(changed.error));
  assert.equal(changed.data?.openAppUrl, 'https://fixture.up.railway.app/docs');
  assert.equal(changed.data?.webUrl, view.webUrl);
  assert.deepEqual(changed.data?.applied, view.applied);
  assert.equal((await mappings()).data?.revision, revision);
  assert.equal(healthReads(), priorHealthReads);
  assert.equal((await save({ service: 'web', path: '/different' })).response.status, 409);
  confirmDomain();
  const fromCustomDomain = (await readEnvironment()).data;
  assert.equal(fromCustomDomain?.openAppUrl, 'https://' + hostname + '/docs');
  assert.deepEqual((await tool.callTool({ name: 'platfolio_get_environment', arguments: path })).structuredContent,
    { ok: true, result: fromCustomDomain });
  const cleared = await tool.callTool({ name: 'platfolio_set_open_app_destination', arguments: {
    ...path, requestKey: randomUUID(), input: { destination: null },
  } });
  assert.equal(cleared.isError, false, JSON.stringify(cleared.structuredContent));
  assert.equal((await readEnvironment()).data?.openAppDestination, undefined);
  assert.equal((await readEnvironment()).data?.openAppUrl, 'https://' + hostname);
  await apply(await review({ action: 'detach', hostname, service: 'web', currentDomainId: domain.id }));
  assert.equal(writes(), 2);
  assert.deepEqual((await read()).data?.items, []);
}
