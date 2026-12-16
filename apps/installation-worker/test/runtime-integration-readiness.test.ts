import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type RequestListener } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { KernelContext } from '@platfolio/kernel';
import { MemoryStore } from '@platfolio/contracts';
import type { RuntimeIntegrationCapability } from '../../../packages/contracts/src/runtime-integration.ts';
import { inspectIntegrationTarball } from '../../../packages/integration-marketplace/src/index.ts';
import { cordisIntegrationDriver, runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import { packIntegration } from '../../../scripts/integration-release.ts';
import { installationIntegrationDriver } from '../../api/src/installation-integration-driver.ts';
import { installationIntegrationWorker } from '../src/runtime-integrations.ts';

test('enables worker adapters only once their exact approved bundles load on the real worker route', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-integration-worker-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const state = new MemoryStore().runtimeIntegrations;
  const version = '0.0.0-rehearsal';
  const teamId = 'fixture-team';
  const workerKey = 'fixture-worker-key-that-stays-in-the-test';
  const server = createServer();
  let admitted = false;
  const worker = installationIntegrationWorker({
    workerKey, team: teamId, directory,
    marketplace: { async browseProduct(path) {
      const release = await state.publication(path.split('/').at(-1)!);
      if (!release) return { status: 404 };
      const { manifest, bundleDigest } = release.evidence;
      if (path !== '/integrations/' + manifest.name.split('/')[1] + '/releases/' + release.id) return { status: 404 };
      return { status: 200, body: { id: release.id, package: manifest.name, version: manifest.version, bundleDigest,
        placement: admitted ? release.placement : 'spokes_only' } };
    } },
    bao: { async readCloudflareGrant() { assert.fail('Preparing an adapter must not use a Vault grant'); } },
  });
  const cleanup = await worker.onBoot!({ server: { mountGateway(path: string, handler: RequestListener) {
    if (path !== '/runtime-integrations/installation') return () => {};
    server.on('request', handler);
    return () => server.off('request', handler);
  } } } as unknown as KernelContext);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const workerUrl = 'http://127.0.0.1:' + address.port;
  const driver = installationIntegrationDriver({ workerUrl, workerKey, teamId, siteOrigin: workerUrl }, fetch);
  const runtime = runtimeIntegrations(state, {
    trusted: { api: cordisIntegrationDriver(), 'installation-worker': driver }, sandbox: {},
  }, assert.fail);
  t.after(async () => {
    runtime.close();
    if (typeof cleanup === 'function') await cleanup();
    await new Promise<void>(resolve => server.close(() => resolve()));
  });
  const packages = [
    ['railway', 'volume-backup'],
    ['github', 'workflow'],
    ['server', 'hosting'],
  ] as const satisfies ReadonlyArray<readonly [string, RuntimeIntegrationCapability]>;

  for (const [name, capability] of packages) {
    const { file, integrity } = await packIntegration(name, version, '0'.repeat(40), directory);
    const artifact = await inspectIntegrationTarball({ name: '@platfolio/' + name, version }, await readFile(join(directory, file)), integrity);
    const release = await state.retain(artifact);
    const scope = { kind: 'platform', teamId, platformId: 'starter-web' } as const;
    const change = { scope, package: artifact.evidence.manifest.name, releaseId: release.id, installationRole: 'spoke',
      action: 'enable', expectedRevision: 0, changeId: randomUUID(), actorId: randomUUID() } as const;
    await state.retainPublication({ ...release, placement: 'hub_and_spokes', publisher: 'Platfolio', publishedAt: new Date().toISOString() });
    admitted = false;
    assert.equal((await runtime.change(change)).kind, 'unavailable');
    assert.equal(await state.current(scope, change.package), undefined);
    admitted = true;
    assert.equal(await runtime.available('spoke', release.id), true);
    assert.equal((await runtime.change(change)).kind, 'changed');
    assert.equal(await runtime.use(scope, change.package, 'installation-worker', capability,
      async (_binding, pin) => pin.bundleDigest), artifact.evidence.bundleDigest);
    assert.equal((await runtime.change({ ...change, action: 'disable', expectedRevision: 1, changeId: randomUUID() })).kind, 'changed');
    assert.equal(await runtime.use(scope, change.package, 'installation-worker', capability, async () => true), undefined);
  }
});
