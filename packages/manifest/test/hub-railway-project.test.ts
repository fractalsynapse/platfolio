import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { checkRecoveredPublication, hostedHubRegistry, hubMail } from '../../../scripts/deploy-hub.ts';
import { hubPlan } from '../../deployments/src/hosting/railway-hub-plan.ts';
import { bindHubDeployment, bootstrapHubProject, hubProjectName, resolveRailwayHubTarget } from '../../workspaces/src/railway-hub-target.ts';
import { listRailwayProjects } from '../../contracts/src/railway-project.ts';
import { railwayHubDeploymentProvider } from '../../workspaces/src/railway-hub-provisioning.ts';
import type { RailwayTransport } from '../../contracts/src/railway-transport.ts';
import { RailwayMock } from '../../contracts/test/railway-mock.ts';
import { createKernel, disposeKernel } from '../../kernel/src/index.ts';

const workspace = 'ws-1';
const names = ['staging', 'production'] as const;
type Name = (typeof names)[number];

test('the staging gate verifies an archived release after a successor is published', async () => {
  const platformId = 'platform-fixture';
  const imageDigest = `sha256:${'1'.repeat(64)}`;
  const pin = { images: [{ service: 'web', digest: imageDigest }] };
  const fixture = { platformId, version: '0.1.4', service: 'web', imageDigest };
  const request: typeof fetch = async (target) => {
    const url = new URL(String(target));
    if (url.pathname === '/api/v2/platforms/' + platformId) {
      return Response.json({ id: platformId, status: 'published', latestReleaseId: 'release-successor' });
    }
    assert.equal(url.pathname, '/api/v2/platforms/' + platformId + '/releases');
    return Response.json({ items: [{ id: 'release-successor', version: '0.1.5' }, { version: '0.1.4', pin }] });
  };
  await checkRecoveredPublication('api.fixture.test', fixture, 'published', 1, request);
  await assert.rejects(checkRecoveredPublication('api.fixture.test', { ...fixture, imageDigest: `sha256:${'2'.repeat(64)}` },
    'published', 1, request), /original digest/);
});

test('CI bootstrap resumes a project created before an interrupted staging environment write', async () => {
  const mock = new RailwayMock();
  const credential = await mock.workspace();
  const transport: RailwayTransport = {
    async graphql<T>(request: Parameters<RailwayTransport['graphql']>[0]) {
      if (request.operation === 'environmentCreate') throw new Error('fixture interruption');
      return mock.graphql<T>(request);
    },
  };
  await assert.rejects(bootstrapHubProject({ transport, credential }, workspace), /fixture interruption/);
  assert.equal(mock.projects.size, 1);
  assert.equal(mock.environments.size, 1);
  const access = { transport: mock, credential };
  const topology = await bootstrapHubProject(access, workspace);
  assert.deepEqual(await bootstrapHubProject(access, workspace), topology);
  assert.equal(mock.projects.size, 1);
  assert.equal(mock.projects.get(topology.projectId)?.name, hubProjectName);
  assert.equal(mock.environments.get(topology.productionId)?.name, 'production');
  assert.equal(mock.environments.get(topology.stagingId)?.name, 'staging');
  assert.deepEqual(mock.environmentCreates, [{ name: 'staging' }]);
  assert.equal(mock.services.size, 0);
  assert.equal(mock.volumes.length, 0);
});

test('routine hub deployment fails closed without the two exact environment bindings', async () => {
  const mock = new RailwayMock();
  const access = { transport: mock, credential: await mock.workspace() };
  const missing = await listRailwayProjects(access, workspace);
  assert.throws(() => bindHubDeployment(missing, workspace, 'staging', 'missing', 'missing'), /project ID does not match/);
  const { projectId, stagingId, productionId } = await bootstrapHubProject(access, workspace);
  const projects = await listRailwayProjects(access, workspace);
  assert.throws(() => bindHubDeployment(projects, workspace, 'production', undefined, productionId), /Set the approved/);
  assert.throws(() => bindHubDeployment(projects, workspace, 'production', projectId, stagingId), /environment ID does not match/);
  mock.environments.delete(stagingId);
  const incomplete = await listRailwayProjects(access, workspace);
  assert.throws(() => bindHubDeployment(incomplete, workspace, 'production', projectId, productionId), /environment ID does not match/);
  mock.projects.get(projectId)!.description = 'Unrelated project';
  await assert.rejects(bootstrapHubProject(access, workspace), /expected workspace and ownership/);
  assert.equal(mock.projects.size, 1);
  assert.equal(mock.environments.size, 1);
});

const r2 = { origin: `https://${'0'.repeat(32)}.r2.cloudflarestorage.com`, bucket: 'fixture-production-registry' };

test('hosted hub CI requires the registry address, private bucket and both object credentials', () => {
  const env = {
    PLATFOLIO_HUB_ARTIFACT_HOST: 'registry.example.com',
    PLATFOLIO_ARTIFACT_R2_ORIGIN: r2.origin,
    PLATFOLIO_ARTIFACT_R2_BUCKET: r2.bucket,
    PLATFOLIO_ARTIFACT_R2_ACCESS_KEY_ID: 'fixture-access',
    PLATFOLIO_ARTIFACT_R2_SECRET_ACCESS_KEY: 'fixture-secret',
  };
  assert.throws(() => hostedHubRegistry({}), /required hub registry/);
  for (const key of Object.keys(env)) {
    assert.throws(() => hostedHubRegistry({ ...env, [key]: '' }), /registry hostname|R2 S3 endpoint|bucket credentials/);
  }
  assert.deepEqual(hostedHubRegistry(env), {
    host: env.PLATFOLIO_HUB_ARTIFACT_HOST, r2, accessKey: 'fixture-access', secretKey: 'fixture-secret',
  });
});

function plan(target: Name, revision: string, mail?: NonNullable<ReturnType<typeof hubMail>>['settings'], artifacts?: string) {
  const host = (service: string) => `${service}-${target}.example.com`;
  const pin = (image: string) => {
    const digest = createHash('sha256').update([target, image, revision].join('/')).digest('hex');
    return `ghcr.io/platfolio-fixtures/${image}:candidate@sha256:${digest}`;
  };
  return hubPlan(target, pin, { site: host('site'), api: host('api'), identity: host('auth'), ...(artifacts ? { artifacts } : {}) },
    'owner@example.com', undefined, undefined, target === 'production' ? '1.2.3' : undefined,
    target === 'production' && artifacts ? r2 : undefined, undefined, undefined, undefined, { mail });
}

test('hub bootstrap mail references its password only on Keycloak in either environment', () => {
  assert.equal(hubMail({}), undefined);
  assert.throws(() => hubMail({ PLATFOLIO_SMTP_PASSWORD: 'fixture-password' }), /complete hub SMTP/);
  const mail = hubMail({ PLATFOLIO_SMTP_HOST: 'smtp.example.com', PLATFOLIO_SMTP_PORT: '465',
    PLATFOLIO_SMTP_USER: 'sender@example.com', PLATFOLIO_EMAIL_FROM: 'sender@example.com',
    PLATFOLIO_SMTP_PASSWORD: 'fixture-password' })!;
  for (const target of ['staging', 'production'] as const) {
    const deployment = plan(target, 'mail', mail.settings);
    const services = deployment.environments[0]!.services;
    const identity = services.find(({ name }) => name === 'identity')!;
    for (const [key, value] of Object.entries(mail.settings)) {
      assert.equal(identity.env.find(({ name }) => name === key)?.literal, value);
      assert.ok(services.every((service) => service === identity || !service.env.some(({ name }) => name === key)));
    }
    assert.deepEqual(services.filter(({ secrets }) => secrets.some(({ name }) => name === 'PLATFOLIO_SMTP_PASSWORD'))
      .map(({ name }) => name), ['identity']);
    assert.equal(JSON.stringify(deployment).includes(mail.password), false);
  }
});

test('hub template placement, lost reply recovery, and in-place updates share one plugin and preserve the other environment', async () => {
  const mock = new RailwayMock({ allowWorkspaceServiceActions: true });
  let interrupt = true;
  let checkPublic = async () => {};
  const transport: RailwayTransport = {
    async graphql<T>(request: Parameters<RailwayTransport['graphql']>[0]) {
      const result = await mock.graphql<T>(request);
      if (request.operation === 'templateDeployV2' && interrupt) {
        interrupt = false;
        throw new Error('Fixture lost the provider reply after template placement');
      }
      return result;
    },
  };
  const access = { transport, credential: await mock.workspace() };
  const { projectId, stagingId, productionId } = await bootstrapHubProject(access, workspace);
  const deploy = async (environment: Name, envId: string, desired = plan(environment, 'a')) => {
    const target = await resolveRailwayHubTarget(access, { projectId, environmentId: envId, workspaceId: workspace,
      environment, planInstanceId: desired.instanceId, preview: false });
    const provider = railwayHubDeploymentProvider(access, target.scope,
      {
        initialSecret: ({ name }) => 'fixture-' + name,
        secretReferences: [{ sourceService: 'site', targetService: 'api', name: 'PLATFOLIO_WEB_SESSION_KEY' }],
        async databaseTemplate() {
          return { source: { image: 'postgres:17@sha256:' + 'a'.repeat(64) },
            volumeMounts: { data: { mountPath: '/var/lib/postgresql/data' } } };
        },
        async sleep() {},
        verifyPublic: () => checkPublic(),
        reportDomains(domains) { assert.equal(domains.length, desired.environments[0]!.domains.length); },
      });
    const runtime = await createKernel({ installationDeployment: { providers: [provider] } });
    try {
      const observed = await runtime.infra.installation(desired.provider)!.deployHub!(desired, 'a'.repeat(40));
      await target.verify(observed);
      return observed;
    } finally {
      await disposeKernel(runtime);
    }
  };
  const calls = (name: string) => mock.operations.filter((entry) => entry.startsWith(name + ':')).length;
  await assert.rejects(deploy('staging', productionId), /approved Railway hub environment ID/);
  assert.equal(calls('templateDeployV2'), 0);
  await assert.rejects(deploy('staging', stagingId), /Resume the saved installation/);
  assert.equal(calls('templateDeployV2'), 1);
  await assert.rejects(deploy('staging', stagingId, plan('staging', 'different')), /Resume the original hub/);
  const disk = { id: 'retained-prod', projectId, environmentId: productionId, serviceId: '',
    name: 'fixture-retained', mountPath: '/var/lib/postgresql/data' };
  mock.volumes.push(disk);
  await assert.rejects(deploy('production', productionId), /contains retained storage/);
  assert.equal(calls('templateDeployV2'), 1);
  mock.volumes = mock.volumes.filter((row) => row.id !== disk.id);
  const stage = await deploy('staging', stagingId);
  assert.equal(calls('templateDeployV2'), 1);
  assert.ok(stage.some(({ name }) => name === 'main-staging'));
  const production = await deploy('production', productionId);
  assert.ok(production.some(({ name }) => name === 'main-production'));
  assert.equal(calls('templateDeployV2'), 2);
  const snapshot = (id: string) => structuredClone({
    services: [...mock.instances].filter(([key]) => key.startsWith(id + ':'))
      .map(([key, { polls: _, ...service }]) => [key, service]),
    variables: [...mock.variableValues].filter(([key]) => key.startsWith(id + ':')),
    volumes: mock.volumes.filter(({ environmentId }) => environmentId === id),
  });
  const other = snapshot(productionId);
  const original = snapshot(stagingId);
  assert.ok(original.variables.some(([key, value]) => key.endsWith(':PLATFOLIO_WEB_SESSION_KEY') && value === '${{site-staging.PLATFOLIO_WEB_SESSION_KEY}}'));
  await deploy('staging', stagingId);
  assert.equal(mock.deploys, 0);
  const updatedPlan = plan('staging', 'c');
  checkPublic = async () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); };
  await assert.rejects(deploy('staging', stagingId, updatedPlan), { name: 'TimeoutError' });
  const applied = snapshot(stagingId);
  const previousDeploys = mock.deploys;
  assert.ok(previousDeploys > 0);
  const operationsAfterApply = mock.operations.length;
  checkPublic = async () => {};
  const changed = await deploy('staging', stagingId, updatedPlan);
  assert.equal(mock.deploys, previousDeploys);
  assert.deepEqual(snapshot(stagingId), applied);
  assert.ok(!mock.operations.slice(operationsAfterApply).some((entry) =>
    /^(?:variableCollectionUpsert|serviceInstanceUpdate|serviceInstanceDeployV2?|customDomainCreate):/.test(entry)));
  assert.match(mock.projects.get(projectId)!.description!, new RegExp('platfolio:installation-staging=applied-' + updatedPlan.planHash));
  assert.deepEqual(changed.map(({ id }) => id), stage.map(({ id }) => id));
  assert.deepEqual(snapshot(stagingId).volumes, original.volumes);
  assert.deepEqual(snapshot(productionId), other);
  assert.deepEqual(snapshot(stagingId).variables.filter(([key]) => key.endsWith(':KC_BOOTSTRAP_ADMIN_PASSWORD')),
    original.variables.filter(([key]) => key.endsWith(':KC_BOOTSTRAP_ADMIN_PASSWORD')));
  assert.equal(calls('templateDeployV2'), 2);
  const withRegistry = await deploy('staging', stagingId, plan('staging', 'c', undefined, 'registry.example.com'));
  assert.ok(withRegistry.some(({ name }) => name === 'artifact-gateway-staging'));
  assert.ok(snapshot(stagingId).variables.some(([key, value]) => key.endsWith(':PLATFOLIO_ARTIFACT_ORIGIN') &&
    value === 'https://registry.example.com'));
  assert.deepEqual(withRegistry.filter(({ name }) => !name.startsWith('artifact-')).map(({ id }) => id),
    stage.map(({ id }) => id));
  assert.deepEqual(snapshot(productionId), other);
  assert.equal(calls('templateDeployV2'), 3);
  const stagingWithRegistry = snapshot(stagingId);
  const productionPlan = plan('production', 'c', undefined, 'registry-production.example.com');
  const productionRegistry = await deploy('production', productionId, productionPlan);
  assert.deepEqual(productionRegistry.filter(({ name }) => name.startsWith('artifact-')).map(({ name }) => name).sort(),
    ['artifact-backend-production', 'artifact-gateway-production']);
  assert.deepEqual(productionRegistry.filter(({ name }) => !name.startsWith('artifact-')).map(({ id }) => id),
    production.map(({ id }) => id));
  assert.deepEqual(snapshot(productionId).volumes, other.volumes);
  assert.ok(snapshot(productionId).variables.some(([key, value]) => key.endsWith(':REGISTRY_STORAGE_S3_BUCKET') && value === r2.bucket));
  assert.deepEqual(snapshot(stagingId), stagingWithRegistry);
  assert.equal(calls('templateDeployV2'), 4);
  assert.deepEqual(await deploy('production', productionId, productionPlan), productionRegistry);
  assert.equal(calls('templateDeployV2'), 4);
  assert.equal(mock.projects.size, 1);
  assert.equal(mock.environments.size, names.length);
});
