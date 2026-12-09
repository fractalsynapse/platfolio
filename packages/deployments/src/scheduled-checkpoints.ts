import { createHash } from 'node:crypto';
import type { ScheduledAppBackupInventory, Store } from '@platfolio/contracts';
import type { AppCheckpointAddress } from '../../contracts/src/app-checkpoint-journal.ts';

type Volume = ScheduledAppBackupInventory['volumes'][number];
type Evidence = Volume['backups'][number];
export function availableScheduledBackups(volume: Volume, verifiedAt: string, now: number) {
  const schedules = new Set(volume.schedules.map(({ id }) => id));
  return volume.backups.filter(({ scheduleId, createdAt, expiresAt }) => schedules.has(scheduleId) &&
    expiresAt && Date.parse(expiresAt) > now && Date.parse(createdAt) <= now && Date.parse(createdAt) >= Date.parse(verifiedAt))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export async function recordScheduledBackup(journal: Store['appCheckpoints'], scope: AppCheckpointAddress, actorId: string,
  deploymentId: string, inventory: ScheduledAppBackupInventory, volume: Volume, observed: Evidence, now: number) {
  const { backups: _backups, schedules: _schedules, ...placement } = volume;
  const { scheduleId: _schedule, ...backup } = observed;
  const { projectId, environmentId } = inventory;
  const requestDigest = createHash('sha256').update(JSON.stringify([scope, projectId, environmentId, placement.volumeInstanceId, backup.id])).digest('hex');
  // The provider capture stays the same restore point after an ownership change.
  const id = [requestDigest.slice(0, 8), requestDigest.slice(8, 12), '5' + requestDigest.slice(13, 16),
    '8' + requestDigest.slice(17, 20), requestDigest.slice(20, 32)].join('-');
  const key = 'schedule-' + requestDigest;
  const time = new Date(now).toISOString();
  const established = await journal.read(id);
  if (established) return established.deploymentId === deploymentId;
  // A provider-scheduled backup proves one attachment. The running application's data probe cannot
  // be used as historical proof of the contents of a snapshot that the provider made independently.
  const saved = await journal.reserve({ ...scope, id, actorId, deploymentId, requestKey: key, requestDigest,
    scopes: [placement.scope], createdAt: new Date(Date.parse(backup.createdAt)).toISOString(), updatedAt: time, revision: 0,
    nextCheckAt: time, expiresAt: time, state: 'succeeded', prepared: { environmentId, volumes: [placement] },
    result: { projectId, environmentId, volumes: [{ ...placement, backup }] } });
  return saved?.deploymentId === deploymentId;
}
