import assert from 'node:assert/strict';
import test from 'node:test';
import { runnerDnsVault } from '../src/runner-dns-vault.ts';

test('the issuer keeps Vault and provider credentials on separate origins and brokers only the exact proof', async () => {
  const digest = 'sha256:' + 'b'.repeat(64);
  const grant = { id: 'connection', releaseId: 'dns-release', packageName: '@platfolio-fixtures/dns', bundleDigest: digest,
    zone: { id: 'zone', name: 'example.test' }, providerBase: 'https://provider.example.test/v1',
    recordsPath: '/zones/zone/records', providerToken: 'fixture-provider-token' };
  const calls: Array<{ url: string; method?: string }> = [];
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    calls.push({ url: url.href, ...(init?.method ? { method: init.method } : {}) });
    if (url.host === 'vault.example.test') {
      assert.equal(headers.get('X-Vault-Token'), 'fixture-vault-token');
      assert.equal(headers.get('authorization'), null);
      assert.equal(url.pathname, '/v1/customer-launch/data/server-runner-dns/hub/hub-fixture/team-fixture');
      return Response.json({ data: { metadata: { version: 5 }, data: { grants: [grant] } } });
    }
    assert.equal(url.host, 'provider.example.test');
    assert.equal(headers.get('X-Vault-Token'), null);
    assert.equal(headers.get('authorization'), 'Bearer fixture-provider-token');
    return Response.json({ success: true });
  };
  const manager = runnerDnsVault(JSON.stringify({ origin: 'https://vault.example.test', token: 'fixture-vault-token' }), request);
  const scope = { installationId: 'hub-fixture', installationRole: 'hub' as const, teamId: 'team-fixture' };
  const policy = { mode: 'dns_01' as const, connectionId: grant.id, dnsReleaseId: grant.releaseId, bundleDigest: digest, connectionRevision: 5,
    zoneId: grant.zone.id, zoneName: grant.zone.name };
  const options = await manager.choices(scope);
  assert.ok(!JSON.stringify(options).includes('fixture-provider-token'));
  const owner = '_acme-challenge.server.example.test';
  const value = 'a'.repeat(43);
  assert.equal(await manager.authorize(scope, { ...policy, connectionRevision: 4 }, owner, { value }), undefined);
  const scoped = await manager.authorize(scope, policy, owner, { value });
  assert.ok(scoped);
  const record = { name: owner, content: value, type: 'TXT' };
  await assert.rejects(scoped.broker.request('/zones/zone/records', { method: 'POST', body: { ...record, name: '_acme-challenge.other.example.test' } }));
  await assert.rejects(scoped.broker.request('/zones/zone/records/unknown', { method: 'DELETE' }));
  await scoped.broker.request('/zones/zone/records', { method: 'POST', body: record });
  const remove = await manager.authorize(scope, policy, owner, { record: { id: 'old-proof', owner, value } });
  assert.ok(remove);
  await assert.rejects(remove.broker.request('/zones/zone/records/other', { method: 'DELETE' }));
  await remove.broker.request('/zones/zone/records/old-proof', { method: 'DELETE' });
  assert.deepEqual(calls.filter(call => call.method).map(call => [call.method, call.url]), [
    ['POST', 'https://provider.example.test/v1/zones/zone/records'],
    ['DELETE', 'https://provider.example.test/v1/zones/zone/records/old-proof'],
  ]);
});
