import type { KeyObject } from 'node:crypto';
import { isIP } from 'node:net';
import type { ManagedServerRunners } from './managed-server-runners.ts';
import { verifiedFleetPeer } from './fleet-peer-trust.ts';
import { projectFleetServer, type SharedServerFleetJournal } from './shared-server-fleet.ts';
import { discoveryAcmeAuthority } from './server-runner-discovery.ts';
import { privateDiscoveryAddress, signRunnerInstallProfile, type RunnerSchemas as Model } from './server-runner-wire.ts';

type View = Model['SharedServerWorkspaceIngress'];
type Target = Model['ServerRunnerProfileTarget'];
export type FleetWorkspaceIngress = {
  revision: number;
  workspaceDomain: string;
  gatewayId: string;
  bindingRevision: number;
  rolloutId: string;
  target: Target;
  profile: Model['ServerRunnerInstallProfile'];
  profileExpiresAt: number;
};
const profileLifetime = 90 * 86_400_000;
const profileRenewalWindow = 7 * 86_400_000;
const validName = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const wildcardRecord = (workspaceDomain: string, value: string): NonNullable<View['dnsRecord']> =>
  ({ name: '*.' + workspaceDomain, type: isIP(value) === 6 ? 'AAAA' : 'A', value });

export function fleetSupportsWorkspace(fleet: SharedServerFleetJournal, runnerId?: string) {
  const release = runnerId && fleet.observations[runnerId]?.installedRelease.integrationReleaseId;
  const installed = runnerId
    ? Object.values(fleet.rollouts).find(row => row.desired.release.integrationReleaseId === release)?.desired
    : fleet.desiredRolloutId ? fleet.rollouts[fleet.desiredRolloutId]?.desired : undefined;
  return Boolean(installed?.workspaceFeatures?.includes('shared_workspace_ingress') &&
    installed.workspaceFeatures.includes('attested_workspace_manifest'));
}

export function ingressCandidate(fleet: SharedServerFleetJournal, managed: ManagedServerRunners, workspaceDomain: string, now: number) {
  if (!fleetSupportsWorkspace(fleet) || workspaceDomain.length > 190 || !validName.test(workspaceDomain)) return;
  const policy = managed.tls?.defaultPreference;
  if (!policy || policy.mode === 'dns_01' && !workspaceDomain.endsWith('.' + policy.zoneName)) return;
  if (Object.values(managed.runners).some(row => row.target.workspaceDomain === workspaceDomain)) return;
  // Existing names and gateway remain usable until a separately reviewed migration.
  if (fleet.workspaceIngress && fleet.workspaceIngress.workspaceDomain !== workspaceDomain &&
      Object.values(fleet.placements).some(row => row.verified && !row.released)) return;
  const candidates = Object.entries(managed.runners).filter(([id, runner]) => {
    const peer = fleet.observations[id]?.peer;
    return peer && fleetSupportsWorkspace(fleet, id) && privateDiscoveryAddress(runner.target.privateAddress) &&
      projectFleetServer(fleet, managed, id, now)?.state === 'ready' && runner.receipt.bindingRevision &&
      verifiedFleetPeer(peer, { runnerId: id, bindingRevision: runner.receipt.bindingRevision,
        privateAddress: runner.target.privateAddress }, now);
  })
    .sort(([left, a], [right, b]) => a.host.hostname.localeCompare(b.host.hostname) || left.localeCompare(right));
  const candidate = candidates.find(([id]) => id === fleet.workspaceIngress?.gatewayId) ?? candidates[0];
  if (!candidate) return;
  const [gatewayId, runner] = candidate;
  const dnsRecord = wildcardRecord(workspaceDomain, runner.target.privateAddress);
  return { gatewayId, runner, policy, view: { revision: fleet.revision + 1, workspaceDomain, state: 'pending_dns', dnsRecord } satisfies View };
}

export function applyWorkspaceIngress(fleet: SharedServerFleetJournal, managed: ManagedServerRunners,
  review: Model['SharedServerFleetPlan'], key: KeyObject, now: number) {
  const suffix = review.intent.workspaceIngress?.workspaceDomain;
  const candidate = suffix ? ingressCandidate(fleet, managed, suffix, now) : undefined;
  if (!candidate || !review.workspaceIngress || candidate.view.dnsRecord.value !== review.workspaceIngress.dnsRecord?.value) return;
  const { gatewayId, runner, view, policy } = candidate;
  const bindingRevision = runner.receipt.bindingRevision!;
  const ingressRevision = ++fleet.revision;
  const rolloutId = review.planId;
  const { acmeAuthority: _acme, challengeOwner: _owner, expectedHostKey: _fingerprint, ...original } = runner.target;
  const target: Target = { ...original, targetId: rolloutId, workspaceDomain: view.workspaceDomain, workspaceIngressRevision: ingressRevision,
    runnerId: gatewayId, expectedBindingRevision: bindingRevision, tls: policy, tlsSource: 'team_default',
    tlsPolicyRevision: managed.tls!.revision, tlsOverrideRevision: 0,
    ...(policy.mode === 'dns_01' ? { acmeAuthority: discoveryAcmeAuthority, challengeOwner: '_acme-challenge.' + view.workspaceDomain } : {}) };
  const profileExpiresAt = now + profileLifetime;
  const profile = signRunnerInstallProfile({ rolloutId, rolloutRevision: 1, planDigest: review.detailsDigest,
    action: 'reconfigure', target, expiresAt: new Date(profileExpiresAt).toISOString() }, key);
  fleet.workspaceIngress = { revision: ingressRevision, workspaceDomain: view.workspaceDomain, gatewayId,
    bindingRevision, rolloutId, target, profile, profileExpiresAt };
  managed.rollouts[rolloutId] = { id: rolloutId, planId: review.planId, scope: fleet.owner, fabricId: fleet.id, revision: 1,
    state: 'checking', currentWave: 1, waves: [[target.label]], targets: [{ target, state: 'checking', runnerId: gatewayId,
      installProfileDigest: profile.installProfileDigest, reviewDigest: review.detailsDigest }] };
  return { rolloutId };
}

export function currentIngressBinding(managed: ManagedServerRunners, runnerId: string, profileDigest?: string) {
  const ingress = managed.sharedFleet?.workspaceIngress;
  const runner = managed.runners[runnerId];
  if (!ingress || ingress.gatewayId !== runnerId || !runner || runner.receipt.state !== 'ready' ||
      ingress.bindingRevision !== runner.receipt.bindingRevision || profileDigest && profileDigest !== ingress.profile.installProfileDigest) return;
  return ingress;
}

/** Renew the existing reviewed authorization while its binding and challenge scope still match. */
export function workspaceIngressProfile(managed: ManagedServerRunners, runnerId: string, key: KeyObject, now: number) {
  const ingress = currentIngressBinding(managed, runnerId);
  if (!ingress) return;
  if (ingress.profileExpiresAt - now > profileRenewalWindow) return ingress.profile;
  const rollout = managed.rollouts[ingress.rolloutId];
  const row = rollout?.targets[0];
  if (!rollout || !row?.reviewDigest || row.installProfileDigest !== ingress.profile.installProfileDigest ||
      row.dnsAuthorization?.expiresAt && Date.parse(row.dnsAuthorization.expiresAt) > now ||
      Object.values(managed.dnsProofs).some(proof => proof.installProfileDigest === ingress.profile.installProfileDigest &&
        proof.state !== 'removed')) return ingress.profile;

  const profileExpiresAt = now + profileLifetime;
  const profile = signRunnerInstallProfile({ rolloutId: rollout.id, rolloutRevision: ++rollout.revision,
    planDigest: row.reviewDigest, action: 'reconfigure', target: ingress.target,
    expiresAt: new Date(profileExpiresAt).toISOString() }, key);
  row.installProfileDigest = profile.installProfileDigest;
  ingress.profile = profile;
  ingress.profileExpiresAt = profileExpiresAt;
  return profile;
}

export function projectWorkspaceIngress(fleet: SharedServerFleetJournal, managed: ManagedServerRunners, now: number, owner: boolean): View | undefined {
  const ingress = fleet.workspaceIngress;
  if (!ingress) return;
  const { revision, gatewayId, workspaceDomain } = ingress;
  const current = currentIngressBinding(managed, gatewayId);
  const runner = projectFleetServer(fleet, managed, gatewayId, now);
  const evidence = runner?.proxy?.workspaceIngress;
  const state = !current || runner?.state === 'offline' || runner?.state === 'revoked' ? 'degraded' :
    evidence?.revision !== revision || evidence.dns !== 'verified' ? 'pending_dns' :
      evidence.https !== 'verified' ? 'pending_tls' : runner?.state === 'ready' ? 'ready' : 'verifying';
  const message = { degraded: 'Restore the reviewed gateway before placing new work.',
    pending_dns: 'Point the private wildcard record at the reviewed ingress address.',
    pending_tls: 'Authorize and verify the gateway wildcard certificate.',
    verifying: 'Waiting for a fresh gateway heartbeat.', ready: '' }[state];
  return { revision, workspaceDomain, state, ...(owner ? { dnsRecord: wildcardRecord(workspaceDomain, ingress.target.privateAddress) } : {}),
    ...(runner?.proxy?.observedAt ? { observedAt: runner.proxy.observedAt } : {}),
    ...(message ? { firstBlocker: { code: 'verification_required', message,
      ...(owner ? { resource: ingress.rolloutId } : {}) } } : {}) };
}
