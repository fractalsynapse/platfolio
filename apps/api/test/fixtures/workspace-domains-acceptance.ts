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
  assert.deepEqual((await readDomains()).data, { items: [] });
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
  const active = await readSpoke();
  assert.equal(active.data?.site, 'https://workspace.example.com');
  assert.equal(active.data?.packageReleaseId, releaseId);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_list_spoke_domains', arguments: domainPath })).structuredContent,
    { ok: true, result: verified });
  assert.equal(fixture.writes, 2);
  assert.equal((await plannedDomain('detach', 'changed-domain')).response.status, 409);
  const removal = await plannedDomain('detach', 'fixture-domain');
  assert.ok(removal.data, JSON.stringify(removal.error));
  await applyDomain(removal.data.id, removal.data.digest);
  assert.equal(fixture.writes, 3);
  assert.deepEqual((await readDomains()).data, { items: [] });
  const original = await readSpoke();
  assert.equal(original.data?.site, 'https://private-site.up.railway.app');
  assert.equal(original.data?.packageReleaseId, releaseId);
}
