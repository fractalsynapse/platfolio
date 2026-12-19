import { randomBytes, randomUUID, verify, type KeyObject } from 'node:crypto';
import {
  runnerDigest, runnerDocumentDigest, runnerFingerprint, runnerPublicKey, signRunnerInstallProfile,
  type RunnerSchemas as Model,
} from './server-runner-wire.ts';
import type { RunnerDnsChallengeRecord } from '../../../../packages/contracts/src/runner-dns-challenge.ts';
import type { CertificateRenewals } from './certificate-renewals.ts';
import type { FleetDelegationJournal } from './delegation.ts';
import type { SharedServerFleetJournal } from './shared-server-fleet.ts';
import type { ServerFabricPlacements } from './server-fabric-placement.ts';
import { discoveryCredentialDigests, newRunnerDiscovery, type RunnerDiscoveryState } from './server-runner-discovery.ts';

const day = 24 * 60 * 60_000;
const stamp = (value: number) => new Date(value).toISOString();
const credentialVerifier = (credential: string) => runnerDigest(credential);
const conflict = { status: 409 } as const;
const denied = { status: 401 } as const;
const missing = { status: 404 } as const;
const stale = { status: 412 } as const;

type Profile = Model['ServerRunnerInstallProfile'];
type Receipt = Model['ServerRunnerProfileReceipt'];
type Enrollment = Model['ServerRunnerProfileEnrollment'];
type Challenge = { input: Enrollment; expiresAt: number; nonce: string };
type Issuance = {
  profile: Profile;
  verifier?: string;
  expiresAt: number;
  challenges: Record<string, Challenge>;
  replay?: { digest: string; expiresAt: number; receipt: Receipt };
};
type ManagedRunner = {
  receipt: Receipt;
  target: Model['ServerRunnerProfileTarget'];
  key: string;
  host: Model['ServerRunnerHost'];
  observed?: Model['ServerRunnerProfileHeartbeat'];
  receiptEvidenceAt?: number;
  certificateRenewalCapable?: boolean;
};

export type StoredRunnerDnsProof = {
  runnerId: string;
  bindingRevision: number;
  installProfileDigest: string;
  requestDigest: string;
  record?: RunnerDnsChallengeRecord;
  state: 'creating' | 'present' | 'removed';
};

export type ManagedServerRunners = {
  discovery: RunnerDiscoveryState;
  dnsProofs: Record<string, StoredRunnerDnsProof>;
  fabrics: Record<string, Model['ServerFabric']>;
  rollouts: Record<string, Model['ServerRunnerRollout']>;
  issuances: Record<string, Issuance>;
  runners: Record<string, ManagedRunner>;
  placements: ServerFabricPlacements;
  sharedFleet?: SharedServerFleetJournal;
  certificateRenewals?: CertificateRenewals;
  fleetDelegationInbox?: FleetDelegationJournal;
  fleetDelegationRelay?: FleetDelegationJournal;
  fleetRelayOrigin?: string;
  fleetOfferLinkRevisions?: Record<string, string>;
  fleetRelayedOperations?: Record<string, true>;
  fleetDelegationOutbox?: Record<string, Model['SharedServerFleetDelegationDecision']>;
  fleetOfferById?: Record<string, { digest: string; revision: number }>;
  tls?: Model['ServerRunnerTlsPolicy'];
  tlsOverrides: Record<string, Model['ServerRunnerTlsOverride']>;
  installerRequests: Record<string, { digest: string; revision: number; expiresAt: number }>;
};

export function managedServerRunners(value?: Partial<ManagedServerRunners>): ManagedServerRunners {
  return { discovery: newRunnerDiscovery(), dnsProofs: {}, fabrics: {}, rollouts: {}, issuances: {}, runners: {}, placements: {}, tlsOverrides: {}, installerRequests: {}, ...value };
}

export function managedCredentialDigests(state: ManagedServerRunners, now: number) {
  return [...discoveryCredentialDigests(state.discovery, now), ...Object.values(state.issuances).flatMap(issuance =>
    issuance.verifier && issuance.expiresAt > now && (!issuance.replay || issuance.replay.expiresAt > now) ? [issuance.verifier] : [])];
}

export function openManagedRollout(state: ManagedServerRunners, operationId: string, plan: Model['Plan'], scope: Model['ServerRunnerIssuerScope']) {
  const details = plan.serverRunnerRollout;
  if (!details || plan.scope.installationId !== scope.installationId || plan.scope.teamId !== scope.teamId) return;
  const existing = state.rollouts[operationId];
  if (existing) return existing;
  const current = state.fabrics[details.fabricId];
  if (current?.revision !== details.fabricRevision || plan.blockers.length) return;
  const firstWave = details.waves[0];
  if (!firstWave || !details.targets.every(target => target.scope.installationId === scope.installationId &&
    target.scope.installationRole === scope.installationRole && target.scope.teamId === scope.teamId && target.fabricId === current.id &&
    target.tlsPolicyRevision === (state.tls?.revision ?? 0) &&
    target.tlsOverrideRevision === (target.runnerId ? state.tlsOverrides[target.runnerId]?.revision ?? 0 : 0))) return;
  const rollout: Model['ServerRunnerRollout'] = { id: operationId, planId: plan.id, scope, fabricId: current.id, revision: 1,
    state: 'awaiting_install', currentWave: 1, waves: details.waves, targets: details.targets.map(target =>
      ({ target, state: firstWave.includes(target.label) ? 'eligible' : 'waiting_wave' })) };
  state.rollouts[operationId] = rollout;
  return rollout;
}

function findTarget(state: ManagedServerRunners, lookup: (target: Model['ServerRunnerRolloutTarget']) => boolean) {
  for (const rollout of Object.values(state.rollouts)) {
    const target = rollout.targets.find(lookup);
    if (target) return { rollout, target };
  }
}

function advanceWave(rollout: Model['ServerRunnerRollout']) {
  const open = rollout.waves[rollout.currentWave - 1];
  if (!open || !rollout.targets.filter(target => open.includes(target.target.label)).every(target => target.state === 'ready')) return;
  const next = rollout.waves[rollout.currentWave];
  if (!next) { rollout.state = 'succeeded'; return; }
  rollout.currentWave++;
  rollout.state = 'awaiting_install';
  for (const target of rollout.targets.filter(row => next.includes(row.target.label))) target.state = 'eligible';
}

type InstallerResult = { status: 201; body: Model['ServerRunnerInstallBatch'] } | typeof missing | typeof stale | typeof conflict;

export function prepareManagedInstallers(state: ManagedServerRunners, rolloutId: string, plan: Model['Plan'], input: Model['ServerRunnerInstallerWrite'],
  requestKey: string, key: KeyObject, now: number): InstallerResult {
  const rollout = state.rollouts[rolloutId];
  if (!rollout) return missing;
  if (rollout.planId !== plan.id || !plan.serverRunnerRollout) return stale;
  const request = runnerDocumentDigest([rolloutId, requestKey]);
  const digest = runnerDocumentDigest(input);
  for (const [id, record] of Object.entries(state.installerRequests)) if (record.expiresAt <= now) delete state.installerRequests[id];
  const prior = state.installerRequests[request];
  if (prior) return prior.digest === digest ? { status: 201, body: { rolloutRevision: prior.revision, installers: [] } } : conflict;
  if (rollout.revision !== input.expectedRolloutRevision || rollout.state === 'cancelled') return stale;
  const targets = input.targetIds.map(id => rollout.targets.find(row => row.target.targetId === id));
  if (targets.some(row => !row || !['eligible', 'installer_prepared'].includes(row.state) || !rollout.waves[rollout.currentWave - 1]?.includes(row.target.label))) {
    return conflict;
  }
  const expiresAt = now + day;
  const revision = rollout.revision + 1;
  const installers = targets.map(row => {
    const target = row!;
    const profile = signRunnerInstallProfile({ rolloutId, rolloutRevision: revision, planDigest: plan.digest,
      action: plan.serverRunnerRollout!.action, target: target.target, expiresAt: stamp(expiresAt) }, key);
    const credential = target.target.runnerId ? undefined : randomBytes(32).toString('base64url');
    state.issuances[target.target.targetId] = { profile, expiresAt, challenges: {}, ...(credential ? { verifier: credentialVerifier(credential) } : {}) };
    target.state = 'installer_prepared';
    target.installProfileDigest = profile.installProfileDigest;
    target.downloadExpiresAt = stamp(expiresAt);
    return { targetId: target.target.targetId, profile, fileName: 'platfolio-runner-' + target.target.label + '.sh',
      ...(credential ? { enrollmentCredential: credential } : {}) };
  });
  state.installerRequests[request] = { digest, revision, expiresAt };
  rollout.revision = revision;
  return { status: 201, body: { rolloutRevision: revision, installers } };
}

function challengeTranscript(target: Model['ServerRunnerProfileTarget'], digest: string, revision: number, id: string, challenge: Challenge) {
  return Buffer.from(JSON.stringify(['platfolio-server-profile-enrollment-v1', target.api, target.scope, target.targetId,
    digest, revision, id, stamp(challenge.expiresAt), challenge.nonce, runnerDocumentDigest(challenge.input)]));
}

function targetRevision(issuance: Issuance) {
  return (JSON.parse(Buffer.from(issuance.profile.payload, 'base64url').toString()) as Model['ServerRunnerInstallProfilePayload']).rolloutRevision;
}

function forCredential(state: ManagedServerRunners, credential: string, now: number) {
  const verifier = credentialVerifier(credential);
  const issued = Object.entries(state.issuances).find(([, issuance]) => issuance.verifier === verifier && issuance.expiresAt > now);
  if (!issued) return;
  const [targetId, issuance] = issued;
  const result = findTarget(state, row => row.target.targetId === targetId);
  if (result && result.rollout.state !== 'cancelled') return { ...result, issuance };
}

export function challengeManagedRunner(state: ManagedServerRunners, credential: string, input: Enrollment, now: number) {
  const found = forCredential(state, credential, now);
  if (!found || found.issuance.replay || found.target.state !== 'installer_prepared') return denied;
  const { target, issuance } = found;
  const match = target.target;
  if (input.installProfileDigest !== issuance.profile.installProfileDigest || input.host.hostname !== match.hostname ||
      input.privateAddress !== match.privateAddress || input.host.workspaceDomain !== match.workspaceDomain ||
      input.host.distribution + '-' + input.host.architecture !== match.package.platform ||
      match.expectedHostKey && runnerFingerprint(input.signingPublicKey) !== match.expectedHostKey) return denied;
  runnerPublicKey(input.signingPublicKey);
  for (const [id, challenge] of Object.entries(issuance.challenges)) if (challenge.expiresAt <= now) delete issuance.challenges[id];
  if (Object.keys(issuance.challenges).length >= 5) return { status: 429 } as const;
  const id = randomUUID();
  const challenge: Challenge = { input, expiresAt: Math.min(issuance.expiresAt, now + 120_000), nonce: randomBytes(32).toString('base64url') };
  issuance.challenges[id] = challenge;
  return { status: 201, body: { id, scope: match.scope, targetId: match.targetId, expiresAt: stamp(challenge.expiresAt),
    signingBytes: challengeTranscript(match, input.installProfileDigest, targetRevision(issuance), id, challenge).toString('base64url') } } as const;
}

export function registerManagedRunner(state: ManagedServerRunners, credential: string,
  proof: Model['ServerRunnerEnrollmentProof'], requestKey: string, now: number) {
  const found = forCredential(state, credential, now);
  if (!found) return denied;
  const { rollout, target, issuance } = found;
  const digest = runnerDocumentDigest([proof, requestKey]);
  if (issuance.replay) return issuance.replay.digest === digest && issuance.replay.expiresAt > now
    ? { status: 201, body: issuance.replay.receipt } as const : conflict;
  const challenge = issuance.challenges[proof.challengeId];
  if (!challenge || challenge.expiresAt <= now || target.state !== 'installer_prepared') return denied;
  const key = challenge.input.signingPublicKey;
  const fingerprint = runnerFingerprint(key);
  const transcript = challengeTranscript(target.target, issuance.profile.installProfileDigest, targetRevision(issuance), proof.challengeId, challenge);
  const bytes = Buffer.from(proof.signature, 'base64url');
  if (bytes.toString('base64url') !== proof.signature || !verify(null, transcript, runnerPublicKey(key), bytes)) return denied;
  if (Object.values(state.runners).some(runner => !['revoked', 'rejected'].includes(runner.receipt.state) &&
      (runner.key === key || runner.target.privateAddress === target.target.privateAddress ||
        runner.target.workspaceDomain === target.target.workspaceDomain))) return conflict;
  const runnerId = randomUUID();
  const trusted = target.target.expectedHostKey === fingerprint;
  const receipt: Receipt = { scope: rollout.scope, targetId: target.target.targetId, runnerId, fingerprint,
    installProfileDigest: issuance.profile.installProfileDigest, state: trusted ? 'checking' : 'pending_approval',
    ...(trusted ? { bindingRevision: 1 } : {}) };
  state.runners[runnerId] = { receipt, target: target.target, key, host: challenge.input.host };
  issuance.replay = { digest, receipt: structuredClone(receipt), expiresAt: challenge.expiresAt };
  issuance.challenges = {};
  target.runnerId = runnerId;
  target.fingerprint = fingerprint;
  target.state = receipt.state === 'checking' ? 'checking' : 'pending_approval';
  target.reviewDigest = runnerDocumentDigest([receipt, challenge.input, rollout.planId]);
  delete target.downloadExpiresAt;
  rollout.state = 'checking';
  rollout.revision++;
  return { status: 201, body: receipt } as const;
}

export function decideManagedRunner(state: ManagedServerRunners, rolloutId: string, targetId: string, decision: Model['ServerRunnerRegistrationDecision']) {
  const rollout = state.rollouts[rolloutId];
  const target = rollout?.targets.find(row => row.target.targetId === targetId);
  const row = target?.runnerId && state.runners[target.runnerId];
  if (!rollout || !target || !row) return missing;
  if (rollout.state === 'cancelled' || target.state !== 'pending_approval' || target.reviewDigest !== decision.expectedDigest) return stale;
  const policy = state.tlsOverrides[row.receipt.runnerId];
  if (target.target.tlsPolicyRevision !== (state.tls?.revision ?? 0) ||
      target.target.tlsOverrideRevision !== (policy?.revision ?? 0)) return stale;
  if (decision.action === 'approve' && decision.keyFingerprint !== row.receipt.fingerprint) return stale;
  row.receipt.state = decision.action === 'approve' ? 'checking' : 'rejected';
  if (row.receipt.state === 'checking') row.receipt.bindingRevision = 1;
  target.state = row.receipt.state;
  if (target.state === 'rejected') rollout.state = 'paused';
  rollout.revision++;
  return { status: 200, body: target } as const;
}

export function heartbeatManagedRunner(state: ManagedServerRunners, runnerId: string, input: Model['ServerRunnerProfileHeartbeat'], now: number) {
  const runner = state.runners[runnerId];
  if (!runner || !['checking', 'ready', 'failed'].includes(runner.receipt.state)) return denied;
  const { receipt, target } = runner;
  if (receipt.bindingRevision !== input.bindingRevision || receipt.installProfileDigest !== input.installProfileDigest ||
      target.privateAddress !== input.privateAddress || target.package.artifactDigest !== input.artifactDigest) return stale;
  if (Date.parse(input.capacity.observedAt) > now + 5000) return stale;
  const result = findTarget(state, row => row.target.targetId === target.targetId);
  if (!result || result.rollout.state === 'cancelled') return stale;
  runner.observed = input;
  runner.receiptEvidenceAt = now;
  const ready = Object.values(input.preflight).every(check => check === 'passed') &&
    (input.tls.state === 'verified' || input.tls.state === 'renewal_blocked' && receipt.state === 'ready') &&
    Date.parse(input.tls.validUntil ?? '') > now;
  receipt.state = ready ? 'ready' : 'checking';
  if (result.target.state !== receipt.state) result.rollout.revision++;
  result.target.state = receipt.state;
  result.target.tls = input.tls;
  result.target.observedCapacity = input.capacity;
  if (ready) {
    result.target.completedAt ??= stamp(now);
    advanceWave(result.rollout);
  }
  return { status: 200, body: receipt } as const;
}
