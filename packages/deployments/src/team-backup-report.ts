import { isDeepStrictEqual } from 'node:util';
import { AppBackupInventorySchema, BackupScheduleResultSchema, nativeBackupSchedules, ScheduledAppBackupInventorySchema,
  type AppBackupInventory, type AppBackupPlacement, type BackupSchedule, type Store } from '@platfolio/contracts';
import type { AppCheckpointAddress } from '../../contracts/src/app-checkpoint-journal.ts';
import type { ManagedBackupSchedule, TeamBackupPolicyChange, TeamBackupPolicyReport } from '../../contracts/src/team-backup-policy.ts';
import type { AppBackupWorker } from './app-checkpoints.ts';
import { checkpointSubject } from './checkpoint-subject.ts';
import type { ReadConnection } from './deployment-reviews.ts';
import { availableScheduledBackups, recordScheduledBackup } from './scheduled-checkpoints.ts';

type ReadStore = Parameters<typeof checkpointSubject>[0] & Pick<Store, 'appCheckpoints' | 'listAppDrafts' | 'listAppEnvironments' | 'withAppDeploymentExecution'>;
type Volume = AppBackupInventory['volumes'][number];
type Subject = Exclude<Awaited<ReturnType<typeof checkpointSubject>>, { reason: string }>;
type Report = TeamBackupPolicyReport;
type Gap = Report['gaps'][number];
const time = (value: number) => new Date(value).toISOString();
const defaultGap = (message: string, resource?: string, code: Gap['code'] = 'precondition_failed') =>
  ({ code, message, ...(resource ? { resource } : {}) });
const isAttachment = (saved: ManagedBackupSchedule, volume: AppBackupPlacement) => isDeepStrictEqual(saved.volume, volume);

function meetsPolicy({ kind, retentionSeconds }: BackupSchedule, cadence: number, retention: number) {
  return nativeBackupSchedules[kind].cadenceMinutes <= cadence &&
    retentionSeconds !== undefined && retentionSeconds >= retention * 86_400;
}

export function createTeamBackupReport(store: ReadStore, hosting: ReadConnection, worker: AppBackupWorker) {
  return async (change: TeamBackupPolicyChange, persistManaged: (managed: ManagedBackupSchedule[]) => Promise<void>, now: number): Promise<Report> => {
    const { policy, actorId, teamId } = change;
    const compatible = (schedules: BackupSchedule[]) => schedules.some((schedule) => meetsPolicy(schedule, policy.cadenceMinutes, policy.retentionDays));
    let managed = [...change.managed];
    const unvisited = new Set(managed.map(({ id }) => id));
    const coverage: string[] = [];
    const gaps: Gap[] = [];
    const timestamps: number[] = [];
    const wanted = (Object.keys(nativeBackupSchedules) as (keyof typeof nativeBackupSchedules)[]).reverse()
      .find((kind) => nativeBackupSchedules[kind].cadenceMinutes <= policy.cadenceMinutes &&
        nativeBackupSchedules[kind].retentionDays >= policy.retentionDays);

    async function changeSchedule(subject: Subject, volume: AppBackupPlacement, kind: ManagedBackupSchedule['kind'], removeId?: string) {
      const { target, plan, pin } = subject;
      const result = await worker({ target, plan, pin, mode: 'schedule', volume, kind, ...(removeId ? { removeId } : {}) });
      return result.ok ? BackupScheduleResultSchema.safeParse(result.body).data : undefined;
    }

    async function checkVolume(subject: Subject, scope: AppCheckpointAddress, entry: Volume, selected: boolean, label: string) {
      const { schedules: observed, ...volume } = entry;
      let schedules = observed;
      const owned = managed.filter((row) => row.appId === scope.appId && row.environment === scope.environment && isAttachment(row, volume));
      if (selected && wanted && !compatible(schedules)) {
        const result = await changeSchedule(subject, volume, wanted);
        if (result) {
          schedules = result.schedules;
          if (result.createdId && schedules.some(({ id, kind }) => id === result.createdId && kind === wanted)) {
            managed = [...managed, { appId: scope.appId, environment: scope.environment, kind: wanted, id: result.createdId, volume }];
            await persistManaged(managed);
          }
        }
      }
      for (const previous of owned) {
        unvisited.delete(previous.id);
        const remove = !selected || compatible(schedules.filter(({ id }) => id !== previous.id)) &&
          !compatible(schedules.filter(({ id }) => id === previous.id));
        if (remove && schedules.some(({ id }) => id === previous.id)) {
          const result = await changeSchedule(subject, volume, previous.kind, previous.id);
          if (!result || result.schedules.some(({ id }) => id === previous.id)) {
            gaps.push(defaultGap(label + ' still has a Platfolio schedule. Check the Railway connection and save the policy again.', scope.appId, 'provider_unavailable'));
            continue;
          }
          schedules = result.schedules;
        }
        if (!schedules.some(({ id }) => id === previous.id)) {
          managed = managed.filter(({ id }) => id !== previous.id);
          await persistManaged(managed);
        }
      }
      if (!selected) return false;
      if (!compatible(schedules)) {
        gaps.push(defaultGap(label + (wanted ? ' has no verified schedule meeting the policy.' :
          ' needs a separate backup for the requested cadence and retention.'), scope.appId));
        return false;
      }
      return true;
    }

    async function inspect(scope: AppCheckpointAddress, label: string, selected: boolean) {
      const current = await store.latestAppDeployment(scope);
      if (!current) return;
      const subject = await checkpointSubject(store, hosting, scope, actorId, current.id);
      if (subject.reason) {
        if (selected) gaps.push(defaultGap(label + ' has no verified provider target and retained pin.', scope.appId));
        return;
      }
      const { target, plan, pin } = subject;
      const read = await worker({ target, plan, pin, mode: 'inventory' });
      const inventory = read.ok ? AppBackupInventorySchema.safeParse(read.body).data : undefined;
      if (!inventory || inventory.projectId !== pin.projectId) {
        if (selected) gaps.push(defaultGap(label + ' storage is unavailable. Check the Railway connection.', scope.appId, 'provider_unavailable'));
        return;
      }
      if (selected) for (const item of inventory.uncovered) gaps.push(defaultGap(label + ' · ' + item + ' needs separate protection.', scope.appId));
      const protectedVolumes = new Map<string, AppBackupPlacement>();
      for (const volume of inventory.volumes) {
        const { schedules: _schedules, ...placement } = volume;
        if (await checkVolume(subject, scope, volume, selected, label + ' · ' + volume.scope)) protectedVolumes.set(volume.volumeInstanceId, placement);
      }
      if (!protectedVolumes.size) return;
      const verified = await worker({ target, plan, pin, mode: 'scheduled' });
      const history = verified.ok ? ScheduledAppBackupInventorySchema.safeParse(verified.body).data : undefined;
      if (!history || history.projectId !== inventory.projectId || history.environmentId !== inventory.environmentId) {
        gaps.push(defaultGap(label + ' backup and retained image evidence could not be verified.', scope.appId, 'provider_unavailable'));
        return;
      }
      const matched = history.volumes.filter(({ schedules: _schedules, backups: _backups, ...placement }) =>
        isDeepStrictEqual(protectedVolumes.get(placement.volumeInstanceId), placement));
      for (const volume of matched) {
        const name = label + ' · ' + volume.scope;
        const seenAt = Math.max(now, Date.now());
        const backups = availableScheduledBackups(volume, pin.verifiedAt, seenAt);
        const accepted = new Set(volume.schedules.filter((schedule) =>
          meetsPolicy(schedule, policy.cadenceMinutes, policy.retentionDays)).map(({ id }) => id));
        const latest = backups.find(({ scheduleId }) => accepted.has(scheduleId));
        let recorded = false;
        for (const backup of backups) {
          const saved = await recordScheduledBackup(store.appCheckpoints, scope, actorId, current.id, history, volume, backup, seenAt);
          if (backup.id === latest?.id) recorded = saved;
        }
        if (latest && recorded) timestamps.push(Date.parse(latest.createdAt));
        if (!latest || !recorded || seenAt - Date.parse(latest.createdAt) > policy.cadenceMinutes * 60_000) {
          gaps.push(defaultGap(name + ' is waiting for a current verified scheduled backup.', scope.appId));
        } else coverage.push(name.slice(0, 200));
      }
      if (matched.length !== protectedVolumes.size) {
        gaps.push(defaultGap(label + ' storage placement changed during verification.', scope.appId));
      }
    }

    for (const app of await store.listAppDrafts(teamId)) {
      const selected = policy.enabled && (!policy.coverage.length || policy.coverage.includes(app.id));
      if (!selected && !managed.some(({ appId }) => appId === app.id)) continue;
      if (selected && policy.storageConnectionId && policy.storageConnectionId !== 'railway') {
        gaps.push(defaultGap(app.displayName + ' needs a compatible storage connection.', app.id));
        continue;
      }
      for (const { name } of await store.listAppEnvironments(teamId, app.id)) {
        if (name !== 'staging' && name !== 'production') continue;
        const scope: AppCheckpointAddress = { teamId, appId: app.id, environment: name };
        const label = app.displayName + ' · ' + name;
        const inspected = await store.withAppDeploymentExecution(app.id, async () => {
          await inspect(scope, label, selected);
          return true;
        }).catch(() => undefined);
        if (!inspected) gaps.push(defaultGap(label + ' could not be checked. Check the environment or provider connection.', app.id, 'provider_unavailable'));
      }
    }
    const pending = managed.filter(({ id }) => unvisited.has(id));
    if (pending.length) gaps.push(defaultGap('Previously managed schedules need a placement check in Railway before they can change.'));
    if (policy.enabled && !coverage.length && !gaps.length) gaps.push(defaultGap('No deployed app volumes are eligible yet.'));
    return { coverage: coverage.slice(0, 100), gaps: gaps.slice(0, 100), ...(timestamps.length ? {
      lastVerifiedAt: time(Math.max(...timestamps)), potentialDataLossSince: time(Math.min(...timestamps)),
    } : {}) };
  };
}
