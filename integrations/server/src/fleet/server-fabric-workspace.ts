import { projectWorkspaceIngress } from './workspace-ingress.ts';
import { runnerFabric } from './server-runner-discovery.ts';
import { expireFabricPlacements, recordFabricPlacement, type LiveFabricBinding } from './server-fabric-placement.ts';
import type { ManagedServerRunners } from './managed-server-runners.ts';
import { cancelRunnerJob, claimRunnerJob, queueRunnerJob, reportRunnerJob } from './server-runner-jobs.ts';
import { missing, stale, stamp, type RunnerLedger } from './server-runner-state.ts';
import { projectFleetServer, submitFleetOffer } from './shared-server-fleet.ts';
import { runnerDocumentDigest, type RunnerSchemas as Model } from './server-runner-wire.ts';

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
  const all = { ...ledger.managed.placements, ...ledger.managed.sharedFleet?.placements };
  expireFabricPlacements(all, now);
  const placements = Object.values(all);
  for (const job of Object.values(ledger.jobs)) {
    if (job.fabricPlacement && !job.everStarted && placements.every(row => row.operationId !== job.intent.operationId ||
      row.attempt?.assignment.placementId !== job.intent.reviewed.placement.placementId)) {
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
  const fleet = ledger.managed.sharedFleet;
  if (workspace.installer.provenance && assignment.mode === 'execute' &&
      (!fleet || projectWorkspaceIngress(fleet, ledger.managed, now, false)?.state !== 'ready')) return stale;
  if (assignment.mode === 'execute' && (runnerFabric(ledger.managed, placement.review.fabricId)?.revision !== placement.review.fabricRevision ||
      adapter?.digest !== placement.review.integrationDigest || adapter.revision !== workspace.adapterRevision)) return stale;
  const jobId = workspace.change ? assignment.operationId : assignment.placementId;
  const work = ledger.jobs[jobId] ?? queueRunnerJob(ledger, {
    id: jobId, operationId: assignment.operationId, scope: runner.scope, spokeId: workspace.spokeId,
    runnerId: runner.id, planDigest: assignment.planDigest, approvalId: workspace.approvalId,
    ...(workspace.change ? { expected: workspace.change.expected } : {}),
    reviewed: { action: workspace.change?.action ?? 'launch', bindingRevision: assignment.bindingRevision, integrationDigest: placement.review.integrationDigest,
      placement: { provider: 'server', runnerId: runner.id, placementId: assignment.placementId, firstSignIn: 'local_owner_setup' },
      origins, installer: workspace.installer,
      ...(workspace.change?.recoveryPoint ? { recoveryPoint: workspace.change.recoveryPoint } : {}) },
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
  const placements = previous && ledger.managed.sharedFleet?.placements[previous.intent.operationId]
    ? ledger.managed.sharedFleet!.placements : ledger.managed.placements;
  const record = previous && placements[previous.intent.operationId];
  if (!previous?.fabricPlacement || !record?.workspace || previous.intent.runnerId !== runner.id) return missing;
  // The placement and executor can expire independently. Keep the job revision as an additional fence.
  const attempt = record.attempt;
  if (!attempt || attempt.assignment.placementId !== previous.intent.reviewed.placement.placementId || attempt.assignment.bindingRevision !== binding.revision) return stale;
  const job = structuredClone(previous);
  const result = reportRunnerJob({ ...ledger, jobs: { ...ledger.jobs, [id]: job } }, runner, id, report, adapter, requestKey, now);
  if (!('body' in result) || job.sequence === previous.sequence) return result;
  if (!assignmentCurrent(attempt.assignment, runner, now)) return stale;
  if (report.phase === 'started' && runnerFabric(ledger.managed, record.review.fabricId)?.revision !== record.review.fabricRevision) return stale;
  const sharedIngress = record.workspace.installer.provenance && ledger.managed.sharedFleet;
  const backendReady = Boolean(sharedIngress && report.phase === 'verifying' && report.observed &&
    report.observed.placementId === attempt.assignment.placementId &&
    report.observed.installerDigest === record.workspace.installer.installerDigest &&
    report.observed.profileDigest === record.workspace.installer.profileDigest &&
    Object.values(report.observed.services).every(value => value === 'passed'));
  if (sharedIngress && job.state === 'succeeded' &&
      (!attempt.backendReady || projectWorkspaceIngress(sharedIngress, ledger.managed, now, false)?.state !== 'ready')) return stale;
  const event: Model['ServerFabricPlacementEvent'] = { assignmentId: attempt.assignment.id, sequence: attempt.sequence + 1,
    state: job.state === 'succeeded' ? 'verified' : backendReady ? 'backend_ready' : job.state === 'uncertain' ? 'uncertain' :
      report.phase === 'reconciled' ? 'cleaned_up' : report.phase === 'started' ? 'started' : 'running',
    ...(job.state === 'succeeded' || backendReady ? { observedDigest: attempt.assignment.servicePlanDigest } : {}) };
  const accepted = recordFabricPlacement(placements, binding, event,
    event.state === 'verified' || event.state === 'backend_ready' || event.state === 'cleaned_up', now);
  if (!('body' in accepted)) return accepted;
  if (event.state === 'cleaned_up') job.state = 'cancelled';
  ledger.jobs[id] = job;
  return result;
}

/** Keep retained workspace operations on their verified fleet reservation, including rollback. */
export function queueFleetWorkspaceSuccessor(ledger: RunnerLedger, job: Parameters<typeof queueRunnerJob>[1], adapterRevision: string,
  now: number, runner: Model['ServerRunner'] | undefined) {
  const { managed } = ledger;
  const fleet = managed.sharedFleet;
  if (!fleet) return;
  const workload = fleet.workloads[job.spokeId];
  const current = workload && fleet.placements[workload.operationId];
  const { action, installer, placement, integrationDigest, origins, recoveryPoint } = job.reviewed;
  if (!current?.verified || current.review.subject.kind !== 'workspace' || !job.expected || !runner || action === 'launch' ||
      current.attempt?.assignment.placementId !== placement.placementId) return;
  const host = projectFleetServer(fleet, managed, runner.id, now);
  if (host?.state !== 'ready' || host.bindingRevision !== runner.bindingRevision) return;
  const subject = { ...current.review.subject, packageReleaseId: installer.packageReleaseId };
  const historical = action === 'rollback' && Object.values(fleet.placements).find(row => row.verified &&
    row.attempt?.assignment.placementId === placement.placementId && runnerDocumentDigest(row.pin) === runnerDocumentDigest(installer.pin));
  if (action === 'rollback' && !historical) return;
  const servicePlanDigest = historical ? historical.review.servicePlanDigest :
    runnerDocumentDigest([installer, subject, current.review.serviceNames, origins, current.review.resources]);
  const review = { ...current.review, fabricRevision: fleet.revision, subject, integrationDigest, servicePlanDigest,
    candidates: [{ runnerId: runner.id, bindingRevision: runner.bindingRevision, state: 'eligible' as const }] };
  // Prepare on a copy so a failed reservation never leaves an executable unfenced job.
  const prepared = { ...ledger, jobs: { ...ledger.jobs } };
  const work = queueRunnerJob(prepared, job, adapterRevision, now, runner);
  if (!work) return;
  const queued = submitFleetOffer(fleet, fleet.owner, { delegationId: fleet.id, operationId: job.operationId, workloadId: job.spokeId,
    planDigest: job.planDigest, servicePlanDigest, requirements: review.resources, desiredPin: installer.pin,
    successor: { action, placementId: placement.placementId, predecessorPlanDigest: current.planDigest } }, review, now, undefined,
  { spokeId: job.spokeId, approvalId: job.approvalId, adapterRevision, installer, origins: { [runner.id]: origins },
    change: { action, expected: job.expected, ...(recoveryPoint ? { recoveryPoint } : {}) } });
  if (!('body' in queued)) return;
  work.fabricPlacement = true;
  ledger.jobs[job.id] = work;
  return work;
}
