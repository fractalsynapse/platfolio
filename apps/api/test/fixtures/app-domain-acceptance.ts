import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { createProductClient } from '@platfolio/ui/sdk';
import type { CustomerHostingCommand } from '@platfolio/contracts';

const hostname = 'starter-web.example.test';
const domain = { id: 'fixture-domain', host: hostname, dnsStatus: 'verified', certificateStatus: 'pending', endpoint: 'pending',
  records: [{ type: 'CNAME', host: 'starter-web', fqdn: hostname, zone: 'example.test', value: 'route-fixture.up.railway.app',
    status: 'propagated', purpose: 'traffic' }] };

export function domainWorker() {
  let attached = false;
  let writes = 0;
  return {
    writes: () => writes,
    reply(input: CustomerHostingCommand, teamId: string) {
      if (input.action !== 'hosting-app-domains') return;
      const { command, target, projectId, service, environment } = input.body;
      assert.equal(target.teamId, teamId);
      assert.equal(target.workspaceId, 'fixture-hosting-target');
      assert.equal(projectId, 'fixture-project');
      assert.equal(environment, 'production');
      assert.equal(service.service, 'web');
      assert.equal(service.port, 8080);
      if (command.action !== 'list') {
        assert.equal(command.hostname, hostname);
        attached = command.action === 'attach';
        writes++;
      }
      return Response.json({ outcome: 'observed', observedAt: '2026-12-06T12:00:00.000Z',
        domains: attached ? [domain] : [], address: { url: 'https://fixture.up.railway.app', https: 'ready' } });
    },
  };
}

export async function verifyAppDomains(client: ReturnType<typeof createProductClient>, tool: Client,
  path: { teamId: string; appId: string; environment: string },
  auth: (subject: string, clientId?: string) => { Authorization: string }, writes: () => number) {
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
  const apply = async (plan: Awaited<ReturnType<typeof review>>) => {
    const params = { path: { planId: plan.id }, header: { 'Idempotency-Key': randomUUID() } };
    const approval = await client.POST('/plans/{planId}/approvals', { headers: owner, params, body: { digest: plan.digest } });
    assert.ok(approval.data, JSON.stringify(approval.error));
    const body = { digest: plan.digest, approvalId: approval.data.id };
    const dispatch = (headers: typeof owner) => client.POST('/plans/{planId}/applications', { headers, params, body });
    assert.equal((await dispatch(auth('draft-owner', 'automation-client'))).response.status, 403);
    const first = await dispatch(owner);
    assert.equal(first.data?.state, 'succeeded', JSON.stringify(first.error));
    assert.deepEqual((await dispatch(owner)).data, first.data);
    return first.data;
  };
  const attach = await review({ action: 'attach', hostname, service: 'web' });
  assert.equal(writes(), 0);
  const operation = await apply(attach);
  assert.equal(writes(), 1);
  const readOperation = await client.GET('/operations/{operationId}', { headers: owner, params: { path: { operationId: operation!.id } } });
  assert.deepEqual(readOperation.data, operation);
  const listing = await read();
  assert.deepEqual(listing.data?.items.map(({ dns, https, endpoint }) => ({ dns, https, endpoint })),
    [{ dns: 'verified', https: 'pending', endpoint: 'pending' }]);
  assert.deepEqual(listing.data?.items[0]?.records[0], {
    type: 'CNAME', name: 'starter-web', value: 'route-fixture.up.railway.app',
    zone: 'example.test', fullName: hostname, status: 'verified',
  });
  assert.deepEqual(listing.data?.providerAddresses, [{
    url: 'https://fixture.up.railway.app', service: 'web', https: 'ready', observedAt: '2026-12-06T12:00:00.000Z',
  }]);
  assert.deepEqual((await tool.callTool({ name: 'platfolio_list_required_dns_records', arguments: path })).structuredContent,
    { ok: true, result: listing.data });
  const probe = await client.POST('/teams/{teamId}/apps/{appId}/environments/{environment}/domain-probes', {
    headers: owner, params: { path, header: { 'Idempotency-Key': randomUUID() } }, body: { domainId: domain.id },
  });
  assert.equal(probe.data?.state, 'succeeded', JSON.stringify(probe.error));
  await apply(await review({ action: 'detach', hostname, service: 'web', currentDomainId: domain.id }));
  assert.equal(writes(), 2);
  assert.deepEqual((await read()).data?.items, []);
}
