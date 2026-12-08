import { BackupScheduleSchema, type AppBackupPlacement, type BackupScheduleKind } from './app-recovery.ts';
import { MarketplaceRecoveryBackupSchema } from './marketplace-recovery.ts';
import type { RailwayCredential, RailwayTransport } from './railway-transport.ts';

type Connection = { transport: RailwayTransport; credential: RailwayCredential };

async function namedBackups({ transport, credential }: Connection, volumeInstanceId: string) {
  const { volumeInstanceBackupList } = await transport.graphql<{
    volumeInstanceBackupList: { id: string; name: string | null; createdAt: string; expiresAt: string | null; scheduleId?: string | null }[];
  }>({
    operation: 'volumeInstanceBackupList', credential,
    query: 'query ($volumeInstanceId: String!) { volumeInstanceBackupList(volumeInstanceId: $volumeInstanceId) { id name createdAt expiresAt scheduleId } }',
    variables: { volumeInstanceId },
  });
  return volumeInstanceBackupList.map(({ name, id, createdAt, expiresAt, scheduleId }) => ({
    ...(scheduleId ? { scheduleId } : {}),
    name, ...MarketplaceRecoveryBackupSchema.parse({ id, createdAt, ...(expiresAt ? { expiresAt } : {}) }),
  }));
}

export async function railwayVolumeBackups(connection: Connection, volumeInstanceId: string) {
  return (await namedBackups(connection, volumeInstanceId))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 50).map(({ name: _name, scheduleId: _scheduleId, ...backup }) => backup);
}

export async function railwayScheduledBackups(connection: Connection, volumeInstanceId: string) {
  return (await namedBackups(connection, volumeInstanceId))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .flatMap(({ name: _name, scheduleId, ...backup }) => scheduleId ? [{ ...backup, scheduleId }] : []).slice(0, 50);
}

export async function railwayBackupSchedules({ transport, credential }: Connection, volumeInstanceId: string) {
  const { volumeInstanceBackupScheduleList } = await transport.graphql<{
    volumeInstanceBackupScheduleList: { id: string; kind: string; retentionSeconds: number | null }[];
  }>({
    operation: 'volumeInstanceBackupScheduleList', credential,
    query: 'query ($volumeInstanceId: String!) { volumeInstanceBackupScheduleList(volumeInstanceId: $volumeInstanceId) { id kind retentionSeconds } }',
    variables: { volumeInstanceId },
  });
  return BackupScheduleSchema.array().max(10).parse(volumeInstanceBackupScheduleList.map(({ id, kind, retentionSeconds }) =>
    ({ id, kind, ...(retentionSeconds === null ? {} : { retentionSeconds }) })));
}

export async function reconcileRailwayBackupSchedule(connection: Connection, volumeInstanceId: string, kind: BackupScheduleKind, removeId?: string) {
  const schedules = await railwayBackupSchedules(connection, volumeInstanceId);
  const current = schedules.find((entry) => entry.kind === kind);
  if (removeId ? current?.id !== removeId : current) return { schedules };
  const { transport, credential } = connection;
  const kinds = removeId ? schedules.filter(({ id }) => id !== removeId).map((entry) => entry.kind)
    : [...schedules.map((entry) => entry.kind), kind];
  const updated = await transport.graphql<{ volumeInstanceBackupScheduleUpdate: boolean }>({
    operation: 'volumeInstanceBackupScheduleUpdate', credential,
    query: 'mutation ($volumeInstanceId: String!, $kinds: [VolumeInstanceBackupScheduleKind!]!) { volumeInstanceBackupScheduleUpdate(volumeInstanceId: $volumeInstanceId, kinds: $kinds) }',
    variables: { volumeInstanceId, kinds },
  }).catch(() => undefined); // Read back even when transport loses the mutation response.
  const observed = await railwayBackupSchedules(connection, volumeInstanceId);
  const createdId = !removeId && updated?.volumeInstanceBackupScheduleUpdate === true
    ? observed.find((entry) => entry.kind === kind)?.id : undefined;
  return { schedules: observed, ...(createdId ? { createdId } : {}) };
}

export async function railwayCheckpointBackup(connection: Connection, volume: AppBackupPlacement,
  checkpoint: { id: string; mode: 'submit' | 'verify' }) {
  const { volumeInstanceId } = volume;
  const name = 'platfolio-checkpoint-' + checkpoint.id;
  async function read() {
    const list = (await namedBackups(connection, volumeInstanceId)).filter((entry) => entry.name === name);
    if (list.length > 1) throw new Error('Railway returned duplicate checkpoint names');
    const row = list[0];
    if (!row || (row.expiresAt && Date.parse(row.expiresAt) <= Date.now())) return;
    const { name: _name, scheduleId: _scheduleId, ...backup } = row;
    return backup;
  }
  const existing = await read();
  if (existing || checkpoint.mode === 'verify') return existing;
  await connection.transport.graphql({
    operation: 'volumeInstanceBackupCreate', credential: connection.credential,
    query: 'mutation ($volumeInstanceId: String!, $name: String!) { volumeInstanceBackupCreate(volumeInstanceId: $volumeInstanceId, name: $name) { workflowId } }',
    variables: { volumeInstanceId, name },
  }).catch(() => undefined); // A timeout can follow acceptance. Leave a missing backup pending.
  return read();
}
