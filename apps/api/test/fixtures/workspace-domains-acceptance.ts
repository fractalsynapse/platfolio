import type { InstallationDomain, InstallationDomainCommand, InstallationPublicService } from '../../../../packages/contracts/src/installation-provider.ts';
import assert from 'node:assert/strict';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';

type Authorization = { Authorization: string };

export async function verifyWorkspaceDomains(input: {
  rest: ReturnType<typeof createProductClient>; mcp: Client; teamId: string; spokeId: string; releaseId: string;
  headers: Authorization; interactive: Authorization; outsiderHeaders: Authorization;
  fixture: { writes: number; dnsVerified: boolean; signInObserved: boolean };
  waitFor: (id: string, state: 'succeeded') => Promise<components['schemas']['Operation']>;
}) {
  const { rest, mcp, teamId, spokeId, releaseId, headers, interactive, outsiderHeaders, fixture, waitFor } = input;
  const domainPath = { teamId, spokeId };
  const readDomains = (authorization = headers) => rest.GET('/teams/{teamId}/spokes/{spokeId}/domains', { headers: authorization, params: { path: domainPath } });
  assert.equal((await readDomains(outsiderHeaders)).response.status, 404);
  const readSpoke = () => rest.GET('/teams/{teamId}/spokes/{spokeId}', { headers, params: { path: domainPath } });
  assert.deepEqual((await readDomains()).data?.items, []);
  assert.equal((await readDomains()).data?.activeAddresses?.find(({ service }) => service === 'api')?.source, 'provider');
  const plannedDomain = (action: 'attach' | 'detach', currentDomainId?: string) => rest.POST('/teams/{teamId}/spokes/{spokeId}/domain-plans', {
    headers: interactive, params: { path: domainPath, header: { 'Idempotency-Key': `fixture-domain-${action}-${currentDomainId ?? 'new'}` } },
    body: { action, hostname: 'WORKSPACE.Example.com', service: 'site', ...(currentDomainId ? { currentDomainId } : {}) },
  });
  const applyDomain = async (id: string, digest: string) => {
    const params = { path: { planId: id }, header: { 'Idempotency-Key': 'fixture-domain-apply' } };
    const approval = await rest.POST('/plans/{planId}/approvals', { headers: interactive, params, body: { digest } });
    assert.ok(approval.data, JSON.stringify(approval.error));
    const apply = () => rest.POST('/plans/{planId}/applications', { headers: interactive, params, body: { digest, approvalId: approval.data!.id } });
    const applications = await Promise.all([apply(), apply()]);
    assert.deepEqual(applications.map(({ data }) => data?.id), [id, id], JSON.stringify(applications.map(({ error }) => error)));
    return waitFor(id, 'succeeded');
  };
  const domain = await plannedDomain('attach');
  assert.ok(domain.data, JSON.stringify(domain.error));
  assert.equal(domain.data.action, 'attach_workspace_domain');
  assert.equal(fixture.writes, 0);
  await applyDomain(domain.data.id, domain.data.digest);
  assert.equal(fixture.writes, 1);
  const recorded = (await readDomains()).data;
  assert.deepEqual(recorded?.items[0]?.records, [{ name: 'workspace', type: 'CNAME', value: 'gateway-fixture.up.railway.app',
    zone: 'example.com', fullName: 'workspace.example.com', status: 'action_needed' }]);
  assert.equal(recorded?.items[0]?.identityVerified, false);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_list_spoke_domains', arguments: domainPath })).structuredContent,
    { ok: true, result: recorded });
  assert.equal((await plannedDomain('attach', 'fixture-domain')).response.status, 409);
  fixture.dnsVerified = true;
  const probe = (key = 'fixture-domain-probe') => rest.POST('/teams/{teamId}/spokes/{spokeId}/domain-probes', { headers: interactive,
    params: { path: domainPath, header: { 'Idempotency-Key': key } }, body: { domainId: 'fixture-domain' } });
  const check = await probe();
  assert.ok(check.data, JSON.stringify(check.error));
  assert.equal((await probe()).data?.id, check.data.id);
  assert.equal((await waitFor(check.data.id, 'succeeded')).planId, undefined);
  assert.equal(fixture.writes, 1);
  const activation = await plannedDomain('attach', 'fixture-domain');
  assert.equal(activation.data?.action, 'activate_workspace_domain');
  const preview = await mcp.callTool({ name: 'platfolio_plan_spoke_domain', arguments: { ...domainPath,
    requestKey: 'fixture-domain-attach-fixture-domain',
    input: { action: 'attach', hostname: 'workspace.example.com', service: 'site', currentDomainId: 'fixture-domain' } } });
  assert.deepEqual(preview.structuredContent, { ok: true, result: activation.data });
  assert.equal(fixture.writes, 1);
  await applyDomain(activation.data!.id, activation.data!.digest);
  assert.equal(fixture.writes, 2);
  assert.equal((await readDomains()).data?.items[0]?.identityVerified, false);
  assert.equal((await readSpoke()).data?.site, 'https://private-site.up.railway.app');
  fixture.signInObserved = true;
  const checkSignIn = await probe('fixture-sign-in-probe');
  assert.ok(checkSignIn.data);
  await waitFor(checkSignIn.data.id, 'succeeded');
  const verified = (await readDomains()).data;
  assert.equal(verified?.items[0]?.identityVerified, true);
  assert.deepEqual(verified?.activeAddresses?.find(({ service }) => service === 'site'),
    { service: 'site', url: 'https://workspace.example.com', source: 'custom' });
  const active = await readSpoke();
  assert.equal(active.data?.site, 'https://workspace.example.com');
  assert.equal(active.data?.packageReleaseId, releaseId);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_list_spoke_domains', arguments: domainPath })).structuredContent,
    { ok: true, result: verified });
  assert.equal(fixture.writes, 2);
  for (const service of ['api', 'identity', 'registry'] as const) {
    const hostname = service + '.workspace.example.com';
    const preview = (action: 'attach' | 'activate' | 'detach', currentDomainId?: string) =>
      rest.POST('/teams/{teamId}/spokes/{spokeId}/domain-plans', {
        headers: interactive, params: { path: domainPath, header: { 'Idempotency-Key': `fixture-domain-${service}-${action}` } },
        body: { action, service, hostname, ...(currentDomainId ? { currentDomainId } : {}) },
      });
    const attach = await preview('attach');
    assert.ok(attach.data, JSON.stringify(attach.error));
    await applyDomain(attach.data.id, attach.data.digest);
    const pending = (await readDomains()).data?.items.find((domain) => domain.service === service);
    assert.equal(pending?.hostname, hostname);
    const activate = await preview('activate', pending?.id);
    assert.ok(activate.data, JSON.stringify(activate.error));
    await applyDomain(activate.data.id, activate.data.digest);
    const active = (await readDomains()).data;
    assert.deepEqual(active?.activeAddresses?.find((binding) => binding.service === service),
      { service, source: 'custom', url: 'https://' + hostname });
    assert.deepEqual((await mcp.callTool({ name: 'platfolio_list_spoke_domains', arguments: domainPath })).structuredContent,
      { ok: true, result: active });
    const detach = await preview('detach', pending?.id);
    assert.ok(detach.data, JSON.stringify(detach.error));
    await applyDomain(detach.data.id, detach.data.digest);
    assert.equal((await readDomains()).data?.items.some((domain) => domain.service === service), false);
  }
  assert.equal((await plannedDomain('detach', 'changed-domain')).response.status, 409);
  const removal = await plannedDomain('detach', 'fixture-domain');
  assert.ok(removal.data, JSON.stringify(removal.error));
  await applyDomain(removal.data.id, removal.data.digest);
  assert.equal(fixture.writes, 3);
  assert.deepEqual((await readDomains()).data?.items, []);
  const original = await readSpoke();
  assert.equal(original.data?.site, 'https://private-site.up.railway.app');
  assert.equal(original.data?.packageReleaseId, releaseId);
}

export function workspacePublicDomainFixture() {
  const publicDomains = new Map<string, { id: string; host: string; canonical: boolean }>();
  return {
    async apply(command: InstallationDomainCommand, beforeWrite: () => Promise<void>): Promise<InstallationDomain[]> {
    const service = command.service;
    if (service && service !== 'site') {
      const previous = publicDomains.get(service);
      if (command.action === 'attach') {
        await beforeWrite();
        publicDomains.set(service, { id: 'fixture-' + service, host: command.hostname, canonical: false });
      } else if (command.action === 'activate') {
        assert.equal(previous?.id, command.domainId);
        assert.equal(previous?.host, command.hostname);
        await beforeWrite();
        publicDomains.set(service, { ...previous!, canonical: true });
      } else if (command.action === 'detach') {
        assert.equal(previous?.id, command.domainId);
        assert.equal(command.restoreProviderOrigin, previous?.canonical);
        await beforeWrite();
        publicDomains.delete(service);
      }
      const attached = publicDomains.get(service);
      return attached ? [{ ...attached, service, ingressOrigin: 'https://private-' + service + '.up.railway.app',
        dnsStatus: 'verified', certificateStatus: 'issued', records: [] }] : [];
    }
      throw new Error('Expected a service-specific domain request');
    },
    async probe(host: string, origin: string, domain: string, service: InstallationPublicService) {
      assert.equal(host, service + '.workspace.example.com');
      assert.equal(origin, 'https://private-' + service + '.up.railway.app');
      assert.equal(domain, 'fixture-' + service);
      return { reachable: true };
    },
  };
}
