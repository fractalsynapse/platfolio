import assert from 'node:assert/strict';
import { test } from 'node:test';
import { physicalServiceName, samplePlan, type HostingTarget, type ImageSwitchPin, type StateSnapshot } from '@platfolio/contracts';
import { RailwayMock } from '../../../packages/contracts/test/railway-mock.ts';
import { privateRailwayExecution } from '../../../packages/deployments/src/hosting/private-railway-execution.ts';

test('the spoke rechecks rollback volume placement and data before changing only production images', async (t) => {
  const railway = new RailwayMock({ settleAfter: 0, allowWorkspaceServiceActions: true });
  const running = samplePlan({ provider: 'railway', planHash: 'a'.repeat(64) });
  const production = running.environments.find(({ name }) => name === 'production')!;
  const service = production.services[0]!;
  running.environments = [production];
  production.buckets = [];
  production.domains = [{ host: 'generated.up.railway.app', service: service.name, port: service.port!, verificationName: 'domain-verify' }];
  service.secrets = [];
  production.databases = [];
  production.volumes = [{ name: 'app-data', service: service.name, mountPath: '/data' }];

  const earlier = structuredClone(running);
  earlier.planHash = 'b'.repeat(64);
  const oldService = earlier.environments[0]!.services[0]!;
  oldService.digest = 'sha256:' + 'b'.repeat(64);
  oldService.image = 'registry.example.test/releases/fixture:1.0.0';
  const targetFor = (version: string, recipe: typeof running): HostingTarget => {
    const deployment = recipe.environments[0]!.services[0]!;
    return { id: recipe.instanceId, teamId: recipe.teamId, name: 'rollback-fixture', provider: 'railway', workspaceId: 'ws-1',
      artifact: { selection: { platformId: 'fixture.web', version, descriptorDigest: recipe.planHash },
        receiptId: 'release-' + version, images: [deployment.image + '@' + deployment.digest] } };
  };
  const target = targetFor('1.1.0', running);
  const spoke = privateRailwayExecution(target.teamId, async () => ({ token: 'fixture-workspace', workspaceId: 'ws-1' }), {
    retained: async ({ images }) => ({
      images: new Map(images.map((image) => [image, 'spoke.example.test/releases/fixture:retained@' + image.split('@')[1]])),
      credential: async () => ({ username: 'fixture-registry', password: 'fixture-only' }),
    }),
    published: async () => assert.fail('Rollback uses the spoke registry'),
  }, railway);
  const host = spoke.bindInstance!(target)!;
  const applied = await host.applyPlan(running);
  assert.equal(applied.verified, true, JSON.stringify(applied.failures));
  const state = await host.readState(target.id);
  const api = (snapshot: StateSnapshot) => snapshot.services.find(({ name }) => name === physicalServiceName(service.name, 'production'))!;
  const previous: ImageSwitchPin = { projectId: state.projectExternalId, environment: 'production', planHash: running.planHash,
    verifiedAt: state.capturedAt,
    services: [{ name: service.name, digest: service.digest, deploymentId: api(state).deploymentId! }] };
  const probe = { service: service.name, path: '/data', schema: 'fixture-v1' };
  let recordDigest = 'c'.repeat(64);
  t.mock.method(globalThis, 'fetch', async (request: URL) => {
    assert.equal(request.origin, 'https://' + state.domains[0]!.host);
    return request.pathname === probe.path ? Response.json({ schema: probe.schema, recordDigest }) : new Response('OK');
  });
  const command = { target: targetFor('1.0.0', earlier), plan: earlier, previous };
  const start = railway.operations.length;
  await assert.rejects(spoke.rollbackImages({ ...command, readOnly: 'check' }), { code: 'rollback-recovery-required' });
  const { witness } = await spoke.rollbackImages({ ...command, probe, readOnly: 'check' });
  assert.equal(witness.volumes.length, 1);
  assert.equal(witness.recordDigest, recordDigest);
  const volume = railway.volumes[0]!;
  const mountPath = volume.mountPath;
  volume.mountPath = '/unexpected';
  await assert.rejects(spoke.rollbackImages({ ...command, probe, witness }), { code: 'existing-volume-changed' });
  volume.mountPath = mountPath;
  recordDigest = 'd'.repeat(64);
  await assert.rejects(spoke.rollbackImages({ ...command, probe, witness }), { code: 'rollback-recovery-required' });
  assert.ok(!railway.operations.slice(start).some((operation) => operation.startsWith('serviceInstanceDeploy:')));
  recordDigest = witness.recordDigest!;
  const restored = await spoke.rollbackImages({ ...command, probe, witness });
  assert.equal(api(restored.snapshot).deployedDigest, oldService.digest);
  assert.deepEqual(restored.witness, witness);
  const writes = railway.operations.length;
  assert.equal(api((await spoke.rollbackImages({ ...command, probe, witness, readOnly: 'verify' })).snapshot).deploymentId,
    api(restored.snapshot).deploymentId);
  assert.ok(!railway.operations.slice(writes).some((operation) => operation.startsWith('serviceInstanceUpdate:')));
  const operations = railway.operations.slice(start);
  assert.equal(operations.filter((operation) => operation.startsWith('serviceInstanceUpdate:')).length, 1);
  assert.ok(!operations.some((operation) => /^(volumeCreate|volumeInstanceUpdate|variableUpsert|bucketCreate|projectCreate|serviceCreate):/.test(operation)));
});
