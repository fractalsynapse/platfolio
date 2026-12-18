import { runnerFabric } from './server-runner-discovery.ts';
import { expireFabricPlacements, recordFabricPlacement, type LiveFabricBinding } from './server-fabric-placement.ts';
import type { ManagedServerRunners } from './managed-server-runners.ts';
import { cancelRunnerJob, claimRunnerJob, queueRunnerJob, reportRunnerJob } from './server-runner-jobs.ts';
import { missing, stale, stamp, type RunnerLedger } from './server-runner-state.ts';
import type { RunnerSchemas as Model } from './server-runner-wire.ts';

type ManagedRunner = ManagedServerRunners['runners'][string];
type Adapter = { digest: string; revision: string } | undefined;

export function liveFabricBinding(runner: ManagedRunner, now: number): LiveFabricBinding | undefined {
  const { observed, receipt, receiptEvidenceAt } = runner;
  if (!observed || !receipt.bindingRevision || !receiptEvidenceAt) return;
  return { id: receipt.runnerId, revision: receipt.bindingRevision, fabricId: runner.target.fabricId,
    ready: receipt.state === 'ready' && now - receiptEvidenceAt < 90_000 && Date.parse(observed.tls.validUntil ?? '') > now,
    capacity: observed.capacity };
}

export function workspaceFabricRunner(row: ManagedRunner, now: number): Model['ServerRunner'] | undefined {
  const binding = liveFabricBinding(row, now);
  if (!binding?.ready || row.receipt.scope.installationRole !== 'hub') return;
  return { id: binding.id, scope: { hubId: row.receipt.scope.installationId, teamId: row.receipt.scope.teamId },
    keyFingerprint: row.receipt.fingerprint, host: row.host, bindingRevision: binding.revision, approvedAt: stamp(row.receiptEvidenceAt!),
    state: 'ready', canLaunch: true, workspaceCount: 0, preflight: row.observed!.preflight, lastHeartbeatAt: stamp(row.receiptEvidenceAt!) };
}

function assignmentCurrent(assignment: Model['ServerFabricAssignment'], runner: Model['ServerRunner'], now: number) {
  return assignment.runnerId === runner.id && assignment.bindingRevision === runner.bindingRevision &&
    assignment.scope.installationRole === 'hub' && assignment.scope.installationId === runner.scope.hubId &&
    assignment.scope.teamId === runner.scope.teamId && Date.parse(assignment.expiresAt) > now;
}

/** A workspace job borrows the winning reservation. It never creates a second placement. */
export function claimFabricWorkspaceJob(ledger: RunnerLedger, runner: Model['ServerRunner'], adapter: Adapter, requestKey: string, now: number) {
  expireFabricPlacements(ledger.managed.placements, now);
  const placements = Object.values(ledger.managed.placements);
  for (const job of Object.values(ledger.jobs)) {
    if (job.fabricPlacement && !job.everStarted && placements.every(row => row.attempt?.assignment.placementId !== job.intent.id)) {
      cancelRunnerJob(job, now);
    }
  }
  const placement = placements.find(row => row.workspace && !row.cancelled && !row.verified && row.attempt?.assignment.id === requestKey &&
    assignmentCurrent(row.attempt.assignment, runner, now));
  if (!placement?.workspace || !placement.attempt) return { status: 204 } as const;
  const { assignment } = placement.attempt;
  const { workspace } = placement;
  const origins = workspace.origins[runner.id];
  if (!origins) return stale;
  if (assignment.mode === 'execute' && (runnerFabric(ledger.managed, placement.review.fabricId)?.revision !== placement.review.fabricRevision ||
      adapter?.digest !== placement.review.integrationDigest || adapter.revision !== workspace.adapterRevision)) return stale;
  const work = ledger.jobs[assignment.placementId] ?? queueRunnerJob(ledger, {
    id: assignment.placementId, operationId: assignment.operationId, scope: runner.scope, spokeId: workspace.spokeId,
    runnerId: runner.id, planDigest: assignment.planDigest, approvalId: workspace.approvalId,
    reviewed: { action: 'launch', bindingRevision: assignment.bindingRevision, integrationDigest: placement.review.integrationDigest,
      placement: { provider: 'server', runnerId: runner.id, placementId: assignment.placementId, firstSignIn: 'local_owner_setup' },
      origins, installer: workspace.installer },
  }, workspace.adapterRevision, now, runner);
  if (!work) return { status: 409 } as const;
  work.fabricPlacement = true;
  return claimRunnerJob(ledger, runner, adapter, requestKey, now, {
    jobId: work.intent.id, deadline: Date.parse(assignment.expiresAt), mode: assignment.mode,
  });
}

/** Record start, lease renewal and executor readback in the same journal transaction. */
export function reportFabricWorkspaceJob(ledger: RunnerLedger, binding: LiveFabricBinding, runner: Model['ServerRunner'], id: string,
  report: Model['ServerRunnerJobReport'], adapter: Adapter, requestKey: string, now: number) {
  const previous = ledger.jobs[id];
  const record = previous && ledger.managed.placements[previous.intent.operationId];
  if (!previous?.fabricPlacement || !record?.workspace || previous.intent.runnerId !== runner.id) return missing;
  // The placement and executor can expire independently. Keep the job revision as an additional fence.
  const attempt = record.attempt;
  if (!attempt || attempt.assignment.placementId !== id || attempt.assignment.bindingRevision !== binding.revision) return stale;
  const job = structuredClone(previous);
  const result = reportRunnerJob({ ...ledger, jobs: { ...ledger.jobs, [id]: job } }, runner, id, report, adapter, requestKey, now);
  if (!('body' in result) || job.sequence === previous.sequence) return result;
  if (!assignmentCurrent(attempt.assignment, runner, now)) return stale;
  if (report.phase === 'started' && runnerFabric(ledger.managed, record.review.fabricId)?.revision !== record.review.fabricRevision) return stale;
  const event: Model['ServerFabricPlacementEvent'] = { assignmentId: attempt.assignment.id, sequence: attempt.sequence + 1,
    state: job.state === 'succeeded' ? 'verified' : job.state === 'uncertain' ? 'uncertain' :
      report.phase === 'reconciled' ? 'cleaned_up' : report.phase === 'started' ? 'started' : 'running',
    ...(job.state === 'succeeded' ? { observedDigest: attempt.assignment.servicePlanDigest } : {}) };
  const accepted = recordFabricPlacement(ledger.managed.placements, binding, event,
    event.state === 'verified' || event.state === 'cleaned_up', now);
  if (!('body' in accepted)) return accepted;
  if (event.state === 'cleaned_up') job.state = 'cancelled';
  ledger.jobs[id] = job;
  return result;
}
