import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EnvironmentRemovalCommandSchema, physicalServiceName, RailwayEnvironmentRemovalResultSchema, RailwayEnvironmentRemovalSchema,
  RailwayRetainedPlacementSchema, RetainedLifecycleCommandSchema, samplePlan,
  StateSnapshotSchema, type HostingTarget, type ImageSwitchPin } from '@platfolio/contracts';
import { RailwayMock } from '../../../packages/contracts/test/railway-mock.ts';
import { privateRailwayExecution } from '../../../packages/deployments/src/hosting/private-railway-execution.ts';

test('the spoke restarts a retained release and removes only its reviewed staging resources with the hub unavailable', async () => {
  const railway = new RailwayMock({ settleAfter: 0, allowWorkspaceServiceActions: true });
  const plan = samplePlan({ provider: 'railway', planHash: 'b'.repeat(64) });
  for (const placement of plan.environments) {
    placement.databases = [];
    placement.buckets = [];
    placement.domains = [];
    placement.volumes = [{ name: 'assets', service: 'api', mountPath: '/assets' }];
    placement.services[0]!.secrets = [];
  }
  const environment = plan.environments.find(({ name }) => name === 'staging')!;
  const [service] = environment.services;
  assert.ok(service);
  const image = service.image + '@' + service.digest;
  const alias = 'spoke.example.test/retained/web:1@' + service.digest;
  const artifact = { selection: { platformId: 'fixture.web', descriptorDigest: plan.planHash, version: '1.0.0' },
    images: [image], receiptId: 'app-receipt' };
  const target: HostingTarget = { id: plan.instanceId, teamId: plan.teamId, name: 'retained-app',
    provider: 'railway', workspaceId: 'ws-1', artifact };
  let available = true;
  let retainedLookups = 0;
  let verifiedCopies = 0;
  let hubCalls = 0;
  const hosting = privateRailwayExecution(target.teamId, async () => ({ token: 'fixture', workspaceId: 'ws-1' }), {
    retained: async (_artifact, verify) => {
      retainedLookups += 1;
      if (verify) {
        verifiedCopies += 1;
        if (!available) return;
      }
      return { images: new Map([[image, alias]]),
        credential: async () => ({ username: 'fixture-spoke', password: 'test-only' }) };
    },
    published: async () => { hubCalls += 1; throw new Error('Hub unavailable'); },
  }, railway);
  const app = hosting.bindInstance!(target)!;
  assert.equal((await app.applyPlan(plan)).verified, true);
  assert.equal(verifiedCopies, 1);
  const snapshot = await app.readState(plan.instanceId);
  const observed = snapshot.services.find(({ name }) => name === physicalServiceName(service.name, 'staging'));
  assert.ok(observed?.deploymentId);
  const pin: ImageSwitchPin = { projectId: snapshot.projectExternalId, environment: 'staging', verifiedAt: snapshot.capturedAt,
    planHash: plan.planHash, services: [{ name: service.name, digest: service.digest, deploymentId: observed.deploymentId }] };
  const request = { target, plan: { ...plan, environments: [environment] }, pin };
  const command = RetainedLifecycleCommandSchema.parse({ ...request, mode: 'review_stop' });
  const reviewed = RailwayRetainedPlacementSchema.parse(await hosting.retainedLifecycle(command));
  assert.equal(reviewed.workloads[0]?.image, alias);
  assert.equal(reviewed.volumes.length, 1);
  await assert.rejects(hosting.retainedLifecycle({ ...request, mode: 'stop', saved: reviewed,
    target: { ...target, teamId: 'other-team' } }), { code: 'recovery-placement-changed' });

  const stopped = await hosting.retainedLifecycle({ ...request, mode: 'stop', saved: reviewed });
  assert.deepEqual(stopped, reviewed);
  available = false;
  const deploys = railway.deploys;
  const resume = RetainedLifecycleCommandSchema.parse({ ...request, mode: 'resume', saved: reviewed, bindingVariables: {} });
  await assert.rejects(hosting.retainedLifecycle(resume), { code: 'recovery-image-unavailable' });
  assert.equal(railway.deploys, deploys);
  available = true;
  const resumed = StateSnapshotSchema.parse(await hosting.retainedLifecycle(resume));
  assert.equal(verifiedCopies, 3);
  assert.equal(hubCalls, 0);
  assert.equal(resumed.services.find(({ environment }) => environment === 'staging')?.image, alias);
  assert.deepEqual(resumed.services.filter(({ environment }) => environment === 'production'),
    snapshot.services.filter(({ environment }) => environment === 'production'));
  assert.equal(railway.volumes.find(({ id }) => id === reviewed.volumes[0]?.volumeId)?.mountPath, '/assets');

  const liveService = resumed.services.find(({ environment }) => environment === 'staging');
  assert.ok(liveService?.deploymentId);
  const removalRequest = { ...request, pin: { ...pin, verifiedAt: resumed.capturedAt,
    services: [{ name: service.name, digest: service.digest, deploymentId: liveService.deploymentId }] } };
  const review = RailwayRetainedPlacementSchema.parse(await hosting.retainedLifecycle({ ...removalRequest, mode: 'review_stop' }));
  await hosting.retainedLifecycle({ ...removalRequest, mode: 'stop', saved: review });
  const removal = RailwayEnvironmentRemovalSchema.parse(await hosting.retainedLifecycle(
    EnvironmentRemovalCommandSchema.parse({ ...removalRequest, mode: 'review_remove', stopped: review })));
  const remove = EnvironmentRemovalCommandSchema.parse({ ...removalRequest, mode: 'remove', removal });
  assert.equal(RetainedLifecycleCommandSchema.safeParse(remove).success, false, 'machine ingress does not yet admit removal');
  await assert.rejects(hosting.retainedLifecycle({ ...remove, target: { ...target, teamId: 'other-team' } }),
    { code: 'recovery-placement-changed' });
  const readsBefore = retainedLookups;
  available = false;
  const complete = RailwayEnvironmentRemovalResultSchema.parse(await hosting.retainedLifecycle(remove));
  assert.deepEqual(complete, { projectId: pin.projectId, environmentId: review.environmentId,
    workloadsRemaining: [], volumesRemaining: [], volumesPendingDeletion: [] });
  assert.deepEqual(await hosting.retainedLifecycle(remove), complete);
  assert.equal(retainedLookups, readsBefore, 'the reviewed removal can reconcile without access to retained images');
  assert.equal(hubCalls, 0);
  assert.deepEqual((await app.readState(plan.instanceId)).services, snapshot.services.filter(({ environment }) => environment === 'production'));
  assert.equal(railway.volumes.length, 1);
});
