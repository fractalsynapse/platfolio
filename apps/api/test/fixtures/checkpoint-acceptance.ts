import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { Client } from '@modelcontextprotocol/client';
import type { BackupSchedule, CustomerHostingCommand } from '@platfolio/contracts';
import type { createProductClient } from '@platfolio/ui/sdk';

export function checkpointWorker() {
  let writes = 0;
  const volume = { scope: 'web.assets', volumeId: 'saved-volume', volumeInstanceId: 'volume-attachment', serviceId: 'railway-web', mountPath: '/assets' };
  const backup = { id: 'verified-backup', createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 86_400_000).toISOString() };
  let submitted: string | undefined;
  const schedule = { id: 'platfolio-native-daily', kind: 'DAILY', retentionSeconds: 6 * 86_400 } as const;
  const external = { id: 'external-monthly', kind: 'MONTHLY', retentionSeconds: 89 * 86_400 } as const;
  let productionSchedules: BackupSchedule[] = [external];
  let scheduleWrites = 0;
  let captured: string | undefined;
  return {
    writes: () => writes,
    scheduleWrites: () => scheduleWrites,
    schedules: () => productionSchedules,
    reply(command: CustomerHostingCommand) {
      if (command.action !== 'hosting-app-backups') return;
      const { body } = command;
      if (!body.target.build) return;
      if (body.mode === 'inventory' || body.mode === 'schedule' || body.mode === 'scheduled') {
        const scope = { projectId: body.pin.projectId, environmentId: 'source-' + body.pin.environment };
        if (body.pin.environment === 'staging') return Response.json({ ...scope, volumes: [], uncovered: [] });
        if (body.mode === 'schedule') {
          assert.deepEqual(body.volume, volume);
          assert.equal(body.kind, 'DAILY');
          scheduleWrites++;
          if (body.removeId) {
            assert.equal(body.removeId, schedule.id);
            productionSchedules = [external];
            return Response.json({ schedules: productionSchedules });
          }
          captured = new Date().toISOString();
          productionSchedules = [external, schedule];
          return Response.json({ schedules: productionSchedules, createdId: schedule.id });
        }
        return Response.json({ ...scope, uncovered: [], volumes: [{ ...volume, schedules: productionSchedules,
          ...(body.mode === 'scheduled' ? { backups: captured ? [{ id: 'scheduled-capture', scheduleId: schedule.id,
            createdAt: captured, expiresAt: new Date(Date.parse(captured) + 6 * 86_400_000).toISOString() }] : [] } : {}) }] });
      }
      assert.equal(body.pin.environment, 'production');
      assert.equal(body.plan.environments[0]?.name, 'production');
      assert.equal(body.target.build?.environment, 'staging');
      const scope = { projectId: body.pin.projectId, environmentId: 'source-production' };
      if (body.mode === 'prepare') return Response.json({ ...scope, volumes: [{ ...volume, schedules: [] }], uncovered: [] });
      assert.equal(body.mode, 'checkpoint');
      assert.deepEqual(body.checkpoint.volumes, [volume]);
      assert.equal(body.checkpoint.environmentId, scope.environmentId);
      if (body.checkpoint.mode === 'submit') {
        submitted = body.checkpoint.id;
        writes++;
        throw new Error('The provider accepted the backup before this call lost its response');
      }
      assert.equal(body.checkpoint.id, submitted);
      return Response.json({ ...scope, volumes: [{ ...volume, backup }] });
    },
  };
}

export async function verifyCheckpoint(input: { client: () => ReturnType<typeof createProductClient>;
  mcp: Client; auth: (subject: string) => { Authorization: string }; teamId: string; appId: string; worker: ReturnType<typeof checkpointWorker> }) {
  const { client, mcp, auth, teamId, appId, worker } = input;
  const path = { teamId, appId, environment: 'production' };
  const header = { 'Idempotency-Key': randomUUID() };
  const headers = auth('draft-owner');
  const prepare = (dataScopes: string[], credentials = headers) => client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/restore-points',
    { headers: credentials, params: { path, header }, body: { dataScopes } });
  assert.equal((await prepare([], auth('outside-team'))).response.status, 404);
  const [first, repeated] = await Promise.all([prepare([]), prepare([])]);
  assert.equal(first.response.status, 202, JSON.stringify(first.error));
  assert.ok(first.data);
  assert.equal(first.data.id, repeated.data?.id);
  assert.equal((await prepare(['other-volume'])).response.status, 409);
  const id = first.data.id;
  let state;
  for (let attempt = 0; attempt < 110; attempt++) {
    const result = await client().GET('/operations/{operationId}', { headers, params: { path: { operationId: id } } });
    assert.equal(result.response.status, 202, JSON.stringify(result.error));
    state = result.data?.state;
    if (state === 'succeeded' || state === 'failed') break;
    await delay(100);
  }
  assert.equal(state, 'succeeded');
  assert.equal(worker.writes(), 1);
  const points = await client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/restore-points', { headers, params: { path } });
  const { items } = points.data!;
  assert.ok(items[0]?.pin);
  assert.equal(items[0].id, id);
  assert.equal(items[0].status, 'verified');
  assert.deepEqual(items[0].dataScopes, ['web.assets']);
  assert.ok(!JSON.stringify(points.data).includes('volume-attachment'));
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_list_restore_points', arguments: path })).structuredContent,
    { ok: true, result: points.data });
  const detail = (environment: string, credentials = headers) =>
    client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/restore-points/{restorePointId}',
      { headers: credentials, params: { path: { ...path, environment, restorePointId: id } } });
  assert.deepEqual((await detail(path.environment)).data, items[0]);
  assert.equal((await detail('staging')).response.status, 404);
  assert.equal((await detail(path.environment, auth('outside-team'))).response.status, 404);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_restore_point', arguments: { ...path, restorePointId: id } })).structuredContent,
    { ok: true, result: items[0] });
  await verifyTeamBackupPolicy(input);
}

async function verifyTeamBackupPolicy({ client, mcp, auth, teamId, appId, worker }: Parameters<typeof verifyCheckpoint>[0]) {
  const headers = auth('draft-owner');
  const path = { teamId };
  const read = (credentials = headers) => client().GET('/teams/{teamId}/backups', { headers: credentials, params: { path } });
  const save = (revision: string, key: string, retentionDays: number, enabled = true, credentials = headers) =>
    client().PUT('/teams/{teamId}/backups/policy', { headers: credentials,
      params: { path, header: { 'If-Match': revision, 'Idempotency-Key': key } },
      body: { enabled, retentionDays, cadenceMinutes: 1440, coverage: [appId] } });
  async function finish(id: string) {
    for (let i = 0; i < 100; i++) {
      const result = await client().GET('/operations/{operationId}', { headers, params: { path: { operationId: id } } });
      assert.equal(result.response.status, 202, JSON.stringify(result.error));
      if (result.data?.state === 'succeeded') return;
      await delay(100);
    }
    assert.fail('Backup verification did not finish');
  }
  const baseline = await read();
  assert.equal(baseline.response.status, 200, JSON.stringify(baseline.error));
  assert.equal((await read(auth('outside-team'))).response.status, 404);
  const firstRevision = baseline.response.headers.get('ETag')!;
  const key = randomUUID();
  assert.equal((await save(firstRevision, key, 30, true, auth('outside-team'))).response.status, 404);
  const pending = await save(firstRevision, key, 30);
  assert.equal(pending.response.status, 202, JSON.stringify(pending.error));
  assert.ok(pending.data);
  await finish(pending.data.id);
  assert.equal((await save(firstRevision, key, 30)).data?.id, pending.data.id);
  assert.equal((await save(firstRevision, key, 6)).response.status, 409);
  assert.equal((await save(firstRevision, randomUUID(), 6)).response.status, 412);
  const gap = await read();
  assert.deepEqual(gap.data?.coverage, []);
  assert.ok(gap.data?.gaps.some(({ message }) => message.includes('requested cadence and retention')));
  assert.equal(worker.scheduleWrites(), 0);
  const valid = await save(gap.response.headers.get('ETag')!, randomUUID(), 6);
  assert.equal(valid.response.status, 202, JSON.stringify(valid.error));
  await finish(valid.data!.id);
  const verified = await read();
  assert.ok(verified.data?.coverage.some((item) => item.endsWith('production · web.assets')));
  assert.ok(verified.data?.lastVerifiedAt);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_backup_status', arguments: path })).structuredContent,
    { ok: true, result: verified.data });
  const points = () => client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/restore-points',
    { headers, params: { path: { teamId, appId, environment: 'production' } } });
  const recovered = (await points()).data?.items ?? [];
  assert.equal(recovered.length, 2);
  assert.ok(recovered.some(({ capturedAt, status }) => status === 'verified' && capturedAt === verified.data?.lastVerifiedAt));
  const disabled = await save(verified.response.headers.get('ETag')!, randomUUID(), 6, false);
  assert.equal(disabled.response.status, 202, JSON.stringify(disabled.error));
  await finish(disabled.data!.id);
  assert.equal(worker.scheduleWrites(), 2);
  assert.deepEqual(worker.schedules().map(({ id }) => id), ['external-monthly']);
  assert.deepEqual((await points()).data?.items, recovered);
}
