import { createHash, randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import { initialTeamBackupPolicy, TeamBackupPolicySchema, type TeamBackupPolicyChange } from '../../contracts/src/team-backup-policy.ts';
import type { AppBackupWorker } from './app-checkpoints.ts';
import type { ReadConnection } from './deployment-reviews.ts';
import { operationQueue } from './operation-queue.ts';
import { createTeamBackupReport } from './team-backup-report.ts';

type Types = components['schemas'];
const refreshInterval = 10 * 60_000;
const stamp = (value = Date.now()) => new Date(value).toISOString();
const revision = (record?: TeamBackupPolicyChange) => '"backup-' + (record?.revision ?? 0) + '"';
const policyGap = (message: string) => ({ code: 'precondition_failed' as const, message });

export function teamBackups(store: Parameters<typeof createTeamBackupReport>[0] & Pick<Store, 'getTeamMember' | 'teamBackupPolicy'>,
  teamId: string, installationId: string, siteOrigin: string, hosting: ReadConnection, worker: AppBackupWorker, reportFailure: () => void) {
  const journal = store.teamBackupPolicy;
  const readReport = createTeamBackupReport(store, hosting, worker);
  const lock = 'team-backup-policy/' + teamId;
  async function hasAccess(personId: string, requested: string, owner = false) {
    if (requested !== teamId) return false;
    const member = await store.getTeamMember(teamId, personId);
    return member.ok && (!owner || member.value.role === 'owner');
  }
  function presentPolicy(change?: TeamBackupPolicyChange): Types['BackupPolicy'] {
    const { storageConnectionId, ...policy } = change?.policy ?? initialTeamBackupPolicy;
    return { ...policy, ...(storageConnectionId ? { storageConnectionId } : {}) };
  }
  function evidence(change?: TeamBackupPolicyChange): Omit<Types['BackupStatus'], 'policy'> {
    const report = change?.report;
    if (!report) return { coverage: [], gaps: change?.policy.enabled ? [policyGap('Checking app backup coverage.')] : [] };
    const stale = change?.policy.enabled && Date.parse(change.nextCheckAt) + refreshInterval <= Date.now();
    const { coverage, lastVerifiedAt, potentialDataLossSince } = report;
    const gaps = report.gaps.map(({ resource, ...gap }) => ({ ...gap, ...(resource ? { resource } : {}) }));
    return { coverage: stale ? [] : coverage, gaps: stale ? [policyGap('Backup evidence is overdue. Check the Railway connection.'), ...gaps].slice(0, 100) : gaps,
      ...(lastVerifiedAt ? { lastVerifiedAt } : {}), ...(potentialDataLossSince ? { potentialDataLossSince } : {}) };
  }
  function operation(change: TeamBackupPolicyChange) {
    const href = new URL('/dashboard/operations/' + change.id, siteOrigin).href;
    const report = evidence(change);
    const body: Types['Operation'] = { id: change.id, scope: { installationId, teamId }, action: 'set_backup_policy',
      state: change.report ? 'succeeded' : 'queued', createdAt: change.createdAt,
      evidence: report.coverage.map((reference) => ({ reference, source: 'provider', result: 'verified', freshness: 'current' })),
      blockers: report.gaps, link: { rel: 'operation', href },
    };
    return { status: 202, body, location: href } as const;
  }
  const queue = operationQueue({
    pending: async () => {
      const current = await journal.current(teamId);
      return current && (!current.report || current.policy.enabled || current.managed.length) &&
        Date.parse(current.nextCheckAt) <= Date.now() ? [current] : [];
    },
    run: async (entry) => {
      await store.withAppDeploymentExecution(lock, async () => {
        let change = await journal.current(teamId);
        if (!change || change.id !== entry.id || Date.parse(change.nextCheckAt) > Date.now()) return;
        const active = change;
        async function publish(record: TeamBackupPolicyChange) {
          const saved = await journal.publish(record);
          if (!saved) throw new Error('Backup policy changed during verification');
          change = saved;
        }
        const report = await hasAccess(active.actorId, teamId, true) ? await readReport(active, async (managed) =>
          publish({ ...change!, managed }), Date.now())
          : { coverage: [], gaps: [policyGap('A current team owner needs to save the backup policy again.')] };
        await publish({ ...change!, report, nextCheckAt: stamp(Date.now() + refreshInterval) });
      });
    },
    reportFailure,
  });
  return {
    close: queue.close,
    async read(personId: string, requested: string) {
      if (!await hasAccess(personId, requested)) return { status: 404 } as const;
      const current = await journal.current(teamId);
      const body: Types['BackupStatus'] = { policy: presentPolicy(current), ...evidence(current) };
      return { status: 200, body, etag: revision(current) } as const;
    },
    async request(personId: string, requested: string, input: Types['BackupPolicy'], key: string, expected: string) {
      if (!await hasAccess(personId, requested, true)) return { status: 404 } as const;
      const parsed = TeamBackupPolicySchema.safeParse(input);
      if (!parsed.success) return { status: 422, reason: 'Choose valid apps, cadence, and retention for this team.' } as const;
      const policy = { ...parsed.data, coverage: [...new Set(parsed.data.coverage)].sort() };
      const requestDigest = createHash('sha256').update(JSON.stringify([policy, expected])).digest('hex');
      const outcome = await store.withAppDeploymentExecution(lock, async () => {
        const replay = await journal.byRequest(teamId, personId, key);
        if (replay) return replay.requestDigest === requestDigest ? operation(replay)
          : { status: 409, reason: 'This request key was used for a different backup policy.' } as const;
        const current = await journal.current(teamId);
        if (expected !== revision(current)) return { status: 412, reason: 'The policy changed. Reload it and review the current settings.' } as const;
        if (policy.coverage.length) {
          const appIds = new Set((await store.listAppDrafts(teamId)).map(({ id }) => id));
          if (policy.coverage.some((id) => !appIds.has(id))) return { status: 422, reason: 'Choose apps from this team.' } as const;
        }
        const createdAt = stamp();
        const saved = await journal.reserve({ id: randomUUID(), teamId, actorId: personId, requestKey: key, requestDigest,
          revision: (current?.revision ?? 0) + 1, policy, managed: current?.managed ?? [], createdAt, nextCheckAt: createdAt });
        return saved ? operation(saved) : { status: 409, reason: 'The backup policy changed during this request.' } as const;
      });
      if (outcome?.status === 202) queue.kick();
      return outcome ?? { status: 409, reason: 'The backup policy is being checked. Try again shortly.' } as const;
    },
    async readOperation(personId: string, id: string) {
      const row = await journal.read(id);
      if (!row || !await hasAccess(personId, row.teamId)) return;
      return operation(row);
    },
  };
}
