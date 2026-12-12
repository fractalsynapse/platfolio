import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RailwayInfraProvider, samplePlan } from '../src/index.ts';
import { RailwayMock } from './railway-mock.ts';

test('app secret placement checks the approved Railway destination and reads only redacted metadata', async () => {
  const railway = new RailwayMock();
  const plan = samplePlan();
  const production = plan.environments.find(({ name }) => name === 'production')!;
  plan.environments = [{ ...production, databases: [], domains: [], buckets: [], services: production.services.map((service) => ({
    ...service, image: 'docker.io/library/nginx:alpine', digest: 'sha256:' + 'b'.repeat(64),
    secrets: [{ name: 'SESSION_KEY', source: 'customer-held' }],
  })) }];
  const requests: string[] = [];
  let available = false;
  const adapter = new RailwayInfraProvider({
    credentials: railway, transport: railway, workspaceId: 'ws-1',
    project: { instanceId: plan.instanceId, name: 'starter-web' },
    deployBudget: 20, deployTimeoutMs: 2000, pollIntervalMs: 1, sleep: async () => {},
    async appSecret({ environment, service, name }) {
      assert.equal(environment, 'production');
      assert.equal(name, 'SESSION_KEY');
      requests.push(service);
      return available ? 'fixture-from-vault' : undefined;
    },
  });
  const request = { instanceId: plan.instanceId, environment: 'production' as const,
    planHash: plan.planHash, secrets: [{ name: 'SESSION_KEY', services: production.services.map(({ name }) => name) }] };
  const incomplete = await adapter.applyPlan(plan);
  assert.ok(incomplete.failures.some(({ code }) => code === 'secret-unavailable'));
  assert.equal(railway.deploys, 0);
  assert.ok([...railway.instances.values()].every(({ image }) => !image));
  const awaitingSecret = await adapter.readDeploymentState(plan.instanceId);
  assert.equal(awaitingSecret.services.length, production.services.length);
  for (const service of awaitingSecret.services) {
    assert.equal(service.status, 'stopped', 'a service with no source or deployment must be eligible for a saved retry');
    assert.equal(service.deploymentId, undefined);
  }
  assert.equal(await adapter.appSecretConfiguration({ ...request, planHash: '0'.repeat(64) }), undefined);
  assert.equal(await adapter.appSecretConfiguration({ ...request, projectId: 'foreign', value: 'fixture' }), undefined);
  assert.deepEqual(await adapter.appSecretConfiguration(request), [{ name: 'SESSION_KEY', status: 'missing' }]);
  assert.deepEqual(await adapter.appSecretConfiguration({ ...request, value: 'fixture' }), [{ name: 'SESSION_KEY', status: 'set' }]);
  assert.ok(railway.writtenVariables.filter(({ name }) => name === 'SESSION_KEY').every(({ skipDeploys }) => skipDeploys));
  assert.equal(railway.deploys, 0);
  requests.length = 0;
  assert.deepEqual((await adapter.applyPlan(plan)).failures, []);
  assert.ok(railway.deploys > 0);
  assert.deepEqual(requests, [], 'an existing secret does not need to be entered or read again');
  // Recreate a removed service in the same project and environment on the applied pin.
  railway.instances.clear();
  railway.services.clear();
  railway.variableValues.clear();
  available = true;
  const recreated = await adapter.applyPlan(plan);
  assert.deepEqual(recreated.failures, []);
  assert.equal(recreated.verified, true);
  assert.deepEqual(requests.sort(), request.secrets[0]!.services.slice().sort());
  assert.deepEqual(await adapter.appSecretConfiguration(request), [{ name: 'SESSION_KEY', status: 'set' }]);
  assert.ok(railway.writtenVariables.some(({ name, value }) => name === 'SESSION_KEY' && value === 'fixture-from-vault'));

  const graphql = railway.graphql.bind(railway);
  railway.graphql = async <T>(call: Parameters<typeof graphql>[0]) => {
    const result = await graphql<T>(call);
    if (call.operation === 'environment.config') {
      const { environment } = result as { environment: { config: { services: Record<string, { variables: Record<string, { value: unknown }> }> } } };
      for (const { variables } of Object.values(environment.config.services)) {
        if (variables.SESSION_KEY) variables.SESSION_KEY.value = 'fixture-unredacted';
      }
    }
    return result;
  };
  assert.deepEqual(await adapter.appSecretConfiguration(request), [{ name: 'SESSION_KEY', status: 'unverifiable' }]);
  assert.ok(!railway.operations.includes('variables'));
});
