import { randomBytes, randomUUID, verify, type KeyObject } from 'node:crypto';
import type { ManagedServerRunners } from './managed-server-runners.ts';
import {
  defaultRunnerFleet, privateDiscoveryAddress, runnerDigest, runnerDiscoveryMatrix, runnerDiscoveryProtocol, runnerDocumentDigest, runnerFingerprint, runnerPublicKey,
  signRunnerDiscoveryProfile, signRunnerInstallProfile, type RunnerSchemas as Model,
} from './server-runner-wire.ts';

type Profile = Model['ServerRunnerDiscoveryInstallerProfile'];
type Input = Model['ServerRunnerDiscoveryEnrollment'];
type View = Model['ServerRunnerDiscoveryRegistration'];
type Receipt = Model['ServerRunnerProfileReceipt'];
type Challenge = { input: Input; nonce: string; expiresAt: number; targetId?: string };
export type FleetEnrollment = {
  id: string;
  verifier: string;
  generation: number;
  expiresAt: string;
  rolloutId: string;
  activationRevision?: number;
  registrationCount: number;
};
type HostRedemption = { digest: string; receipt: Receipt; expiresAt: number };
type Issuance = {
  id: string;
  profile: Profile;
  profileDigest: string;
  challenges: Record<string, Challenge>;
  replay?: { digest: string; receipt: Receipt };
  fleetEnrollment?: { releaseId: string; activationRevision?: number; redemptions: Record<string, HostRedemption> };
};
type Registration = {
  profile: Profile;
  receipt: Receipt;
  key: string;
  host: Input['host'];
  decision?: { actor: string; at: string; reason?: string };
  approvedProfile?: Model['ServerRunnerInstallProfile'];
};
export type RunnerDiscoveryState = {
  defaultFleet?: Model['ServerFabric'];
  requests: Record<string, { id: string; digest: string; expiresAt: number }>;
  issuances: Record<string, Issuance>;
  registrations: Record<string, Registration>;
};

const stamp = (value: number) => new Date(value).toISOString();
const day = 24 * 60 * 60_000;
const denied = { status: 401 } as const;
const conflict = { status: 409 } as const;
const stale = { status: 412 } as const;
const missing = { status: 404 } as const;

export const newRunnerDiscovery = (): RunnerDiscoveryState => ({ requests: {}, issuances: {}, registrations: {} });

export function runnerFabric(state: ManagedServerRunners, id: string) {
  if (state.sharedFleet?.id === id) return { id, scope: state.sharedFleet.owner, revision: state.sharedFleet.revision,
    runnerCount: 0, settings: { name: 'Server fleet', network: 'lan' as const, privateRanges: [] } };
  return id === defaultRunnerFleet ? state.discovery.defaultFleet : state.fabrics[id];
}

export function discoveryCredentialDigests(state: RunnerDiscoveryState, now: number) {
  for (const [id, issuance] of Object.entries(state.issuances)) {
    if (Date.parse(issuance.profile.expiresAt) <= now) delete state.issuances[id];
  }
  for (const [id, request] of Object.entries(state.requests)) {
    if (request.expiresAt <= now) delete state.requests[id];
  }
  return Object.keys(state.issuances);
}

export function prepareRunnerDiscovery(state: ManagedServerRunners, input: Model['ServerRunnerDiscoveryInstallerInput'],
  profile: Omit<Profile, 'protocol' | 'fabricId' | 'issuedAt' | 'expiresAt'>, requestKey: string, key: KeyObject, now: number, credentialFor: () => string = () => randomBytes(32).toString('base64url')) {
  const discovery = state.discovery;
  const digest = runnerDocumentDigest(input);
  discoveryCredentialDigests(discovery, now);
  const saved = discovery.requests[requestKey];
  if (saved) return saved.digest === digest ? {
    status: 201, body: { id: saved.id, installers: [] } satisfies Model['ServerRunnerDiscoveryInstallerBatch'],
  } as const : conflict;
  const fabricId = input.fabricId ?? defaultRunnerFleet;
  if (fabricId !== defaultRunnerFleet && !runnerFabric(state, fabricId)) return missing;
  if (!runnerDiscoveryMatrix(profile.packages)) return { status: 422, reason: 'Enable a reviewed Server release with discovery installers for all supported platforms.' } as const;
  if (Object.keys(discovery.issuances).length + input.count > 500) return { status: 429 } as const;
  if (fabricId === defaultRunnerFleet && !discovery.defaultFleet) {
    // Existing fabric and placement contracts require network metadata. Discovery does not use these
    // compatibility values to select interfaces or authorize a host.
    discovery.defaultFleet = { id: fabricId, scope: profile.scope, revision: 1, runnerCount: 0,
      settings: { name: 'Default fleet', network: 'lan', privateRanges: ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', 'fc00::/7'] } };
  }
  const id = randomUUID();
  const expiresAt = now + day;
  const signed = signRunnerDiscoveryProfile({ ...profile, protocol: runnerDiscoveryProtocol, fabricId,
    issuedAt: stamp(now), expiresAt: stamp(expiresAt) }, key);
  const installers = Array.from({ length: input.count }, (_, index) => {
    const enrollmentCredential = credentialFor();
    discovery.issuances[runnerDigest(enrollmentCredential)] = { id: randomUUID(), profile: signed.profile,
      profileDigest: signed.profileDigest, challenges: {} };
    return { ...signed, enrollmentCredential, fileName: 'platfolio-runner-' + (index + 1) + '.sh' };
  });
  discovery.requests[requestKey] = { id, digest, expiresAt };
  return { status: 201, body: { id, installers } satisfies Model['ServerRunnerDiscoveryInstallerBatch'] } as const;
}

export function currentFleetEnrollment(state: ManagedServerRunners, now: number) {
  const fleet = state.sharedFleet;
  const grant = fleet?.enrollment;
  if (!grant || grant.rolloutId !== fleet.desiredRolloutId || grant.activationRevision !== fleet.activationRevision ||
      Date.parse(grant.expiresAt) <= now || !state.discovery.issuances[grant.verifier]?.fleetEnrollment) return;
  return grant;
}

export function fleetEnrollmentPin(state: ManagedServerRunners, verifier: string) {
  return state.discovery.issuances[verifier]?.fleetEnrollment;
}

export function openFleetEnrollment(state: ManagedServerRunners, id: string, verifier: string,
  issuer: string, api: string, packages: Profile['packages'], key: KeyObject, now: number) {
  const fleet = state.sharedFleet;
  const rolloutId = fleet?.desiredRolloutId;
  const releaseId = rolloutId && fleet?.rollouts[rolloutId]?.desired.release.integrationReleaseId;
  if (!fleet || !rolloutId || !releaseId || !runnerDiscoveryMatrix(packages) ||
      packages.some(pkg => pkg.integrationReleaseId !== releaseId)) return;
  discoveryCredentialDigests(state.discovery, now);
  if (Object.keys(state.discovery.issuances).length >= 500 || state.discovery.issuances[verifier]) return;
  const signed = signRunnerDiscoveryProfile({ protocol: runnerDiscoveryProtocol, issuer, api, scope: fleet.owner,
    fabricId: fleet.id, packages, issuedAt: stamp(now), expiresAt: stamp(now + 7 * day) }, key);
  const activation = fleet.activationRevision === undefined ? {} : { activationRevision: fleet.activationRevision };
  const grant: FleetEnrollment = { id, verifier, generation: (fleet.enrollment?.generation ?? 0) + 1,
    expiresAt: signed.profile.expiresAt, rolloutId, registrationCount: 0, ...activation };
  state.discovery.issuances[verifier] = { id, profile: signed.profile, profileDigest: signed.profileDigest,
    challenges: {}, fleetEnrollment: { releaseId, redemptions: {}, ...activation } };
  fleet.enrollment = grant;
  return grant;
}

export function fleetEnrollmentProfile(state: ManagedServerRunners, grant: FleetEnrollment, key: KeyObject) {
  const issuance = state.discovery.issuances[grant.verifier];
  if (!issuance) return;
  return signRunnerDiscoveryProfile(issuance.profile, key);
}

function discoveryTranscript(issuance: Issuance, id: string, challenge: Challenge) {
  const { api, scope, fabricId } = issuance.profile;
  return Buffer.from(JSON.stringify([runnerDiscoveryProtocol, api, scope, fabricId, challenge.targetId ?? issuance.id, issuance.profileDigest,
    id, stamp(challenge.expiresAt), challenge.nonce, runnerDocumentDigest(challenge.input)]));
}

function discoveryPackage(profile: Profile, host: Input['host']) {
  return profile.packages.find(pkg => pkg.platform === host.distribution + '-' + host.architecture && pkg.artifactDigest === host.artifactDigest);
}

function usableIssuance(state: ManagedServerRunners, credential: string, now: number) {
  const issuance = state.discovery.issuances[runnerDigest(credential)];
  return issuance && Date.parse(issuance.profile.expiresAt) > now ? issuance : undefined;
}

export function challengeDiscoveredRunner(state: ManagedServerRunners, credential: string, input: Input, now: number) {
  const issuance = usableIssuance(state, credential, now);
  const { host } = input;
  if (!issuance || issuance.replay || input.installProfileDigest !== issuance.profileDigest ||
      !discoveryPackage(issuance.profile, host) || !host.addresses.every(privateDiscoveryAddress) ||
      host.listenerAddress && !host.addresses.includes(host.listenerAddress)) return denied;
  if (issuance.fleetEnrollment && currentFleetEnrollment(state, now)?.verifier !== runnerDigest(credential)) return denied;
  try { runnerPublicKey(input.signingPublicKey); } catch { return denied; }
  for (const [id, challenge] of Object.entries(issuance.challenges)) if (challenge.expiresAt <= now) delete issuance.challenges[id];
  const response = (id: string, challenge: Challenge) => ({ status: 201, body: { id, targetId: challenge.targetId ?? issuance.id,
    scope: issuance.profile.scope, expiresAt: stamp(challenge.expiresAt),
    signingBytes: discoveryTranscript(issuance, id, challenge).toString('base64url') } } as const);
  if (issuance.fleetEnrollment) {
    if (registeredKey(state, input.signingPublicKey)) return conflict;
    const resumed = Object.entries(issuance.challenges).find(([, value]) => value.input.signingPublicKey === input.signingPublicKey);
    if (resumed) return runnerDocumentDigest(resumed[1].input) === runnerDocumentDigest(input) ? response(...resumed) : conflict;
  }
  if (Object.keys(issuance.challenges).length >= (issuance.fleetEnrollment ? 100 : 5)) return { status: 429 } as const;
  const id = randomUUID();
  const challenge: Challenge = { input, expiresAt: Math.min(Date.parse(issuance.profile.expiresAt), now + 120_000),
    nonce: randomBytes(32).toString('base64url'), ...(issuance.fleetEnrollment ? { targetId: randomUUID() } : {}) };
  issuance.challenges[id] = challenge;
  return response(id, challenge);
}

function registeredKey(state: ManagedServerRunners, key: string) {
  return Object.values(state.discovery.registrations).some(row => row.key === key) ||
    Object.values(state.runners).some(row => row.key === key);
}

export function registerDiscoveredRunner(state: ManagedServerRunners, credential: string,
  proof: Model['ServerRunnerEnrollmentProof'], requestKey: string, now: number) {
  const issuance = usableIssuance(state, credential, now);
  if (!issuance) return;
  const digest = runnerDocumentDigest([proof, requestKey]);
  if (issuance.replay) return issuance.replay.digest === digest ? { status: 201, body: issuance.replay.receipt } as const : conflict;
  const shared = issuance.fleetEnrollment;
  const redemption = shared?.redemptions[proof.challengeId];
  if (redemption && redemption.expiresAt > now) {
    return redemption.digest === digest ? { status: 201, body: redemption.receipt } as const : conflict;
  }
  const grant = shared ? currentFleetEnrollment(state, now) : undefined;
  if (shared && grant?.verifier !== runnerDigest(credential)) return denied;
  const challenge = issuance.challenges[proof.challengeId];
  if (!challenge || challenge.expiresAt <= now) return denied;
  const { signingPublicKey: key, host } = challenge.input;
  const signature = Buffer.from(proof.signature, 'base64url');
  if (signature.length !== 64 || signature.toString('base64url') !== proof.signature ||
      !verify(null, discoveryTranscript(issuance, proof.challengeId, challenge), runnerPublicKey(key), signature)) return denied;
  if (registeredKey(state, key)) return conflict;
  const runnerId = challenge.targetId ?? issuance.id;
  const receipt: Receipt = { scope: issuance.profile.scope, runnerId, targetId: runnerId, installProfileDigest: issuance.profileDigest,
    fingerprint: runnerFingerprint(key), state: 'pending_approval' };
  state.discovery.registrations[runnerId] = { profile: issuance.profile, receipt, key, host };
  if (shared && grant) {
    delete issuance.challenges[proof.challengeId];
    for (const [id, entry] of Object.entries(shared.redemptions)) if (entry.expiresAt <= now) delete shared.redemptions[id];
    shared.redemptions[proof.challengeId] = { digest, receipt, expiresAt: challenge.expiresAt };
    grant.registrationCount++;
  } else {
    issuance.replay = { digest, receipt };
    issuance.challenges = {};
  }
  return { status: 201, body: receipt } as const;
}

export const providedRunnerCertificate = { mode: 'existing_certificate', certificateSlot: 'server-cert', keySlot: 'server-key' } as const;
const domain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
export const discoveryAcmeAuthority: NonNullable<Model['ServerRunnerProfileTarget']['acmeAuthority']> = {
  directory: 'https://acme-v02.api.letsencrypt.org/directory',
  agreement: 'https://letsencrypt.org/documents/LE-SA-v1.8-July-06-2026.pdf',
  agreementDigest: 'sha256:c1eada0acf76df53dc00cf2396f2ed26d966552c953881dd39ceb2e28c135759',
};

export function discoveredRunnerProposal(state: ManagedServerRunners, id: string) {
  const row = state.discovery.registrations[id];
  if (!row) return;
  const { host, profile, receipt } = row;
  const active = state.runners[id];
  const tls = active?.target.tls ?? state.tls?.defaultPreference ?? providedRunnerCertificate;
  const revision = active?.target.tlsPolicyRevision ?? state.tls?.revision ?? 0;
  const hostname = host.hostname.toLowerCase();
  const label = hostname.split('.')[0]!;
  const proposed = active?.target.workspaceDomain ?? (tls.mode === 'dns_01' && !hostname.endsWith('.' + tls.zoneName) ?
    label + '.' + tls.zoneName : hostname);
  const workspaceDomain = proposed.length <= 190 && domain.test(proposed) ? proposed : undefined;
  const collision = Object.values(state.runners).some(other => other !== active && !['revoked', 'rejected'].includes(other.receipt.state) &&
    (other.target.workspaceDomain === workspaceDomain || other.target.fabricId === profile.fabricId &&
      other.target.privateAddress === host.listenerAddress));
  const firstBlocker = !host.listenerAddress ? 'Select a unique private listener on the server and register again.' : !workspaceDomain ?
    'Choose a team DNS policy or use a fully qualified hostname and a local wildcard certificate.' : collision ?
    'This listener or certificate suffix already belongs to a runner. Review the existing runner or correct the new server.' : undefined;
  const current = active?.receipt.state ?? receipt.state;
  const view: View = { id, fabricId: profile.fabricId, host, fingerprint: receipt.fingerprint,
    state: current === 'failed' || current === 'pending_approval' && firstBlocker ? 'blocked' : current,
    reviewDigest: runnerDocumentDigest([receipt, host, workspaceDomain, tls, revision, tls.mode === 'dns_01' ? discoveryAcmeAuthority : null]),
    ...(workspaceDomain ? { proposedWorkspaceDomain: workspaceDomain } : {}),
    ...(firstBlocker && current === 'pending_approval' ? { firstBlocker: { code: 'verification_required', message: firstBlocker } } : {}) };
  return { row, view, tls, revision, label, workspaceDomain, collision };
}

export function decideDiscoveredRunner(state: ManagedServerRunners, id: string, decision: Model['ServerRunnerRegistrationDecision'],
  actor: string, key: KeyObject, now: number) {
  const proposal = discoveredRunnerProposal(state, id);
  if (!proposal) return missing;
  const { row, view, tls, revision, label, workspaceDomain } = proposal;
  if (row.receipt.state !== 'pending_approval' || state.runners[id] || view.reviewDigest !== decision.expectedDigest) return stale;
  if (decision.action === 'reject') {
    row.decision = { actor, at: stamp(now), reason: decision.reason };
    row.receipt = { ...row.receipt, state: 'rejected' };
    return { status: 200, body: discoveredRunnerProposal(state, id)!.view } as const;
  }
  if (row.receipt.fingerprint !== decision.keyFingerprint) return stale;
  const pkg = discoveryPackage(row.profile, row.host);
  if (view.firstBlocker || !row.host.listenerAddress || !workspaceDomain || !pkg || !runnerFabric(state, row.profile.fabricId)) {
    return { status: 422, reason: view.firstBlocker?.message ?? 'The reviewed runner package or fabric is unavailable.' } as const;
  }
  const { scope, issuer, api, fabricId } = row.profile;
  const target: Model['ServerRunnerProfileTarget'] = { targetId: row.receipt.targetId, scope, issuer, api, fabricId, label,
    hostname: row.host.hostname, privateAddress: row.host.listenerAddress, workspaceDomain, package: pkg,
    tls, tlsSource: 'team_default', tlsPolicyRevision: revision, tlsOverrideRevision: 0,
    expectedHostKey: row.receipt.fingerprint,
    ...(tls.mode === 'dns_01' ? { acmeAuthority: discoveryAcmeAuthority, challengeOwner: '_acme-challenge.' + workspaceDomain } : {}) };
  const approval = signRunnerInstallProfile({ rolloutId: id, rolloutRevision: 1, planDigest: view.reviewDigest,
    action: 'enroll', target, expiresAt: stamp(now + day) }, key);
  row.decision = { actor, at: stamp(now) };
  row.approvedProfile = approval;
  const receipt: Receipt = { ...row.receipt, state: 'checking', bindingRevision: 1, installProfileDigest: approval.installProfileDigest };
  const { hostname, architecture, distribution, distributionVersion, runnerVersion } = row.host;
  state.runners[id] = { receipt, target, key: row.key, host: { hostname, architecture, distribution, distributionVersion, runnerVersion, workspaceDomain } };
  state.rollouts[id] = { id, planId: id, scope, fabricId, revision: 1, state: 'checking', currentWave: 1, waves: [[label]],
    targets: [{ target, state: 'checking', runnerId: id, fingerprint: receipt.fingerprint, reviewDigest: view.reviewDigest,
      installProfileDigest: approval.installProfileDigest }] };
  return { status: 200, body: discoveredRunnerProposal(state, id)!.view } as const;
}

export function discoveryBinding(state: ManagedServerRunners, id: string, digest: string) {
  const row = state.discovery.registrations[id];
  if (!row || row.receipt.installProfileDigest !== digest) return;
  const current = state.runners[id]?.receipt;
  if (current?.state === 'revoked') return { ...row.receipt, state: 'revoked' as const };
  return current && row.approvedProfile ? { ...current, pendingChangeProfile: row.approvedProfile } : row.receipt;
}
