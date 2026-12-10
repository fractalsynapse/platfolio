import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RailwayInfraProvider, samplePlan } from '../src/index.ts';
import { RailwayMock } from './railway-mock.ts';

test('a reviewed app domain is named on the selected service and reused on retry', async () => {
  const mock = new RailwayMock();
  const provider = new RailwayInfraProvider({
    credentials: mock, transport: mock, workspaceId: 'ws-1', sleep: async () => undefined,
  });
  const plan = samplePlan();
  const production = plan.environments.find(({ name }) => name === 'production')!;
  const host = 'platfolio-fractalsynapse-portal-production.up.railway.app';
  production.domains = [{ host, service: 'api', port: 8080, verificationName: 'portal-verify' }];
  plan.environments = [production];
  const first = await provider.applyPlan(plan);
  assert.deepEqual(first.failures, []);
  const initial = await provider.readState(plan.instanceId);
  assert.equal(initial.domains.find(({ host: active }) => active === host)?.targetService, 'api-production');
  assert.deepEqual((await provider.applyPlan(plan)).failures, []);
  assert.equal(mock.operations.filter((name) => name.startsWith('serviceDomainCreate:')).length, 1);
  assert.equal(mock.operations.filter((name) => name.startsWith('serviceDomainUpdate:')).length, 1);
});
