import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { AppBackupInventorySchema, AppCheckpointResultSchema, BackupScheduleResultSchema, PreparedAppCheckpointSchema, ScheduledAppBackupInventorySchema,
  physicalServiceName, samplePlan, type HostingTarget, type ImageSwitchPin } from '@platfolio/contracts';
import { RailwayMock } from '../../../packages/contracts/test/railway-mock.ts';
import { privateRailwayExecution } from '../../../packages/deployments/src/hosting/private-railway-execution.ts';

test('checkpoint uses only the pinned environment and reconciles the provider response by its stable name', async () => {
  const railway = new RailwayMock({ settleAfter: 0, allowWorkspaceServiceActions: true, simulateScheduledBackup: true });
  const plan = samplePlan({ provider: 'railway', planHash: 'a'.repeat(64) });
  for (const placement of plan.environments) {
    placement.databases = [];
    placement.buckets = [];
    placement.domains = [];
    placement.volumes = [{ name: 'assets', service: placement.services[0]!.name, mountPath: '/assets' }];
    placement.services[0]!.secrets = [];
  }
  const service = plan.environments[0]!.services[0]!;
  const image = service.image + '@' + service.digest;
  const artifact = { selection: { platformId: 'fixture.web', descriptorDigest: plan.planHash, version: '1.0.0' },
    images: [image], receiptId: 'app-receipt' };
  const target: HostingTarget = { id: plan.instanceId, teamId: plan.teamId, name: 'app-checkpoint', provider: 'railway', workspaceId: 'ws-1', artifact };
  let available = true;
  const hosting = privateRailwayExecution(target.teamId, async () => ({ token: 'fixture', workspaceId: 'ws-1' }), {
    retained: async () => available ? { images: new Map([[image, image.replace(service.image, 'spoke.example.test/retained/web:1')]]),
      credential: async () => ({ username: 'fixture-spoke', password: 'test-only' }) } : undefined,
    published: async () => assert.fail('Checkpoint must not read the hub registry'),
  }, railway);
  const app = hosting.bindInstance!(target)!;
  assert.equal((await app.applyPlan(plan)).verified, true);
  const snapshot = await app.readState(plan.instanceId);
  const observed = snapshot.services.find(({ name }) => name === physicalServiceName(service.name, 'production'))!;
  const pin: ImageSwitchPin = { projectId: snapshot.projectExternalId, environment: 'production', verifiedAt: snapshot.capturedAt,
    planHash: plan.planHash, services: [{ name: service.name, digest: service.digest, deploymentId: observed.deploymentId! }] };
  const request = { target, plan: { ...plan, environments: [plan.environments[0]!] }, pin };
  const { volumes: [planned], uncovered } = PreparedAppCheckpointSchema.parse(await hosting.backups({ ...request, mode: 'prepare' }));
  assert.ok(planned);
  assert.deepEqual(uncovered, []);
  const { schedules: _schedules, ...volume } = planned;
  assert.equal(volume.scope, 'api.assets');
  const production = [...railway.environments.values()].find(({ name }) => name === 'production')!;
  assert.ok(railway.volumes.some(({ id, environmentId }) => id === volume.volumeId && environmentId === production.id));
  const staging = railway.volumes.find(({ id }) => id !== volume.volumeId)!;
  const command = { ...request, mode: 'checkpoint' as const,
    checkpoint: { id: randomUUID(), environmentId: production.id, mode: 'submit' as const, volumes: [volume] } };
  await assert.rejects(hosting.backups({ ...command, checkpoint: { ...command.checkpoint, environmentId: 'obsolete-railway-environment' } }),
    { code: 'recovery-placement-changed' });
  await assert.rejects(hosting.backups({ ...command, checkpoint: { ...command.checkpoint, volumes: [
    { ...volume, volumeId: staging.id, volumeInstanceId: 'attachment-' + staging.id },
  ] } }), { code: 'recovery-placement-changed' });
  available = false;
  await assert.rejects(hosting.backups(command), { code: 'recovery-image-unavailable' });
  assert.equal(railway.volumeBackups.size, 0);
  available = true;
  const dispatch = railway.graphql.bind(railway);
  railway.graphql = async (input) => {
    const response = await dispatch(input);
    if (input.operation === 'volumeInstanceBackupCreate') throw new Error('Transport lost the response after creating the backup');
    return response as never;
  };
  const captured = AppCheckpointResultSchema.parse(await hosting.backups(command));
  assert.ok(captured.volumes[0]?.backup);
  const repeat = await hosting.backups({ ...command, checkpoint: { ...command.checkpoint, mode: 'verify' } });
  assert.deepEqual(repeat, captured);
  assert.equal(railway.volumeBackups.get(volume.volumeInstanceId)?.length, 1);
  assert.equal(railway.volumeBackups.size, 1);

  railway.backupSchedules.set(volume.volumeInstanceId, [{ id: 'managed-by-owner', kind: 'WEEKLY', retentionSeconds: 27 * 86_400 }]);
  const set = { ...request, mode: 'schedule' as const, volume, kind: 'DAILY' as const };
  const scheduled = BackupScheduleResultSchema.parse(await hosting.backups(set));
  assert.ok(scheduled.createdId);
  const inventory = AppBackupInventorySchema.parse(await hosting.backups({ ...request, mode: 'inventory' }));
  assert.deepEqual(inventory.volumes[0]?.schedules.map(({ kind }) => kind), ['WEEKLY', 'DAILY']);
  assert.equal(inventory.volumes[0]?.schedules[0]?.id, 'managed-by-owner');
  assert.equal(railway.backupSchedules.size, 1);
  assert.equal(BackupScheduleResultSchema.parse(await hosting.backups(set)).createdId, undefined);
  const history = ScheduledAppBackupInventorySchema.parse(await hosting.backups({ ...request, mode: 'scheduled' }));
  assert.deepEqual(history.volumes[0]?.backups.map(({ scheduleId }) => scheduleId), [scheduled.createdId]);
  await hosting.backups({ ...set, removeId: 'different-schedule' });
  assert.equal(railway.backupSchedules.get(volume.volumeInstanceId)?.length, 2);
  await hosting.backups({ ...set, removeId: scheduled.createdId });
  assert.deepEqual(railway.backupSchedules.get(volume.volumeInstanceId)?.map(({ id }) => id), ['managed-by-owner']);
  assert.equal(railway.volumeBackups.get(volume.volumeInstanceId)?.length, 2);
});
