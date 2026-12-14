import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { applyHubPlan, checkRecoveredPublication, hubPlan, stagingHubMail } from '../../../scripts/deploy-hub.ts';
import { bindHubDeployment, bootstrapHubProject, hubProjectName } from '../../../scripts/hub-railway-project.ts';
import { listRailwayProjects } from '../../contracts/src/railway-project.ts';
import { RailwayInfraProvider } from '../../contracts/src/railway-provider.ts';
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

function plan(target: Name, revision: string, mail?: NonNullable<ReturnType<typeof stagingHubMail>>['settings']) {
  const host = (service: string) => `${service}-${target}.example.com`;
  const pin = (image: string) => {
    const digest = createHash('sha256').update([target, image, revision].join('/')).digest('hex');
    return `ghcr.io/platfolio-fixtures/${image}:candidate@sha256:${digest}`;
  };
  return hubPlan(target, pin, { site: host('site'), api: host('api'), identity: host('auth') },
    'owner@example.com', undefined, undefined, target === 'production' ? '1.2.3' : undefined,
    undefined, undefined, undefined, undefined, { mail });
}

test('staging bootstrap mail references its password only on Keycloak and refuses partial settings', () => {
  assert.equal(stagingHubMail({}), undefined);
  assert.throws(() => stagingHubMail({ PLATFOLIO_SMTP_PASSWORD: 'fixture-password' }), /complete staging hub SMTP/);
  const mail = stagingHubMail({ PLATFOLIO_SMTP_HOST: 'smtp.example.com', PLATFOLIO_SMTP_PORT: '465',
    PLATFOLIO_SMTP_USER: 'sender@example.com', PLATFOLIO_EMAIL_FROM: 'sender@example.com',
    PLATFOLIO_SMTP_PASSWORD: 'fixture-password' })!;
  assert.throws(() => plan('production', 'mail', mail.settings), /only on the staging hub/);
  const staging = plan('staging', 'mail', mail.settings);
  const services = staging.environments[0]!.services;
  const identity = services.find(({ name }) => name === 'identity')!;
  assert.equal(identity.env.find(({ name }) => name === 'PLATFOLIO_SMTP_HOST')?.literal, 'smtp.example.com');
  assert.deepEqual(services.filter(({ secrets }) => secrets.some(({ name }) => name === 'PLATFOLIO_SMTP_PASSWORD'))
    .map(({ name }) => name), ['identity']);
  assert.equal(JSON.stringify(staging).includes(mail.password), false);
});

test('the two hub plans deploy through the registered hosting plugin and retry independently in one bound project', async (t) => {
  const mock = new RailwayMock();
  const access = { transport: mock, credential: await mock.workspace() };
  const { projectId, stagingId, productionId } = await bootstrapHubProject(access, workspace);
  const inventory = await listRailwayProjects(access, workspace);
  const provider = (name: Name, id: string) => new RailwayInfraProvider({
    transport: mock, credentials: mock, workspaceId: workspace, deployBudget: 14, deployAfterResources: true,
    project: { name: hubProjectName, instanceId: hubProjectName, ...bindHubDeployment(inventory, workspace, name, projectId, id) },
    initialSecret: ({ environment, name: key }) => `fixture-${environment}-${key}`,
    sleep: async () => {},
  });
  const stageRuntime = await createKernel({ provider: 'railway',
    infrastructure: [provider('staging', stagingId)], requiredServices: ['infra'] });
  t.after(() => disposeKernel(stageRuntime));
  const prodRuntime = await createKernel({ provider: 'railway',
    infrastructure: [provider('production', productionId)], requiredServices: ['infra'] });
  t.after(() => disposeKernel(prodRuntime));
  const staging = stageRuntime.infra;
  const production = prodRuntime.infra;
  const stage = plan('staging', 'a');
  const prod = plan('production', 'b');
  await assert.rejects(staging.applyPlan(prod), /approved Railway project and environment/);
  assert.equal(mock.services.size, 0);

  const revision = 'a'.repeat(40);
  const stageReadback = await applyHubPlan(stageRuntime.installationDeployment.reconciler, staging, stage, 'staging', revision, projectId);
  const scopedVariables = (id: string) => [...mock.variableValues].filter(([key]) => key.startsWith(id + ':'));
  const stageVariables = scopedVariables(stagingId);
  assert.ok(stageVariables.length);
  const prodReadback = await applyHubPlan(prodRuntime.installationDeployment.reconciler, production, prod, 'production', revision, projectId);
  assert.deepEqual((await staging.readState(hubProjectName)).services, stageReadback.services);
  assert.deepEqual((await staging.readState(hubProjectName)).domains, stageReadback.domains);
  assert.deepEqual(scopedVariables(stagingId), stageVariables);
  assert.deepEqual([...new Set(prodReadback.services.map(({ environment }) => environment))], ['production']);
  assert.ok(stageReadback.services.some(({ name }) => name === 'main-staging'));
  assert.ok(prodReadback.services.some(({ name }) => name === 'main-production'));
  assert.deepEqual(mock.volumes.map(({ environmentId, mountPath }) => [environmentId, mountPath]).sort(),
    [[productionId, '/openbao/file'], [stagingId, '/openbao/file']].sort());
  const prodVolumes = mock.volumes.filter(({ environmentId }) => environmentId === productionId).map(({ id }) => id);

  const deployments = mock.deploys;
  assert.equal((await staging.applyPlan(stage)).noop, true);
  assert.equal((await production.applyPlan(prod)).noop, true);
  assert.equal(mock.deploys, deployments);
  const prodService = [...mock.services.values()].find(({ name }) => name === 'api-production')!;
  const prodInstance = mock.instances.get(`${productionId}:${prodService.id}`)!;
  const previousStatus = prodInstance.status;
  prodInstance.status = 'CRASHED';
  assert.equal((await staging.applyPlan(stage)).noop, true);
  assert.equal(prodInstance.status, 'CRASHED');
  assert.equal(mock.deploys, deployments);
  prodInstance.status = previousStatus;
  const prodVariables = scopedVariables(productionId);
  assert.ok(prodVariables.length);
  await applyHubPlan(stageRuntime.installationDeployment.reconciler, staging, plan('staging', 'c'), 'staging', 'c'.repeat(40), projectId);
  assert.deepEqual((await production.readState(hubProjectName)).services, prodReadback.services);
  assert.deepEqual((await production.readState(hubProjectName)).domains, prodReadback.domains);
  assert.deepEqual(scopedVariables(productionId), prodVariables);
  assert.deepEqual(mock.volumes.filter(({ environmentId }) => environmentId === productionId).map(({ id }) => id), prodVolumes);
  assert.equal((await production.applyPlan(prod)).noop, true);
  assert.equal(mock.projects.size, 1);
  assert.equal(mock.environments.size, names.length);
});
