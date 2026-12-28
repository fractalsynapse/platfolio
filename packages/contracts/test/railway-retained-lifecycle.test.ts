import assert from 'node:assert/strict';
import { test } from 'node:test';
import { physicalServiceName, RailwayInfraProvider, samplePlan } from '../src/index.ts';
import { RailwayAuthorizationDenied } from '../src/railway-transport.ts';
import type { ImageSwitchPin } from '../src/marketplace-release-update.ts';
import { RailwayMock } from './railway-mock.ts';

async function applied(projectName?: string, dedicated = false) {
  const plan = samplePlan();
  if (dedicated) plan.environments = plan.environments.filter(({ name }) => name === 'staging');
  const mock = new RailwayMock({ simulateDatabaseVolume: true });
  const provider = new RailwayInfraProvider({
    credentials: mock, transport: mock, workspaceId: 'ws-1', deployBudget: 20, deployTimeoutMs: 4_000,
    pollIntervalMs: 1, sleep: async () => {},
    ...(projectName ? { project: { instanceId: plan.instanceId, name: projectName } } : {}),
  });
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

test('removal reviews the actual image even when the journal pin is older and the workload crashed', async () => {
  const { provider, mock, instanceId, pin, recipe, retained } = await applied();
  const workload = retained.workloads.find(({ name }) => name === pin.services[0]?.name)!;
  const running = mock.instances.get(retained.environmentId + ':' + workload.serviceId)!;
  const old = running.image;
  const digest = 'sha256:' + 'f'.repeat(64);
  running.image = old.split('@')[0] + '@' + digest;
  running.deployedDigest = digest;
  running.status = 'CRASHED';
  running.deploymentId = 'changed-deployment';
  const graphql = mock.graphql.bind(mock);
  mock.graphql = async call => {
    const result = await graphql(call);
    if (call.operation === 'environment.serviceInstances') {
      const inventory = result as { environment: { serviceInstances: { edges: { node: {
        serviceId: string; activeDeployments: { id: string; status: string }[];
      } }[] } } };
      const instance = inventory.environment.serviceInstances.edges.find(({ node }) => node.serviceId === workload.serviceId);
      if (instance && running.status === 'CRASHED') {
        instance.node.activeDeployments = [{ id: running.deploymentId!, status: 'CRASHED' }];
      }
    }
    return result as never;
  };
  await assert.rejects(provider.reviewRetainedEnvironment(instanceId, pin, recipe), /placement changed/);
  const removal = await provider.reviewEnvironmentRemoval(instanceId, pin, recipe);
  assert.equal(removal.placement.workloads.find(({ serviceId }) => serviceId === workload.serviceId)?.image, running.image);
  assert.equal(removal.placement.workloads.find(({ serviceId }) => serviceId === workload.serviceId)?.deploymentId, running.deploymentId);

  running.deploymentId = 'changed-after-review';
  running.status = 'SUCCESS';
  await assert.rejects(provider.removeAppEnvironment(instanceId, pin, removal), /removal scope changed/);
  assert.equal(mock.volumes.some(({ pendingDeletion }) => pendingDeletion), false);

  running.deploymentId = 'changed-deployment';
  running.status = 'CRASHED';
  const result = await provider.removeAppEnvironment(instanceId, pin, removal);
  assert.deepEqual(result.volumesRemaining, []);
});

test('scoped removal waits for scheduled storage deletion and reconciles an interrupted Railway reply', async () => {
  const { provider, mock, snapshot, instanceId, pin, recipe, retained } = await applied();
  const production = snapshot.services.filter(({ environment }) => environment === 'production');
  const plan = await provider.reviewEnvironmentRemoval(instanceId, pin, recipe);
  assert.deepEqual(plan.placement, retained);
  const [disk] = retained.volumes;
  assert.ok(disk);
  let requests = 0;
  const request = mock.graphql.bind(mock);
  mock.graphql = async (call) => {
    if (call.operation === 'volumeDelete') {
      assert.equal(call.variables?.volumeId, disk.volumeId);
      requests++;
      const volume = mock.volumes.find(({ id }) => id === disk.volumeId)!;
      volume.pendingDeletion = true;
      throw new Error('Railway scheduled deletion, but the response was lost');
    }
    return request(call) as never;
  };
  const pending = await provider.removeAppEnvironment(instanceId, pin, plan);
  assert.deepEqual(pending.volumesPendingDeletion, [disk.volumeId]);
  assert.equal(pending.workloadsRemaining.length, 1, 'the database keeps its placement while its volume is scheduled');
  assert.deepEqual(await provider.removeAppEnvironment(instanceId, pin, plan), pending);
  assert.equal(requests, 1, 'retry verifies pending deletion without scheduling it again');
  mock.volumes = mock.volumes.filter(({ id }) => id !== disk.volumeId);
  const complete = await provider.removeAppEnvironment(instanceId, pin, plan);
  assert.deepEqual(complete, { projectId: pin.projectId, environmentId: retained.environmentId,
    volumesRemaining: [], volumesPendingDeletion: [], workloadsRemaining: [] });
  assert.deepEqual(await provider.removeAppEnvironment(instanceId, pin, plan), complete);
  const final = await provider.readState(instanceId);
  assert.deepEqual(final.services, production);
  assert.equal(mock.projects.size, 1);
  assert.equal(mock.volumes.length, 1);
  assert.notEqual(mock.volumes[0]!.environmentId, retained.environmentId);
});

test('scoped removal replays after stopping exposes an older failed deployment', async () => {
  const { provider, mock, instanceId, pin, recipe, retained } = await applied();
  const plan = await provider.reviewEnvironmentRemoval(instanceId, pin, recipe);
  const workload = retained.workloads.find(row => row.name === pin.services[0]?.name)!;
  const service = mock.instances.get(retained.environmentId + ':' + workload.serviceId)!;
  const request = mock.graphql.bind(mock);
  mock.graphql = async call => {
    const result = await request(call);
    if (call.operation === 'deploymentRemove' && call.variables?.id === workload.deploymentId) {
      service.deploymentId = 'historical-failed';
      service.status = 'FAILED';
      delete service.deployedDigest;
    }
    return result as never;
  };
  const result = await provider.removeAppEnvironment(instanceId, pin, plan);
  assert.deepEqual(result.volumesRemaining, []);
  assert.deepEqual(await provider.removeAppEnvironment(instanceId, pin, plan), result);
});

test('saved removal verifies an absent project through the original authorized workspace', async () => {
  const { provider, mock, instanceId, pin, recipe } = await applied('reviewed-app');
  const plan = await provider.reviewEnvironmentRemoval(instanceId, pin, recipe);
  const project = mock.projects.get(pin.projectId)!;
  project.name = 'renamed-app';
  await assert.rejects(provider.removeAppEnvironment(instanceId, pin, plan), /Railway project or environment changed/);
  assert.equal(mock.volumes.some(({ pendingDeletion }) => pendingDeletion), false);

  mock.projects.delete(pin.projectId);
  const request = mock.graphql.bind(mock);
  mock.graphql = async call => {
    assert.equal(call.query.startsWith('mutation'), false);
    if (call.operation === 'project') throw new RailwayAuthorizationDenied('project');
    return request(call) as never;
  };
  const confirmed = await provider.removeAppEnvironment(instanceId, pin, plan);
  assert.deepEqual(confirmed, { projectId: pin.projectId, environmentId: plan.placement.environmentId,
    workloadsRemaining: [], volumesRemaining: [], volumesPendingDeletion: [] });

  mock.graphql = async () => { throw new RailwayAuthorizationDenied('projects'); };
  await assert.rejects(provider.removeAppEnvironment(instanceId, pin, plan), RailwayAuthorizationDenied);
});

test('dedicated project removal requires matching confirmation and verifies absence after a lost reply', async () => {
  const { provider, mock, instanceId, pin, recipe } = await applied('reviewed-app', true);
  const plan = await provider.reviewEnvironmentRemoval(instanceId, pin, recipe);
  const request = mock.graphql.bind(mock);
  let deletes = 0;
  mock.graphql = async (call) => {
    if (call.operation === 'volumeDelete') {
      mock.volumes.find(({ id }) => id === call.variables?.volumeId)!.pendingDeletion = true;
      return { volumeDelete: true } as never;
    }
    const result = await request(call);
    if (call.operation === 'projectScheduleDeleteForce') {
      deletes++;
      throw new Error('Railway deleted the project before the response was lost');
    }
    return result as never;
  };
  const pending = await provider.removeAppEnvironment(instanceId, pin, plan, undefined);
  assert.deepEqual(pending.projectRemoval, { name: 'reviewed-app' });
  assert.equal(pending.volumesPendingDeletion.length, 1);
  assert.equal(deletes, 0);
  await assert.rejects(provider.removeAppEnvironment(instanceId, pin, plan, 'other-app'), /project removal scope changed/);
  const siblingId = 'additional-environment';
  mock.environments.set(siblingId, { id: siblingId, projectId: pin.projectId, name: 'production' });
  await assert.rejects(provider.removeAppEnvironment(instanceId, pin, plan, 'reviewed-app'), /project removal scope changed/);
  assert.equal(deletes, 0);
  mock.environments.delete(siblingId);
  mock.buckets.set('unreviewed-bucket', { id: 'unreviewed-bucket', name: 'extra-data', projectId: pin.projectId });
  await assert.rejects(provider.removeAppEnvironment(instanceId, pin, plan, 'reviewed-app'), /project removal scope changed/);
  assert.equal(deletes, 0);
  mock.buckets.delete('unreviewed-bucket');
  const completed = await provider.removeAppEnvironment(instanceId, pin, plan, 'reviewed-app');
  assert.deepEqual(completed, { projectId: pin.projectId, environmentId: plan.placement.environmentId,
    workloadsRemaining: [], volumesRemaining: [], volumesPendingDeletion: [] });
  assert.deepEqual(await provider.removeAppEnvironment(instanceId, pin, plan, 'reviewed-app'), completed);
  assert.equal(deletes, 1);
  assert.equal(mock.operations.filter((operation) => operation === 'projectScheduleDelete:workspace').length, 1);
});

test('scoped removal refuses a sibling attachment, an unplaced disk, or missing provider inventory', async () => {
  const { provider, mock, snapshot, instanceId, pin, recipe, retained } = await applied();
  const plan = await provider.reviewEnvironmentRemoval(instanceId, pin, recipe);
  const [disk] = retained.volumes;
  const volume = mock.volumes.find(({ id }) => id === disk?.volumeId)!;
  const sibling = mock.volumes.find(({ environmentId }) => environmentId !== retained.environmentId)!;
  volume.environmentId = sibling.environmentId;
  await assert.rejects(provider.removeAppEnvironment(instanceId, pin, plan), /removal scope changed/);
  volume.environmentId = 'unlisted-environment';
  await assert.rejects(provider.removeAppEnvironment(instanceId, pin, plan), /removal scope changed/);
  volume.environmentId = retained.environmentId;
  const request = mock.graphql.bind(mock);
  mock.graphql = async (call) => call.operation === 'environment.serviceInstances' &&
    call.variables?.environmentId === retained.environmentId
    ? { environment: null } as never : request(call) as never;
  await assert.rejects(provider.removeAppEnvironment(instanceId, pin, plan), /inventory is incomplete/);
  mock.graphql = async (call) => {
    const result = await request<{ project: { environments: { pageInfo: { hasNextPage: boolean } } } }>(call);
    if (call.operation === 'project.environments') result.project.environments.pageInfo.hasNextPage = true;
    return result as never;
  };
  await assert.rejects(provider.removeAppEnvironment(instanceId, pin, plan), /environment inventory is incomplete/);
  mock.graphql = async (call) => call.operation === 'project.volumes'
    ? { project: { volumes: { edges: [] } } } as never : request(call) as never;
  await assert.rejects(provider.removeAppEnvironment(instanceId, pin, plan), /volume inventory is incomplete/);
  mock.graphql = request;
  assert.deepEqual((await provider.readState(instanceId)).services, snapshot.services);
  assert.equal(mock.volumes.length, 2);
});

test('scoped removal stops a replacement after Railway detaches the reviewed pending disk', async () => {
  const { provider, mock, snapshot, instanceId, pin, recipe, retained } = await applied();
  const production = snapshot.services.filter(({ environment }) => environment === 'production');
  const plan = await provider.reviewEnvironmentRemoval(instanceId, pin, recipe);
  const disk = retained.volumes[0]!;
  const originalVolume = mock.volumes.find(({ id }) => id === disk.volumeId)!;
  const instanceKey = retained.environmentId + ':' + disk.serviceId;
  const instance = mock.instances.get(instanceKey)!;
  const replacement = 'railway-volume-detach-replacement';
  const originalDeployment = instance.deploymentId;
  const originalImage = instance.image;
  const originalDigest = instance.deployedDigest;
  instance.deploymentId = replacement;
  await assert.rejects(provider.removeAppEnvironment(instanceId, pin, plan), /removal scope changed/);
  assert.equal(instance.status, 'SUCCESS');
  assert.ok(originalDeployment);
  instance.deploymentId = originalDeployment;
  const request = mock.graphql.bind(mock);
  const stopped: unknown[] = [];
  mock.graphql = async (call) => {
    if (call.operation === 'deploymentRemove') stopped.push(call.variables?.id);
    if (call.operation === 'volumeDelete') {
      assert.equal(call.variables?.volumeId, disk.volumeId);
      assert.equal(instance.status, 'REMOVED');
      originalVolume.pendingDeletion = true;
      originalVolume.serviceId = '';
      instance.deploymentId = replacement;
      instance.deployedDigest = 'sha256:' + 'e'.repeat(64);
      instance.status = 'SUCCESS';
      return { volumeDelete: true } as never;
    }
    const result = await request<{ environment: { volumeInstances: { edges: { node: { volumeId: string } }[] } } }>(call);
    if (call.operation === 'environment.volumeInstances' && originalVolume.pendingDeletion) {
      const page = result.environment.volumeInstances;
      page.edges = page.edges.filter(({ node }) => node.volumeId !== disk.volumeId);
    }
    return result as never;
  };
  await assert.rejects(provider.removeAppEnvironment(instanceId, pin, plan), /removal scope changed/);
  assert.equal(instance.status, 'SUCCESS', 'a replacement on an unexpected digest still requires review');
  assert.ok(!stopped.includes(replacement));
  instance.deployedDigest = originalDigest;
  const pending = await provider.removeAppEnvironment(instanceId, pin, plan);
  assert.deepEqual(pending.volumesPendingDeletion, [disk.volumeId]);
  assert.ok(stopped.includes(replacement));
  assert.equal(instance.status, 'REMOVED');
  assert.equal(instance.image, originalImage);
  assert.deepEqual(await provider.removeAppEnvironment(instanceId, pin, plan), pending);
  mock.volumes = mock.volumes.filter(({ id }) => id !== disk.volumeId);
  const complete = await provider.removeAppEnvironment(instanceId, pin, plan);
  assert.deepEqual(complete, { projectId: pin.projectId, environmentId: retained.environmentId,
    workloadsRemaining: [], volumesRemaining: [], volumesPendingDeletion: [] });
  assert.deepEqual((await provider.readState(instanceId)).services, production);
  assert.equal(mock.volumes.length, 1);
  assert.notEqual(mock.volumes[0]!.environmentId, retained.environmentId);
});
