import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { physicalServiceName, samplePlan, type HostingTarget, type StateSnapshot } from '@platfolio/contracts';
import { buildImageName } from '../../../packages/contracts/src/spoke-registry-key.ts';
import { RailwayMock } from '../../../packages/contracts/test/railway-mock.ts';
import { privateRailwayExecution } from '../../../packages/deployments/src/hosting/private-railway-execution.ts';

test('source promotion changes the built image and keeps the public sidecar and volume in place', async () => {
  const mock = new RailwayMock({ settleAfter: 0, allowWorkspaceServiceActions: true });
  const plan = samplePlan({ provider: 'railway' });
  const repository = 'registry.fixture.test/platfolio/team-fixture/projects/app-fixture/api';
  const target = { id: plan.instanceId, teamId: plan.teamId, provider: 'railway', name: 'app-fixture', workspaceId: 'ws-1' } as const;
  const [production, staging] = plan.environments;
  assert.ok(production && staging);
  const buildTarget = (environment: 'staging' | 'production', digit: string): HostingTarget => ({
    ...target, build: { id: randomUUID(), environment, images: [{ service: 'api', repository, digest: 'sha256:' + digit.repeat(64),
      mediaType: 'application/vnd.oci.image.manifest.v1+json' }] },
  });
  const previousBuild = buildTarget('production', 'a');
  const initialStagingBuild = buildTarget('staging', 'a');
  const stagedBuild = buildTarget('staging', 'b');
  for (const [environment, build] of [[production, previousBuild], [staging, stagedBuild]] as const) {
    const artifact = build.build!.images[0]!;
    const service = environment.services[0]!;
    const sidecar = { ...service, name: 'sidecar', image: 'docker.io/library/redis:7', digest: 'sha256:' + 'c'.repeat(64), secrets: [] };
    service.image = buildImageName(artifact);
    service.digest = artifact.digest;
    service.secrets = [];
    environment.services.push(sidecar);
    environment.domains = [];
    environment.databases = [];
    environment.buckets = [];
    environment.volumes = [{ name: 'app-data', service: 'api', mountPath: '/data' }];
  }
  const productionPlan = { ...plan, planHash: '1'.repeat(64), environments: [production] };
  const stagingPlan = { ...plan, planHash: '2'.repeat(64), environments: [staging] };
  const candidate = { ...productionPlan, planHash: '3'.repeat(64), environments: [{
    ...production, services: production.services.map((service) => service.name === 'api'
      ? { ...service, image: staging.services[0]!.image, digest: staging.services[0]!.digest } : service),
  }] };
  let available = true;
  let credentials = 0;
  const execution = privateRailwayExecution(plan.teamId, async () => ({ token: 'fixture', workspaceId: 'ws-1' }), {
    verifyBuild: async () => { if (!available) throw new Error('Pinned content is unavailable'); },
    built: async () => {
      credentials++;
      return { username: 'build-pull-fixture', password: 'fixture-password' };
    },
    retained: async () => assert.fail('a source build uses the spoke registry'),
    published: async () => assert.fail('a source build needs no hub credential'),
  }, mock);
  const oldStagingPlan = { ...stagingPlan, planHash: '4'.repeat(64), environments: [{
    ...staging, services: staging.services.map((service) => service.name === 'api'
      ? { ...service, image: production.services[0]!.image, digest: production.services[0]!.digest } : service),
  }] };
  for (const [build, reviewed] of [[previousBuild, productionPlan], [initialStagingBuild, oldStagingPlan]] as const) {
    const result = await execution.bindInstance!(build)!.applyPlan(reviewed);
    assert.equal(result.verified, true, JSON.stringify(result.failures));
  }

  let snapshot = await execution.observeSettled(target);
  const pin = ({ environment, hash }: { environment: 'production' | 'staging'; hash: string }) => ({
    environment, planHash: hash, projectId: snapshot.projectExternalId, verifiedAt: snapshot.capturedAt,
    services: ['api', 'sidecar'].map((name) => {
      const service = lookup(snapshot, environment, name);
      return { name, digest: service.deployedDigest!, deploymentId: service.deploymentId! };
    }),
  });
  const previous = pin({ environment: 'production', hash: productionPlan.planHash });
  const beforeStage = pin({ environment: 'staging', hash: oldStagingPlan.planHash });
  const stageRequest = { target: stagedBuild, plan: stagingPlan, previous: beforeStage };
  const initialDeploys = mock.deploys;
  const initialCredentials = credentials;
  const initialVolumes = structuredClone(mock.volumes);
  await execution.stageBuild({ ...stageRequest, readOnly: 'check' });
  assert.equal(mock.deploys, initialDeploys);
  assert.equal(credentials, initialCredentials);
  snapshot = await execution.stageBuild(stageRequest);
  assert.equal(mock.deploys, initialDeploys + 1);
  assert.equal(credentials, initialCredentials + 1);
  assert.equal(lookup(snapshot, 'staging', 'api').deployedDigest, staging.services[0]!.digest);
  assert.notEqual(lookup(snapshot, 'staging', 'api').deploymentId, beforeStage.services[0]!.deploymentId);
  assert.equal(lookup(snapshot, 'staging', 'sidecar').deploymentId, beforeStage.services[1]!.deploymentId);
  assert.deepEqual(pin({ environment: 'production', hash: productionPlan.planHash }).services, previous.services);
  assert.deepEqual(mock.volumes, initialVolumes);
  await execution.stageBuild({ ...stageRequest, readOnly: 'verify' });
  assert.equal(mock.deploys, initialDeploys + 1);
  assert.equal(credentials, initialCredentials + 1);
  const staged = pin({ environment: 'staging', hash: stagingPlan.planHash });
  const request = { target: stagedBuild, plan: candidate, previous, staged, reviewedStagingPlan: stagingPlan };
  const before = { deploys: mock.deploys, operations: mock.operations.length, credentials, volumes: structuredClone(mock.volumes) };
  assert.equal(before.volumes.length, 2);
  available = false;
  await assert.rejects(execution.promoteBuild({ ...request, readOnly: 'check' }), { code: 'recovery-image-unavailable' });
  available = true;
  const stale = { ...staged, services: staged.services.map((service) => ({ ...service, deploymentId: 'changed' })) };
  await assert.rejects(execution.promoteBuild({ ...request, staged: stale, readOnly: 'check' }), { code: 'staging-changed' });
  await execution.promoteBuild({ ...request, readOnly: 'check' });
  assert.equal(mock.deploys, before.deploys);
  assert.equal(credentials, before.credentials);

  const applied = await execution.promoteBuild(request);
  assert.equal(lookup(applied, 'production', 'api').deployedDigest, staged.services[0]!.digest);
  assert.notEqual(lookup(applied, 'production', 'api').deploymentId, previous.services[0]!.deploymentId);
  assert.equal(lookup(applied, 'production', 'sidecar').deploymentId, previous.services[1]!.deploymentId);
  assert.equal(lookup(applied, 'staging', 'api').deploymentId, staged.services[0]!.deploymentId);
  await execution.promoteBuild({ ...request, readOnly: 'verify' });
  assert.equal(credentials, before.credentials + 1);
  assert.equal(mock.deploys, before.deploys + 1);
  assert.deepEqual(mock.volumes, before.volumes);
  const writes = mock.operations.slice(before.operations);
  assert.ok(writes.every((entry) => !/^(?:projectCreate|environmentCreate|serviceCreate|volumeCreate|volumeInstanceUpdate|variableUpsert):/.test(entry)));
});

function lookup(snapshot: StateSnapshot, environment: string, name: string) {
  const service = snapshot.services.find((entry) => entry.environment === environment && entry.name === physicalServiceName(name, environment));
  assert.ok(service?.deployedDigest && service.deploymentId);
  return service;
}
