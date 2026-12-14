import assert from 'node:assert/strict';
import { test } from 'node:test';
import { samplePlan, type HostingTarget, type RailwayProviderOptions } from '@platfolio/contracts';
import { RailwayMock } from '../../../packages/contracts/test/railway-mock.ts';
import { privateRailwayExecution } from '../../../packages/deployments/src/hosting/private-railway-execution.ts';

test('a retained OCI release applies only after verification and reuses the service prepared for a missing secret', async () => {
  const railway = new RailwayMock({ allowWorkspaceServiceActions: true, settleAfter: 0 });
  const plan = samplePlan({ provider: 'railway' });
  const environment = plan.environments.find(({ name }) => name === 'production')!;
  const service = environment.services[0]!;
  service.image = 'registry.example.test/releases/web-fixture/1.0.0/web:release';
  service.secrets = [{ name: 'SESSION_KEY', source: 'customer-held' }];
  plan.environments = [{ ...environment, services: [service], databases: [], domains: [], buckets: [] }];
  const published = service.image + '@' + service.digest;
  const retained = 'spoke.example.test/releases/web-fixture/1.0.0/web:verified@' + service.digest;
  const target = {
    id: plan.instanceId, teamId: plan.teamId, name: 'prepared-app', provider: 'railway', workspaceId: 'ws-1',
    artifact: { selection: { platformId: 'web-fixture', version: '1.0.0', descriptorDigest: 'sha256:' + '0'.repeat(64) },
      images: [published], receiptId: 'fixture-receipt' },
  } satisfies HostingTarget;
  let retention: 'missing-image' | 'missing-record' | 'ready' = 'missing-image';
  let hasRepository = false;
  const transport: NonNullable<RailwayProviderOptions['transport']> = {
    async graphql<T>(call: Parameters<typeof railway.graphql>[0]) {
      const response = await railway.graphql<T>(call);
      if (hasRepository && call.operation === 'environment.serviceInstances') {
        const { environment } = response as { environment: {
          serviceInstances: { edges: { node: { source: { image?: string; repo?: string } | null } }[] };
        } };
        for (const { node } of environment.serviceInstances.edges) node.source = { repo: 'platfolio-fixtures/web' };
      }
      return response;
    },
  };
  const execution = privateRailwayExecution(target.teamId, async () => ({ token: 'fixture-grant', workspaceId: 'ws-1' }), {
    retained: async (_artifact, verify) => {
      if (verify && retention === 'missing-image') throw new Error('Missing retained OCI blob');
      if (retention === 'missing-record') return;
      return { images: new Map([[published, retained]]),
        credential: async () => ({ username: 'fixture-user', password: 'fixture-token' }) };
    },
    published: async () => assert.fail('The reviewed release must use the retained image'),
  }, transport);
  const provider = execution.bindInstance!(target)!;
  for (const state of ['missing-image', 'missing-record'] as const) {
    retention = state;
    const unavailable = await provider.applyPlan(plan);
    assert.equal(unavailable.verified, false);
    assert.equal(unavailable.failures[0]?.code, 'retained-image-unavailable');
    assert.equal(railway.instances.size, 0);
    assert.equal(railway.deploys, 0);
  }

  retention = 'ready';
  const prepared = await provider.applyPlan(plan);
  assert.ok(prepared.failures.some(({ code }) => code === 'secret-unavailable'));
  assert.equal(railway.deploys, 0);
  const [slot] = railway.instances.values();
  assert.ok(slot);
  const placement = { target, environment: 'production' as const, planHash: plan.planHash };
  assert.deepEqual(await execution.appSecretConfiguration(placement, [{ name: 'SESSION_KEY', services: [service.name] }],
    'fixture-secret'), [{ name: 'SESSION_KEY', status: 'set' }]);

  hasRepository = true;
  await assert.rejects(provider.applyPlan(plan), /Railway could not apply the plan/);
  hasRepository = false;
  slot.image = 'registry.example.test/foreign/app:other@' + service.digest;
  await assert.rejects(provider.applyPlan(plan), /Railway could not apply the plan/);
  assert.equal(railway.deploys, 0);

  slot.image = '';
  assert.equal((await provider.applyPlan(plan)).verified, true);
  assert.equal(railway.instances.size, 1);
  assert.equal(railway.deploys, 1);
  assert.equal((await provider.readState(target.id)).services[0]?.image, retained);
});
