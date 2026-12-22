import { verify } from 'node:crypto';
import { validateAgainst, type SpecDocument } from '@platfolio/api-contract';
import {
  fetchNativeRunnerAsset, nativePublisherForAsset, runnerDigest, runnerDocumentDigest, runnerPublicKey,
  verifyFleetUpdate, type RunnerSchemas as Model, type runnerNativeTrust,
} from '../fleet/server-runner-wire.ts';

type Assignment = Model['SharedServerFleetUpdateAssignment'];
type NativePackage = Model['ServerRunnerNativePackage'];
type Release = Model['SharedServerFleetRelease'];
type Publishers = NonNullable<ReturnType<typeof runnerNativeTrust>>['publishers'];

type Installed = { release: Release; native: NativePackage };
type RollbackReason = 'native_install_failed' | 'candidate_health_failed' | 'candidate_health_unavailable';
type UpdateIntent = { assignment: Assignment; previous: Installed } & (
  { phase: 'prepared' | 'requesting_apply' | 'installing' } | { phase: 'restoring'; reason: RollbackReason });
type UpdateOutcome = { assignment: Assignment; status: 'verified' | 'rolled_back' };
type RecordedRollback = { assignmentId: string; attemptedVersion: string; restoredVersion: string; reason: RollbackReason };
export type FleetUpdaterState = { generation: number; installed: Installed; intent?: UpdateIntent; outcome?: UpdateOutcome;
  lastRollback?: RecordedRollback };
type LocalUpdater = {
  save(state: FleetUpdaterState): Promise<void>;
  /** Fetch and retain the exact verified package before any package manager writes. */
  retain(pkg: NativePackage): Promise<void>;
  install(pkg: NativePackage): Promise<void>;
  /** Independent readback checks the package, runner heartbeat eligibility and proxy continuity. */
  healthy(installed: Installed): Promise<boolean>;
  report(assignment: Assignment, status: 'draining' | 'applying' | 'verified' | 'rolled_back' | 'blocked'): Promise<void>;
  activeWrites(): Promise<boolean>;
};

const matches = (left: unknown, right: unknown) => runnerDocumentDigest(left) === runnerDocumentDigest(right);

export function acceptedFleetUpdate(spec: SpecDocument, envelope: string, local: {
  fleetId: string; runnerId: string; bindingRevision: number; issuerKey: string; state: FleetUpdaterState;
}, now: number) {
  const payload = verifyFleetUpdate(envelope, local.issuerKey);
  if (!validateAgainst(spec, { $ref: '#/components/schemas/SharedServerFleetUpdateAssignment' }, payload).ok) return;
  const assignment = payload as Assignment;
  const { desiredRelease, nativePackage } = assignment;
  if (assignment.fleetId !== local.fleetId || assignment.runnerId !== local.runnerId ||
      assignment.bindingRevision !== local.bindingRevision || assignment.generation <= local.state.generation ||
      assignment.previousArtifactDigest !== local.state.installed.native.artifactDigest || Date.parse(assignment.expiresAt) <= now ||
      nativePackage.platform !== local.state.installed.native.platform || nativePackage.integrationReleaseId !== desiredRelease.integrationReleaseId ||
      nativePackage.bundleDigest !== desiredRelease.bundleDigest || nativePackage.descriptorDigest !== desiredRelease.nativeDescriptorDigest ||
      nativePackage.protocol !== desiredRelease.protocol) return;
  const pending = local.state.intent?.assignment;
  if (pending && !matches({ ...pending, expiresAt: assignment.expiresAt }, assignment)) return;
  return assignment;
}

async function boundedAsset(source: string, origin: string, limit: number, request: typeof fetch) {
  const response = await fetchNativeRunnerAsset(new URL(origin), new URL(source), AbortSignal.timeout(120_000), request);
  if (!response.ok || !response.body || Number(response.headers.get('Content-Length') ?? 0) > limit) {
    await response.body?.cancel();
    throw new Error('The retained Server release artifact is unavailable');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > limit) throw new Error('The Server release artifact is too large');
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel();
  }
  return Buffer.concat(chunks);
}

export async function verifiedRunnerUpdateBytes(pkg: NativePackage, publishers: Publishers, request: typeof fetch = fetch) {
  const publisher = nativePublisherForAsset(publishers, pkg.publisherKeyId, pkg.artifact);
  if (!publisher) throw new Error('The installation does not trust the native Server publisher');
  const [bytes, signature] = await Promise.all([
    boundedAsset(pkg.artifact, publisher.origin, 134217728, request),
    boundedAsset(pkg.artifact + '.sig', publisher.origin, 64, request),
  ]);
  if (signature.length !== 64 || runnerDigest(bytes) !== pkg.artifactDigest ||
      !verify(null, bytes, runnerPublicKey(publisher.key), signature)) throw new Error('The native Server package failed verification');
  return bytes;
}

/** An intent can enter installing only after the issuer accepts draining and applying. */
export async function fleetUpdateToRun(state: FleetUpdaterState, current: () => Promise<Assignment | undefined>) {
  const intent = state.intent;
  return state.outcome?.assignment ??
    (intent?.phase === 'installing' || intent?.phase === 'restoring' ? intent.assignment : await current());
}

/** The host-local service serializes this operation. Durable phase precedes every package-manager write. */
export async function convergeFleetRunner(state: FleetUpdaterState, assignment: Assignment, updater: LocalUpdater) {
  if (state.outcome) {
    await updater.report(state.outcome.assignment, state.outcome.status);
    const { outcome, ...terminal } = state;
    await updater.save(terminal);
    return state.outcome.status;
  }
  const desired = { release: assignment.desiredRelease, native: assignment.nativePackage };
  let intent = state.intent;
  if (!intent || intent.phase === 'prepared') {
    await updater.report(assignment, 'draining');
    if (await updater.activeWrites()) return 'draining';
    try {
      await updater.retain(state.installed.native);
      await updater.retain(assignment.nativePackage);
    } catch {
      await updater.report(assignment, 'blocked');
      return 'blocked';
    }
    intent = { assignment, previous: state.installed, phase: 'requesting_apply' };
    // A runner may claim work just ahead of draining. Recheck after fetching the artifacts.
    if (await updater.activeWrites()) return 'draining';
    await updater.save({ ...state, intent });
  }
  if (intent.phase === 'requesting_apply') {
    await updater.report(assignment, 'applying');
    await updater.save({ ...state, intent: { ...intent, assignment, phase: 'installing' } });
  }

  const previous = state.intent?.previous ?? state.installed;
  const restoring = state.intent?.phase === 'restoring' ? state.intent : undefined;
  const reason = restoring?.reason ?? await applyCandidate();
  if (!reason) {
    await complete(desired, 'verified');
    return 'verified';
  }
  if (!restoring) {
    await updater.save({ ...state, intent: { assignment, previous, phase: 'restoring', reason } });
  }

  try {
    const alreadyRestored = restoring && await updater.healthy(previous).catch(() => false);
    if (!alreadyRestored) {
      await updater.install(previous.native);
      if (!await updater.healthy(previous)) throw new Error('The previous runner failed readback');
    }
  } catch {
    await updater.report(assignment, 'blocked');
    return 'blocked';
  }
  await complete(previous, 'rolled_back', { assignmentId: assignment.id, attemptedVersion: desired.release.version,
    restoredVersion: previous.release.version, reason });
  return 'rolled_back';

  async function applyCandidate(): Promise<RollbackReason | undefined> {
    if (state.intent?.phase === 'installing' && await updater.healthy(desired).catch(() => false)) return;
    try {
      await updater.install(desired.native);
    } catch {
      return 'native_install_failed';
    }
    try {
      return await updater.healthy(desired) ? undefined : 'candidate_health_failed';
    } catch {
      return 'candidate_health_unavailable';
    }
  }

  async function complete(installed: Installed, status: UpdateOutcome['status'], lastRollback = state.lastRollback) {
    const terminal = { generation: assignment.generation, installed, ...(lastRollback ? { lastRollback } : {}) };
    await updater.save({ ...terminal, outcome: { assignment, status } });
    await updater.report(assignment, status);
    await updater.save(terminal);
  }
}
