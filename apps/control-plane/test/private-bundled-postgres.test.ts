import assert from 'node:assert/strict';
import { test } from 'node:test';
import { physicalServiceName, samplePlan } from '@platfolio/contracts';
import { RailwayMock } from '../../../packages/contracts/test/railway-mock.ts';
import { privateRailwayExecution } from '../../../packages/deployments/src/hosting/private-railway-execution.ts';

test('the Shared Identity bootstrap secret gates provisioning of its managed database', async () => {
  const mock = new RailwayMock({ allowWorkspaceServiceActions: true });
  const plan = samplePlan({ provider: 'railway' });
  const production = plan.environments.find(({ name }) => name === 'production')!;
  plan.environments = [production];
  const [service] = production.services;
  service!.secrets = [{ name: 'KC_BOOTSTRAP_ADMIN_PASSWORD', source: 'preserve' }];
  assert.ok(production.databases.length);
  const execution = privateRailwayExecution(plan.teamId, async () => ({ token: (await mock.workspace()).token, workspaceId: 'ws-1' }),
    { appSecret: async () => undefined, retained: async () => undefined,
      published: async () => assert.fail('No published artifacts requested') }, mock);
  const driver = execution.bindInstance!({ id: plan.instanceId, teamId: plan.teamId, provider: 'railway', name: 'shared-identity' })!;
  const result = await driver.applyPlan(plan);
  assert.equal(result.verified, false);
  assert.match(result.failures[0]?.message ?? '', /KC_BOOTSTRAP_ADMIN_PASSWORD/);
  assert.equal(mock.projects.size, 0);
  assert.equal(mock.services.size, 0);
});

test('a bundled database gets one Vault password and the app starts with a scoped URL', async () => {
  const mock = new RailwayMock({ allowWorkspaceServiceActions: true, settleAfter: 0 });
  const deployments: unknown[] = [];
  const dispatch = mock.graphql.bind(mock);
  mock.graphql = async (call) => {
    if (call.operation === 'serviceInstanceDeploy') deployments.push(call.variables?.serviceId);
    if (call.operation === 'environment.volumeInstances' && !mock.volumes.length) {
      mock.volumes.push({ id: 'detached-deleting-disk', projectId: String(call.variables?.projectId),
        environmentId: String(call.variables?.environmentId), name: 'db-staging-volume', serviceId: '',
        mountPath: '/var/lib/postgresql/data', pendingDeletion: true });
    }
    return dispatch(call);
  };
  const plan = samplePlan({ provider: 'railway' });
  const staging = plan.environments.find(({ name }) => name === 'staging')!;
  plan.environments = [staging];
  staging.buckets = [];
  staging.databases = [];
  staging.domains = [];
  const web = staging.services[0]!;
  web.references = [];
  web.secrets = [];
  web.bundledPostgres = { service: 'db', database: 'app', username: 'postgres' };
  staging.services.push({
    name: 'db', image: 'docker.io/library/postgres:17', digest: 'sha256:' + 'f'.repeat(64),
    port: 5432, replicas: 1, limits: { cpu: 1, memoryMB: 512 }, env: [{ name: 'POSTGRES_DB', literal: 'app' }],
    secrets: [{ name: 'POSTGRES_PASSWORD', source: 'customer-held' }],
  });
  staging.volumes = [{ name: 'data', service: 'db', mountPath: '/var/lib/postgresql/data' }];
  const password = 'fixture!a@#%:/ password';
  let ready = false;
  const execution = privateRailwayExecution(plan.teamId, async () => ({ token: (await mock.workspace()).token, workspaceId: 'ws-1' }),
    { appSecret: async (instance, input) => {
      assert.equal(instance, plan.instanceId);
      assert.deepEqual(input, { environment: 'staging', service: 'db', name: 'POSTGRES_PASSWORD' });
      return ready ? password : undefined;
    }, retained: async () => undefined, published: async () => assert.fail('No published artifacts requested') }, mock);
  const driver = execution.bindInstance!({ id: plan.instanceId, teamId: plan.teamId, provider: 'railway', name: 'bundled-db' })!;
  const initial = await driver.applyPlan(plan);
  assert.equal(initial.verified, false);
  assert.ok(initial.failures.some(({ code }) => code === 'secret-unavailable'));
  assert.deepEqual(deployments, []);
  assert.equal(mock.projects.size, 0, 'missing Vault input must block before provisioning');
  ready = true;
  const applied = await driver.applyPlan(plan);
  assert.equal(applied.verified, true, JSON.stringify(applied.failures));
  assert.equal(mock.projects.size, 1);
  assert.equal(mock.volumes.length, 2);
  const detached = mock.volumes.find(({ id }) => id === 'detached-deleting-disk');
  assert.equal(detached?.serviceId, '');
  assert.equal(detached?.pendingDeletion, true);
  const environmentId = [...mock.environments.values()].find(({ name }) => name === 'staging')!.id;
  const dbId = [...mock.services.values()].find(({ name }) => name === 'db-staging')!.id;
  assert.equal(mock.writtenVariables.find(({ serviceId, name }) =>
    serviceId === dbId && name === 'PGDATA')?.value, '/var/lib/postgresql/data/pgdata');
  assert.equal(mock.volumes.filter(({ serviceId }) => serviceId === dbId).length, 1);
  const webId = [...mock.services.values()].find(({ name }) => name === physicalServiceName(web.name, 'staging'))!.id;
  const app = mock.instances.get(`${environmentId}:${webId}`)!;
  assert.equal(mock.writtenVariables.find(({ serviceId, name }) => serviceId === dbId && name === 'POSTGRES_PASSWORD')?.value, password);
  assert.equal(app.variables.has('POSTGRES_PASSWORD'), false);
  const url = new URL(mock.writtenVariables.find(({ serviceId, name }) => serviceId === webId && name === 'DATABASE_URL')!.value);
  assert.equal(url.host, 'db-staging.railway.internal:5432');
  assert.equal(decodeURIComponent(url.password), password);
  assert.deepEqual(deployments, [dbId, webId]);
  assert.equal(JSON.stringify(applied).includes(password), false);
  assert.equal((await driver.applyPlan(plan)).noop, true);
});
