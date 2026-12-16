import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { runtimeIntegrationManifest } from '../packages/contracts/src/runtime-integration.ts';
import { sandboxIntegrationDriver } from '../packages/kernel/src/integration-sandbox.ts';

const origin = process.env.PLATFOLIO_INTEGRATION_RUNNER_ORIGIN;
const token = process.env.PLATFOLIO_SANDBOX_RUNNER_TOKEN;
if (!origin || !token) throw new Error('Configure the approved staging integration runner before running sandbox acceptance');
const driver = sandboxIntegrationDriver({ origin, token });
assert.ok(await driver.available(), 'The approved runner must report its gVisor runtime ready');

const packageName = '@platfolio-fixtures/runner-smoke';
const bundle = Buffer.from(`
  import { existsSync } from 'node:fs';
  import { networkInterfaces } from 'node:os';

  export default () => ({ dns: { async observe(_input, { broker }) {
    let undeclaredBrokerRequest;
    try { await broker('ungranted', null); undeclaredBrokerRequest = 'allowed'; }
    catch { undeclaredBrokerRequest = 'blocked'; }
    return { hasNetwork: Object.values(networkInterfaces()).flat().some(item => !item.internal),
      hasHostSocket: existsSync('/var/run/docker.sock'),
      hasWorkerCredentials: Object.keys(process.env)
        .some(name => /^(?:VAULT.*TOKEN|PLATFOLIO_SANDBOX_RUNNER_TOKEN|PLATFOLIO_OPENBAO_WORKER_SECRET)$/.test(name)),
      undeclaredBrokerRequest };
  } } });
`);
const digest = 'sha256:' + createHash('sha256').update(bundle).digest('hex');
const manifest = runtimeIntegrationManifest.parse({
  name: packageName, version: '1.0.0', platfolioIntegration: { format: 1, sdk: '^1.0.0', entry: './index.mjs',
    capabilities: [{ name: 'dns', targets: [{ role: 'spoke', process: 'installation-worker' }],
      permissions: [{ operation: 'read-zone', resource: 'dns-zone', access: 'read' }] }],
  },
});
const sandbox = await driver.start({
  revision: { scope: { kind: 'workspace' }, package: packageName, releaseId: 'acceptance-fixture',
    changeId: 'acceptance-fixture', revision: 1, installationRole: 'spoke' },
  target: { role: 'spoke', process: 'installation-worker' }, capabilities: ['dns'],
  artifact: { bundle, tarball: new Uint8Array(), evidence: { manifest, integrity: 'fixture', tarballDigest: digest, bundleDigest: digest } },
});
try {
  const dns = sandbox.bindings.dns as { invoke(method: string, input: null, broker: () => Promise<never>): Promise<unknown> };
  const result = await dns.invoke('observe', null, async () => assert.fail('The ungranted operation reached the actual provider broker'));
  assert.deepEqual(result, { hasNetwork: false, hasHostSocket: false, hasWorkerCredentials: false, undeclaredBrokerRequest: 'blocked' });
  console.log('The gVisor guest had no network interface, host Docker socket, or credentials. The undeclared provider call was blocked.');
} finally {
  await sandbox.dispose();
}
