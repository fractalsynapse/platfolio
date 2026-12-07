import assert from 'node:assert/strict';
import { test } from 'node:test';
import { physicalServiceName, RailwayInfraProvider, samplePlan } from '../src/index.ts';
import type { ImageSwitchPin } from '../src/marketplace-release-update.ts';
import { RailwayMock } from './railway-mock.ts';

async function applied() {
  const mock = new RailwayMock({ simulateDatabaseVolume: true });
  const provider = new RailwayInfraProvider({
    credentials: mock, transport: mock, workspaceId: 'ws-1', deployBudget: 20, deployTimeoutMs: 4_000,
    pollIntervalMs: 1, sleep: async () => {},
  });
  const plan = samplePlan();
  for (const environment of plan.environments) {
    environment.buckets = [];
    environment.domains = [];
  }
  const recipe = plan.environments.find(({ name }) => name === 'staging')!;
  const { instanceId } = plan;
  const result = await provider.applyPlan(plan);
  assert.deepEqual(result.failures, []);
  assert.equal(result.verified, true);
  const snapshot = await provider.readState(instanceId);
  const services = snapshot.services.filter(({ environment }) => environment === 'staging');
  const pin: ImageSwitchPin = {
    projectId: snapshot.projectExternalId, environment: 'staging', planHash: 'a'.repeat(64),
    verifiedAt: snapshot.capturedAt, services: recipe.services.map(({ name, digest }) => {
      const observed = services.find((row) => row.name === physicalServiceName(name, 'staging'));
      assert.ok(observed?.deploymentId);
      assert.equal(observed.deployedDigest, digest);
      return { name, digest, deploymentId: observed.deploymentId };
    }),
  };
  const retained = await provider.reviewRetainedEnvironment(instanceId, pin, recipe);
  return { mock, provider, snapshot, instanceId, pin, recipe, retained };
}

test('stop and resume keep the same staging storage and verify a new deployment on the same pin', async () => {
  const { provider, mock, snapshot, instanceId, pin, recipe, retained } = await applied();
  const originalProduction = snapshot.services.filter(({ environment }) => environment === 'production');
  const originalVolumes = structuredClone(mock.volumes);
  assert.equal(retained.volumes.length, 1);
  assert.deepEqual(await provider.stopRetainedEnvironment(instanceId, pin, recipe, retained), retained);
  assert.deepEqual(await provider.stopRetainedEnvironment(instanceId, pin, recipe, retained), retained);
  const stopped = await provider.readState(instanceId);
  assert.ok(stopped.services.filter(({ environment }) => environment === 'staging').every(({ status }) => status === 'removed'));
  assert.deepEqual(stopped.services.filter(({ environment }) => environment === 'production'), originalProduction);
  assert.deepEqual(mock.volumes, originalVolumes);
  const beforeReview = mock.deploys;
  assert.deepEqual(await provider.reviewRetainedResume(instanceId, pin, recipe, retained, {}), retained);
  assert.equal(mock.deploys, beforeReview, 'the resume review does not start a workload');
  const resumed = await provider.resumeRetainedEnvironment(instanceId, pin, recipe, retained);
  assert.ok(resumed.services.filter(({ environment }) => environment === 'staging').every(({ status }) => status === 'live'));
  const database = retained.workloads.find(({ name }) => name === 'app-db')!;
  assert.notEqual(database.sourceImage, database.image);
  assert.equal(resumed.services.find(({ name }) => name === 'app-db-staging')?.image, database.image);
  assert.deepEqual(resumed.services.filter(({ environment }) => environment === 'production'), originalProduction);
  for (const image of pin.services) {
    const returned = resumed.services.find((row) => row.environment === 'staging' &&
      row.name === physicalServiceName(image.name, 'staging'));
    assert.equal(returned?.deployedDigest, image.digest);
    assert.notEqual(returned?.deploymentId, image.deploymentId);
  }
  assert.deepEqual(mock.volumes, originalVolumes);
  const deploys = mock.deploys;
  await provider.resumeRetainedEnvironment(instanceId, pin, recipe, retained);
  assert.equal(mock.deploys, deploys, 'an interrupted reply can reconcile without a second resume');
});

test('a changed environment, storage mount, or missing binding blocks the reviewed action before writes', async () => {
  const { provider, mock, snapshot, instanceId, pin, recipe, retained } = await applied();
  const volume = mock.volumes.find(({ id }) => id === retained.volumes[0]?.volumeId)!;
  const originalMount = volume.mountPath;
  await assert.rejects(provider.stopRetainedEnvironment(instanceId, pin, recipe, {
    ...retained, environmentId: 'other-environment',
  }), /placement changed/);
  volume.mountPath = '/wrong-mount';
  await assert.rejects(provider.stopRetainedEnvironment(instanceId, pin, recipe, retained), /placement changed/);
  assert.deepEqual((await provider.readState(instanceId)).services, snapshot.services);
  volume.mountPath = originalMount;
  await provider.stopRetainedEnvironment(instanceId, pin, recipe, retained);
  const deploys = mock.deploys;
  await assert.rejects(provider.resumeRetainedEnvironment(instanceId, pin, recipe, retained, {
    api: ['EXPECTED_SHARED_SERVICE_CREDENTIAL'],
  }), /missing required configuration/);
  assert.equal(mock.deploys, deploys);
  volume.pendingDeletion = true;
  await assert.rejects(provider.resumeRetainedEnvironment(instanceId, pin, recipe, retained), /placement changed/);
  assert.equal(mock.deploys, deploys);
});
