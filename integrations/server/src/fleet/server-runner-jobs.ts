import type { RunnerSchemas as Model } from './server-runner-wire.ts';
import { runnerDocumentDigest } from './server-runner-wire.ts';
import { missing, presentRunner, stale, stamp, type RunnerLedger, type RunnerResult } from './server-runner-state.ts';

type Job = Model['ServerRunnerJob'];
type WorkIntent = Omit<Job, 'lease' | 'issuedAt'>;
type Report = Model['ServerRunnerJobReport'];
type Receipt = Model['ServerRunnerProgressReceipt'];
export type RunnerWork = {
  intent: WorkIntent;
  adapterRevision: string;
  state: Model['OperationState'];
  createdAt: number;
  updatedAt: number;
  leaseRevision: number;
  claimKey?: string;
  grant?: Job;
  deadline?: number;
  started?: boolean;
  everStarted?: boolean;
  sequence?: number;
  reports?: Record<string, { intent: string; receipt: Receipt }>;
  report?: Report;
  fabricPlacement?: boolean;
};
const leaseTime = 120_000;
const final = (job: RunnerWork) => ['succeeded', 'cancelled'].includes(job.state);
const forbidden = { status: 403 } as const;

function runnerJob(job: RunnerWork, runner: Model['ServerRunner']) {
  return job.intent.runnerId === runner.id && job.intent.reviewed.bindingRevision === runner.bindingRevision;
}

export function runnerWorkspace(ledger: RunnerLedger, spokeId: string) {
  return Object.values(ledger.jobs).filter(job => job.intent.spokeId === spokeId && job.state === 'succeeded')
    .sort((left, right) => right.updatedAt - left.updatedAt)[0];
}

export function runnerJobState(work: RunnerWork, now: number): Model['OperationState'] {
  return work.started && work.deadline && work.deadline <= now && !final(work) ? 'uncertain' : work.state;
}

export function revokeRunner(ledger: RunnerLedger, runner: Model['ServerRunner'], now: number) {
  if (runner.state === 'revoked') return;
  runner.state = 'revoked';
  runner.revokedAt = stamp(now);
  runner.canLaunch = false;
  runner.bindingRevision++;
  for (const job of Object.values(ledger.jobs)) {
    if (job.intent.runnerId !== runner.id || final(job)) continue;
    job.state = job.started ? 'uncertain' : 'cancelled';
    job.deadline = now;
    job.updatedAt = now;
  }
}

export function queueRunnerJob(ledger: RunnerLedger, intent: WorkIntent, adapterRevision: string, now: number,
  target = ledger.runners[intent.runnerId]?.runner) {
  const previous = ledger.jobs[intent.id];
  if (previous) return previous;
  if (!target || target.id !== intent.runnerId || presentRunner(target, now).state !== 'ready' ||
      target.bindingRevision !== intent.reviewed.bindingRevision) return;
  const busy = Object.values(ledger.jobs).some(job => !final(job) &&
    (job.intent.spokeId === intent.spokeId || job.intent.reviewed.origins.site === intent.reviewed.origins.site));
  if (busy) return;
  const work: RunnerWork = { intent, adapterRevision, createdAt: now, state: 'queued', updatedAt: now, leaseRevision: 0 };
  ledger.jobs[intent.id] = work;
  return work;
}

export function claimRunnerJob(ledger: RunnerLedger, runner: Model['ServerRunner'], adapter: { digest: string; revision: string } | undefined,
  requestKey: string, now: number, placement?: { jobId: string; deadline: number; mode: Job['lease']['mode'] }):
    RunnerResult<Job> | { status: 204 } {
  if (presentRunner(runner, now).state !== 'ready') return forbidden;
  const jobs = Object.values(ledger.jobs).filter(job => runnerJob(job, runner) &&
    (placement ? job.intent.id === placement.jobId : !job.fabricPlacement));
  const replay = jobs.find(job => job.claimKey === requestKey);
  if (replay) {
    if (!replay.grant || !replay.deadline || replay.deadline <= now || final(replay)) return { status: 409 };
    return { status: 200, body: replay.grant };
  }
  if (Object.values(ledger.jobs).some(work => runnerJob(work, runner) && !final(work) && (work.deadline ?? 0) > now)) return { status: 204 };
  const work = jobs.filter(job => !final(job) && job.state !== 'failed')
    .sort((left, right) => Number(Boolean(right.started)) - Number(Boolean(left.started)) || left.createdAt - right.createdAt)[0];
  if (!work) return { status: 204 };
  const mode = work.started ? 'reconcile' : 'execute';
  if (placement && (placement.deadline <= now || placement.mode !== mode)) return { status: 412 };
  if (mode === 'execute' && (work.intent.reviewed.integrationDigest !== adapter?.digest || work.adapterRevision !== adapter.revision)) return { status: 409, reason: 'The reviewed Server adapter is no longer active.' };
  const deadline = Math.min(now + leaseTime, placement?.deadline ?? Infinity);
  const lease: Job['lease'] = { revision: ++work.leaseRevision, expiresAt: stamp(deadline), mode };
  const job = { ...work.intent, issuedAt: stamp(now), lease };
  work.claimKey = requestKey;
  work.deadline = deadline;
  work.grant = job;
  work.sequence = 0;
  work.reports = {};
  work.updatedAt = now;
  return { status: 200, body: job };
}

function matchesReviewed(work: RunnerWork, observed: Report['observed']) {
  const { installer, placement } = work.intent.reviewed;
  return observed && observed.placementId === placement.placementId && observed.installerDigest === installer.installerDigest &&
    observed.profileDigest === installer.profileDigest && Object.values(observed.services).every(check => check === 'passed');
}

function priorReleaseMatches(ledger: RunnerLedger, work: RunnerWork, observed: Report['observed']) {
  const prior = runnerWorkspace(ledger, work.intent.spokeId);
  return prior && prior.intent.reviewed.installer.pin.digest === work.intent.expected?.digest && matchesReviewed(prior, observed);
}

export function reportRunnerJob(ledger: RunnerLedger, runner: Model['ServerRunner'], id: string,
  report: Report, adapter: { digest: string; revision: string } | undefined, requestKey: string, now: number): RunnerResult<Receipt> {
  const work = ledger.jobs[id];
  if (runner.state === 'revoked') return forbidden;
  if (!work || !runnerJob(work, runner)) return missing;
  if (report.leaseRevision !== work.leaseRevision) return stale;
  const intent = runnerDocumentDigest(report);
  const requestId = runnerDocumentDigest(requestKey);
  const replay = work.reports?.[requestId];
  if (replay) return replay.intent === intent ? { status: 200, body: replay.receipt } : { status: 409, code: 'idempotency_conflict' };
  if (!work.grant || !work.deadline || work.deadline <= now || final(work) || report.sequence !== (work.sequence ?? 0) + 1) return stale;

  if (work.grant.lease.mode === 'reconcile' && work.fabricPlacement && work.intent.reviewed.installer.provenance &&
      report.phase === 'verifying' && matchesReviewed(work, report.observed)) {
    work.state = 'verifying';
  } else if (work.grant.lease.mode === 'reconcile') {
    if (report.phase !== 'reconciled') return forbidden;
    if (report.reconciled === 'candidate_release' && matchesReviewed(work, report.observed)) work.state = 'succeeded';
    else if (report.reconciled === 'no_effect' && !work.intent.expected ||
        report.reconciled === 'expected_release' && priorReleaseMatches(ledger, work, report.observed)) {
      work.started = false;
      work.state = 'queued';
    } else work.state = 'uncertain';
    work.deadline = now;
  } else if (report.phase === 'started') {
    if (work.started || report.sequence !== 1 || presentRunner(runner, now).state !== 'ready' ||
        work.intent.reviewed.integrationDigest !== adapter?.digest || work.adapterRevision !== adapter.revision) return { status: 409 };
    work.started = true;
    work.everStarted = true;
    work.state = 'applying';
    work.deadline = now + leaseTime;
  } else {
    if (!work.started || report.phase === 'reconciled') return { status: 409 };
    if (report.phase === 'succeeded') {
      if (!matchesReviewed(work, report.observed)) return { status: 422, reason: 'The runner did not verify the reviewed release and services.' };
      work.state = 'succeeded';
      work.deadline = now;
    } else if (report.phase === 'failed') {
      work.state = 'uncertain';
      work.deadline = now;
    } else {
      work.state = report.phase;
      work.deadline = now + leaseTime;
    }
  }
  if (work.state === 'succeeded') {
    runner.workspaces = [...(runner.workspaces ?? []).filter(item => item.id !== work.intent.spokeId), {
      id: work.intent.spokeId, name: new URL(work.intent.reviewed.origins.site).hostname.split('.')[0]!, placementId: work.intent.reviewed.placement.placementId,
    }];
    runner.workspaceCount = runner.workspaces.length;
  }
  work.updatedAt = now;
  work.sequence = report.sequence;
  work.report = report;
  const body: Receipt = { sequence: report.sequence, state: work.state, ...(work.deadline > now ? { leaseExpiresAt: stamp(work.deadline) } : {}) };
  work.reports ??= {};
  work.reports[requestId] = { intent, receipt: body };
  return { status: 200, body };
}

export function cancelRunnerJob(job: RunnerWork, now: number) {
  if (job.everStarted || final(job)) return false;
  job.state = 'cancelled';
  job.deadline = now;
  job.updatedAt = now;
  return true;
}
