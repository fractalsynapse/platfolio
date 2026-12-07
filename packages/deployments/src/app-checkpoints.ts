import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { InvalidCursor, scopedCursor } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import { AppCheckpointResultSchema, PreparedAppCheckpointSchema, recoveryBlockers, type AppBackupCommand, type Store } from '@platfolio/contracts';
import type { AppCheckpointAddress, AppCheckpointJob } from '../../contracts/src/app-checkpoint-journal.ts';
import { checkpointSubject } from './checkpoint-subject.ts';
import { operationQueue } from './operation-queue.ts';
import type { ReadConnection } from './deployment-reviews.ts';
import { rollbackDeployment } from './image-rollback.ts';

type Types = components['schemas'];
type Job = AppCheckpointJob;
type Subject = Awaited<ReturnType<typeof checkpointSubject>>;
type StoreUse = Parameters<typeof checkpointSubject>[0] & Pick<Store, 'appCheckpoints' | 'getTeamMember' |
  'listAppEnvironments' | 'withAppDeploymentExecution' | 'hasAppRemovalFence'>;
export type AppBackupWorker = (input: AppBackupCommand) => Promise<{ ok: true; body: unknown } | { ok: false; status: number | undefined; detail?: unknown }>;
const pendingWindow = 5 * 60 * 1000;
const retryInterval = 5000;
const stamp = (time = Date.now()) => new Date(time).toISOString();
const blockers: Record<NonNullable<Job['reason']>, Types['Issue']> = {
  pin: { code: 'precondition_failed', message: 'The environment changed. Open the verified deployment before creating another checkpoint.' },
  provider: { code: 'provider_authorization_required', message: 'Check the spoke’s Railway connection and confirm access to this project.' },
  artifact: { code: 'artifact_verification_failed', message: recoveryBlockers['recovery-image-unavailable'] },
  storage: { code: 'precondition_failed', message: 'Railway could not confirm all requested storage. Review the attached volumes for this environment.' },
  data: { code: 'precondition_failed', message: 'The application data changed during capture. Pause writes before creating another checkpoint.' },
  unconfirmed: { code: 'provider_unavailable', message: 'Railway has not confirmed the complete backup. Check the same checkpoint again.' },
};

function failure(code: unknown): Job['reason'] {
  switch (code) {
    case 'recovery-placement-changed': return 'pin';
    case 'recovery-storage-unsupported': return 'storage';
    case 'recovery-image-unavailable': return 'artifact';
    case 'recovery-data-mismatch': return 'data';
  }
}

export function appCheckpoints(store: StoreUse, installationId: string, siteOrigin: string, launchTeam: string,
  hosting: ReadConnection, worker: AppBackupWorker, reportFailure: () => void) {
  const journal = store.appCheckpoints;
  const link = (path: string) => new URL(path, siteOrigin).href;
  const address = ({ appId, teamId, environment }: AppCheckpointAddress) => ({ appId, teamId, environment });
  const scope = (job: Job) => ({ installationId, ...address(job) });
  async function appAccess(personId: string, target: AppCheckpointAddress, owner = false) {
    const { teamId, appId, environment } = target;
    if (teamId !== launchTeam || !['production', 'staging'].includes(environment)) return false;
    const team = await store.getTeamMember(teamId, personId);
    return team.ok && (!owner || team.value.role === 'owner') && Boolean(await store.findAppDraft(teamId, { id: appId })) &&
      (await store.listAppEnvironments(teamId, appId)).some(({ name }) => name === environment);
  }

  function operation(job: Job, canRetry = false): Types['Operation'] {
    const href = link('/dashboard/operations/' + job.id);
    return { id: job.id, scope: scope(job), action: 'create_checkpoint', createdAt: job.createdAt, updatedAt: job.updatedAt,
      state: job.state === 'checking' ? 'verifying' : job.state,
      evidence: (job.result?.volumes ?? []).flatMap(({ scope: name, backup }) => backup ? [{
        source: 'provider', freshness: 'current', result: 'verified', reference: name, observedAt: job.updatedAt,
      }] : []),
      blockers: job.reason ? [blockers[job.reason]] : [], link: { rel: 'operation', href },
      ...(job.state === 'uncertain' && canRetry && { retryable: true }),
    };
  }
  function accepted(job: Job, canRetry: boolean) {
    const body = operation(job, canRetry);
    return { status: 202, body, location: body.link.href } as const;
  }

  async function point(job: Job, personId: string): Promise<Types['RestorePoint']> {
    const evidence = await rollbackDeployment(store, { ...address(job), personId }, job.deploymentId);
    const backups = job.result?.volumes.flatMap(({ backup }) => backup ? [backup] : []) ?? [];
    const expiry = backups.flatMap(({ expiresAt }) => expiresAt ? [new Date(expiresAt).toISOString()] : []).sort()[0];
    const captured = backups.map(({ createdAt }) => new Date(createdAt).toISOString()).sort()[0];
    const removing = await store.hasAppRemovalFence(job.appId, job.environment);
    const status = removing ? 'invalid' : job.state === 'succeeded' ? expiry && Date.parse(expiry) <= Date.now() ? 'expired' : 'verified'
      : job.state === 'failed' || job.state === 'uncertain' ? 'invalid' : 'pending';
    return { id: job.id, scope: scope(job), status, capturedAt: captured ?? job.createdAt,
      ...(expiry ? { retainedUntil: expiry } : {}), ...(evidence ? { pin: evidence.pin } : {}),
      ...(job.result?.data ? { schemaVersion: job.result.data.schema } : {}),
      dataScopes: job.prepared?.volumes.map((volume) => volume.scope) ?? job.scopes,
      evidence: removing ? [{ source: 'provider', freshness: 'unknown', result: 'unknown', observedAt: job.updatedAt,
        reference: 'Volume-bound checkpoint unavailable during or after environment removal' }] : operation(job).evidence,
    };
  }

  async function run(entry: Job) {
    await store.withAppDeploymentExecution(entry.appId, async () => {
      const job = await journal.read(entry.id);
      if (!job || !['queued', 'checking'].includes(job.state) || Date.parse(job.nextCheckAt) > Date.now()) return;
      const save = (change: Partial<Job>, row = job) => journal.write({ ...row, ...change, updatedAt: stamp(), revision: row.revision + 1 });
      if (Date.parse(job.expiresAt) <= Date.now()) return save({ state: 'uncertain', reason: 'unconfirmed' });
      if (!await appAccess(job.actorId, address(job), true)) return save({ state: 'failed', reason: 'pin' });
      if (await store.hasAppRemovalFence(job.appId, job.environment)) return save({ state: 'failed', reason: 'pin' });
      const subject: Subject = await checkpointSubject(store, hosting, address(job), job.actorId, job.deploymentId);
      if ('reason' in subject) return save({ state: 'failed', reason: subject.reason });
      const { target, plan, pin, probe } = subject;
      const input = { target, plan, pin, ...(probe ? { probe } : {}) };
      let row = job;
      if (!row.prepared) {
        const response = await worker({ ...input, mode: 'prepare' });
        if (!response.ok) {
          const reason = failure((response.detail as { code?: unknown } | undefined)?.code);
          return save(reason ? { state: 'failed', reason } : { nextCheckAt: stamp(Date.now() + retryInterval) });
        }
        const prepared = PreparedAppCheckpointSchema.safeParse(response.body).data;
        if (!prepared || prepared.projectId !== pin.projectId || Boolean(probe) !== Boolean(prepared.data)) {
          return save({ state: 'failed', reason: 'provider' });
        }
        const { volumes, uncovered } = prepared;
        const requested = volumes.filter(({ scope: name }) => !job.scopes.length || job.scopes.includes(name))
          .map(({ schedules: _schedules, ...volume }) => volume);
        if (!requested.length || (!job.scopes.length ? uncovered.length : requested.length !== job.scopes.length)) {
          return save({ state: 'failed', reason: 'storage' });
        }
        const saved = await save({ state: 'checking', prepared: { environmentId: prepared.environmentId,
          volumes: requested, ...(prepared.data ? { data: prepared.data } : {}) },
          nextCheckAt: stamp(Date.now() + retryInterval) });
        if (!saved) return;
        row = saved;
      }
      // A saved attempt is reconciled by label after a restart or provider timeout.
      const response = await worker({ ...input, mode: 'checkpoint', checkpoint: { id: row.id, ...row.prepared!,
        mode: job.prepared ? 'verify' : 'submit' } });
      if (!response.ok) {
        const reason = failure((response.detail as { code?: unknown } | undefined)?.code);
        return save(reason ? { state: 'failed', reason } : { nextCheckAt: stamp(Date.now() + retryInterval) }, row);
      }
      const result = AppCheckpointResultSchema.safeParse(response.body).data;
      if (!result || result.projectId !== pin.projectId || result.environmentId !== row.prepared!.environmentId ||
        !isDeepStrictEqual(result.data, row.prepared!.data) ||
        result.volumes.length !== row.prepared!.volumes.length ||
        !row.prepared!.volumes.every((expected) =>
          result.volumes.some(({ backup: _backup, ...actual }) => isDeepStrictEqual(expected, actual)))) {
        return save({ state: 'failed', reason: 'provider' }, row);
      }
      const complete = result.volumes.every(({ backup }) => backup);
      return save(complete ? { state: 'succeeded', result } : { result, nextCheckAt: stamp(Date.now() + retryInterval) }, row);
    });
  }

  const queue = operationQueue({ pending: () => journal.pending(launchTeam, stamp()), run, reportFailure });
  return {
    close: queue.close,
    async request(personId: string, target: AppCheckpointAddress, key: string, input: Types['CheckpointRequest']) {
      if (!await appAccess(personId, target, true)) return { status: 404 } as const;
      if (await store.hasAppRemovalFence(target.appId, target.environment)) {
        return { status: 422, reason: 'A checkpoint is unavailable while this environment is being removed.' } as const;
      }
      const requested = [...new Set(input.dataScopes)].sort();
      const requestDigest = createHash('sha256').update(JSON.stringify([address(target), requested, input.reason])).digest('hex');
      const prior = await journal.byRequest(target.teamId, personId, key);
      if (prior && prior.requestDigest !== requestDigest) return { status: 409, reason: 'This request key already identifies a checkpoint.' } as const;
      const current = !prior && await store.latestAppDeployment(target);
      if (!prior && !current) return { status: 422, reason: 'Verify a deployment in this environment before creating a checkpoint.' } as const;
      const now = stamp();
      const job = prior ?? await journal.reserve({ ...address(target), id: randomUUID(), actorId: personId, requestKey: key, requestDigest,
        deploymentId: current ? current.id : '', scopes: requested, createdAt: now, updatedAt: now, revision: 0,
        nextCheckAt: now, expiresAt: stamp(Date.now() + pendingWindow), state: 'queued' });
      if (!job) return { status: 409, reason: 'Checkpoint approval changed or the request key is already in use.' } as const;
      queue.kick();
      return accepted(job, true);
    },
    async readOperation(personId: string, id: string) {
      const job = await journal.read(id);
      if (!job || !await appAccess(personId, address(job))) return;
      return accepted(job, job.actorId === personId && await appAccess(personId, address(job), true));
    },
    async retry(personId: string, id: string, key: string) {
      const current = await journal.read(id);
      if (!current) return;
      if (current.actorId !== personId || !await appAccess(personId, address(current), true)) return { status: 404 } as const;
      if (current.retryKey === key) return accepted(current, true);
      if (current.state !== 'uncertain') return { status: 409, reason: 'This checkpoint does not have an unconfirmed provider result.' } as const;
      const { reason: _reason, ...saved } = current;
      const next = await journal.write({ ...saved, retryKey: key, state: current.prepared ? 'checking' : 'queued',
        nextCheckAt: stamp(), expiresAt: stamp(Date.now() + pendingWindow), updatedAt: stamp(), revision: current.revision + 1 });
      if (!next) return { status: 409, reason: 'A checkpoint check is already in progress.' } as const;
      queue.kick();
      return accepted(next, true);
    },
    async list(personId: string, target: AppCheckpointAddress, limit: number, cursor?: string) {
      if (!await appAccess(personId, target)) return { status: 404 } as const;
      const codec = scopedCursor(['app-restore-points', installationId, address(target), personId]);
      const anchor = cursor ? await journal.read(codec.decode(cursor)) : undefined;
      if (cursor && (!anchor || JSON.stringify(address(anchor)) !== JSON.stringify(address(target)))) throw new InvalidCursor();
      const rows = await journal.list(target, limit + 1, anchor);
      return { status: 200, body: { items: await Promise.all(rows.slice(0, limit).map((row) => point(row, personId))),
        ...(rows.length > limit && { nextCursor: codec.encode(rows[limit - 1]!.id) }) } } as const;
    },
    async read(personId: string, target: AppCheckpointAddress, id: string) {
      if (!await appAccess(personId, target)) return { status: 404 } as const;
      const job = await journal.read(id);
      if (!job || JSON.stringify(address(job)) !== JSON.stringify(address(target))) return { status: 404 } as const;
      return { status: 200, body: await point(job, personId) } as const;
    },
  };
}
