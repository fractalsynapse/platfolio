import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { runtimeIntegrationManifest } from '../../contracts/src/runtime-integration.ts';
import type { ScopedIntegrationBroker } from '../../contracts/src/integration-rpc.ts';
import { sandboxIntegrationDriver } from '../src/integration-sandbox.ts';

test('sandbox RPC scopes credentials to the runner and brokers only declared permissions', async () => {
  const token = 't'.repeat(43);
  const bundle = Buffer.from('export default () => ({ dns: { status: () => null } });');
  const digest = 'sha256:' + createHash('sha256').update(bundle).digest('hex');
  const name = '@platfolio-fixtures/dns';
  const capabilities = ['dns'] as const;
  const sessionId = '0a88304d-e6c7-4132-9b0b-00a83295187b';
  const brokerId = '6b491c0a-9dca-466f-b11d-1ff83647d554';
  let operation = 'read-zone';
  const requests: string[] = [];
  const driver = sandboxIntegrationDriver({
    origin: 'https://sandbox.example.test', token,
    async request(url, init) {
      const parsed = new URL(String(url));
      assert.equal(parsed.origin, 'https://sandbox.example.test');
      assert.equal(init?.redirect, 'error');
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + token);
      assert.ok(!String(init?.body ?? '').includes(token));
      requests.push(init!.method + ' ' + parsed.pathname);
      if (parsed.pathname.endsWith('/health')) return Response.json({ ready: true, isolation: 'gvisor', protocol: 1 });
      if (parsed.pathname.endsWith('/sessions')) {
        assert.deepEqual(JSON.parse(String(init!.body)), {
          package: name, bundle: bundle.toString('base64'), digest, process: 'installation-worker', capabilities,
        });
        return Response.json({ sessionId, capabilities }, { status: 201 });
      }
      if (parsed.pathname.endsWith('/invoke')) return Response.json({ kind: 'broker', brokerId, operation, input: { zone: 'example.test' } });
      if (parsed.pathname.endsWith('/resume')) {
        const body = JSON.parse(String(init!.body));
        assert.equal(body.brokerId, brokerId);
        assert.equal(body.outcome.kind, operation === 'read-zone' ? 'result' : 'failed');
        return Response.json(body.outcome);
      }
      assert.equal(init!.method, 'DELETE');
      return Response.json(null);
    },
  });
  const manifest = runtimeIntegrationManifest.parse({
    name, version: '1.0.0', platfolioIntegration: { format: 1, sdk: '1.0.0', entry: './index.mjs', capabilities: [
      { name: 'dns', targets: [{ role: 'spoke', process: 'installation-worker' }],
        permissions: [{ operation: 'read-zone', resource: 'dns-zone', access: 'read' }] },
    ] },
  });
  assert.equal(await driver.available(), true);
  const mount = await driver.start({
    artifact: { bundle, tarball: Uint8Array.of(), evidence: { manifest, integrity: 'fixture', tarballDigest: digest, bundleDigest: digest } },
    revision: { scope: { kind: 'workspace' }, package: name, revision: 1, releaseId: 'release', changeId: 'change', installationRole: 'spoke' },
    capabilities: [...capabilities], target: { role: 'spoke', process: 'installation-worker' },
  });
  const dns = mount.bindings.dns as { invoke(method: string, input: null, broker: ScopedIntegrationBroker): Promise<unknown> };
  assert.deepEqual(await dns.invoke('lookup', null, async input => {
    assert.deepEqual(input, { integration: name, capability: 'dns', access: 'read', resource: 'dns-zone', operation: 'read-zone',
      input: { zone: 'example.test' } });
    return { status: 'verified' };
  }), { status: 'verified' });
  operation = 'read-credentials';
  await assert.rejects(dns.invoke('lookup', null, async () => assert.fail('undeclared operation reached the broker')), /did not complete/);
  await mount.dispose();
  assert.equal(requests.length, 7);
});
