import type { KeyObject } from 'node:crypto';
import { BlockList, isIP } from 'node:net';
import type { ManagedServerRunners } from './managed-server-runners.ts';
import { verifiedFleetPeer } from './fleet-peer-trust.ts';
import { projectFleetServer, type SharedServerFleetJournal } from './shared-server-fleet.ts';
import { discoveryAcmeAuthority } from './server-runner-discovery.ts';
import { privateDiscoveryAddress, runnerDocumentDigest, signRunnerInstallProfile, type RunnerSchemas as Model } from './server-runner-wire.ts';

type View = Model['SharedServerWorkspaceIngress'];
type Target = Model['ServerRunnerProfileTarget'];
type Member = Model['SharedServerWorkspaceFailover']['members'][number];
type FloatingIngress = { address: string; prefixLength: number; members: Member[] };
export type FleetWorkspaceIngress = {
  revision: number;
  workspaceDomain: string;
  gatewayId: string;
  bindingRevision: number;
  rolloutId: string;
  target: Target;
  profile: Model['ServerRunnerInstallProfile'];
  profileExpiresAt: number;
  floating?: FloatingIngress;
  lastVerifiedAt?: number;
};
const profileLifetime = 90 * 86_400_000;
const profileRenewalWindow = 7 * 86_400_000;
const validName = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const wildcardRecord = (workspaceDomain: string, value: string): NonNullable<View['dnsRecord']> =>
  ({ name: '*.' + workspaceDomain, type: isIP(value) === 6 ? 'AAAA' : 'A', value });

function workspaceFeatures(fleet: SharedServerFleetJournal, runnerId?: string) {
  const release = runnerId && fleet.observations[runnerId]?.installedRelease.integrationReleaseId;
  const installed = runnerId
    ? Object.values(fleet.rollouts).find(row => row.desired.release.integrationReleaseId === release)?.desired
    : fleet.desiredRolloutId ? fleet.rollouts[fleet.desiredRolloutId]?.desired : undefined;
  return installed?.workspaceFeatures ?? [];
}

export function fleetSupportsWorkspace(fleet: SharedServerFleetJournal, runnerId?: string) {
  const features = workspaceFeatures(fleet, runnerId);
  return (features.includes('shared_workspace_ingress') || features.includes('floating_workspace_ingress')) &&
    features.includes('attested_workspace_manifest');
}

export function sameIngressSubnet(host: string, address: string, prefixLength: number) {
  const version = isIP(host);
  if (!version || isIP(address) !== version || !privateDiscoveryAddress(host) || !privateDiscoveryAddress(address) ||
      !Number.isInteger(prefixLength) || prefixLength < 1 || prefixLength >= (version === 4 ? 31 : 128)) return false;
  const family = version === 4 ? 'ipv4' : 'ipv6';
  if (version === 4) {
    const number = address.split('.').reduce((result, octet) => result * 256 + Number(octet), 0);
    const hostPart = number % 2 ** (32 - prefixLength);
    if (!hostPart || hostPart === 2 ** (32 - prefixLength) - 1) return false;
  }
  const block = new BlockList();
  block.addSubnet(host, prefixLength, family);
  return block.check(address, family);
}

export function floatingGatewayMember(fleet: SharedServerFleetJournal, managed: ManagedServerRunners, runnerId: string,
    includeChecking = false) {
  const ingress = fleet.workspaceIngress;
  const runner = managed.runners[runnerId];
  return ingress?.floating?.members.find(member => member.runnerId === runnerId &&
    (runner?.receipt.state === 'ready' || includeChecking && runner?.receipt.state === 'checking') &&
    member.bindingRevision === runner.receipt.bindingRevision &&
    workspaceFeatures(fleet, runnerId).includes('floating_workspace_ingress'));
}

export function ingressCandidate(fleet: SharedServerFleetJournal, managed: ManagedServerRunners, workspaceDomain: string, now: number,
  floatingAddress?: string) {
  if (!fleetSupportsWorkspace(fleet) || workspaceDomain.length > 190 || !validName.test(workspaceDomain)) return;
  const policy = managed.tls?.defaultPreference;
  if (!policy || policy.mode === 'dns_01' && !workspaceDomain.endsWith('.' + policy.zoneName)) return;
  if (Object.values(managed.runners).some(row => row.target.workspaceDomain === workspaceDomain)) return;
  // Existing names and gateway remain usable until a separately reviewed migration.
  if (fleet.workspaceIngress && fleet.workspaceIngress.workspaceDomain !== workspaceDomain &&
      Object.values(fleet.placements).some(row => row.verified && !row.released)) return;
  if (fleet.workspaceIngress?.floating && !floatingAddress) return;
  const candidates = Object.entries(managed.runners).filter(([id, runner]) => {
    const peer = fleet.observations[id]?.peer;
    return peer && fleetSupportsWorkspace(fleet, id) && privateDiscoveryAddress(runner.target.privateAddress) &&
      projectFleetServer(fleet, managed, id, now)?.state === 'ready' && runner.receipt.bindingRevision &&
      verifiedFleetPeer(peer, { runnerId: id, bindingRevision: runner.receipt.bindingRevision,
        privateAddress: runner.target.privateAddress }, now);
  })
    .sort(([left, a], [right, b]) => a.host.hostname.localeCompare(b.host.hostname) || left.localeCompare(right));
  const preferred = candidates.find(([id]) => id === fleet.workspaceIngress?.gatewayId);
  let floating: FloatingIngress | undefined;
  let candidate = preferred ?? candidates[0];
  if (floatingAddress) {
    if (!privateDiscoveryAddress(floatingAddress) || !workspaceFeatures(fleet).includes('floating_workspace_ingress') ||
        Object.values(managed.runners).some(row => row.target.privateAddress === floatingAddress)) return;
    const members = [preferred, ...candidates.filter(entry => entry !== preferred)].flatMap(entry => {
      if (!entry) return [];
      const [id, runner] = entry;
      const network = fleet.observations[id]?.ingressNetwork;
      return network && network.address === runner.target.privateAddress && workspaceFeatures(fleet, id).includes('floating_workspace_ingress') &&
        sameIngressSubnet(network.address, floatingAddress, network.prefixLength) ? [{ entry, network }] : [];
    });
    const first = members.find(member => members.filter(peer => peer.network.prefixLength === member.network.prefixLength).length >= 3);
    if (!first || (preferred && !fleet.workspaceIngress?.floating && first.entry !== preferred)) return;
    const prefixLength = first.network.prefixLength;
    const chosen = members.filter(({ network }) => network.prefixLength === prefixLength).slice(0, 3);
    candidate = chosen[0]?.entry;
    floating = { address: floatingAddress, prefixLength, members: chosen.map(({ entry: [runnerId, row] }) =>
      ({ runnerId, bindingRevision: row.receipt.bindingRevision! })) };
    const previous = fleet.workspaceIngress?.floating;
    // Two independent quorum groups must never advertise the same live address.
    if (previous?.address === floating.address && (previous.prefixLength !== floating.prefixLength ||
      !previous.members.every(member => floating?.members.some(next => runnerDocumentDigest(next) === runnerDocumentDigest(member))))) return;
  }
  if (!candidate) return;
  const [gatewayId, runner] = candidate;
  const dnsRecord = wildcardRecord(workspaceDomain, floating?.address ?? runner.target.privateAddress);
  return { gatewayId, runner, policy, floating, view: { revision: fleet.revision + 1, workspaceDomain, state: 'pending_dns', dnsRecord,
    ...(floating ? { failover: { state: 'preparing', members: floating.members } } : {}) } satisfies View };
}

export function applyWorkspaceIngress(fleet: SharedServerFleetJournal, managed: ManagedServerRunners,
  review: Model['SharedServerFleetPlan'], key: KeyObject, now: number) {
  const suffix = review.intent.workspaceIngress?.workspaceDomain;
  const candidate = suffix ? ingressCandidate(fleet, managed, suffix, now, review.intent.workspaceIngress?.floatingAddress) : undefined;
  if (!candidate || !review.workspaceIngress || runnerDocumentDigest(candidate.view) !== runnerDocumentDigest(review.workspaceIngress)) return;
  const { gatewayId, runner, view, policy, floating } = candidate;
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
    bindingRevision, rolloutId, target, profile, profileExpiresAt, ...(floating ? { floating } : {}) };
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
  if (ingress.floating) {
    const members = ingress.floating.members;
    const reports = members.flatMap(({ runnerId }) => {
      const runner = projectFleetServer(fleet, managed, runnerId, now);
      const report = runner?.proxy?.workspaceIngress;
      return floatingGatewayMember(fleet, managed, runnerId) && runner && runner.state !== 'offline' && runner.state !== 'revoked' &&
        runner.proxy?.state === 'verified' &&
        report?.revision === revision && report.floating ? [{ runner, report, floating: report.floating }] : [];
    });
    const claimed = reports.filter(({ floating }) => floating.state === 'active').sort((a, b) =>
      (b.floating.ownershipEpoch ?? 0) - (a.floating.ownershipEpoch ?? 0));
    const active = claimed[0];
    const conflict = active && claimed[1] && active.floating.ownershipEpoch === claimed[1].floating.ownershipEpoch;
    const ready = active && !conflict && active.report.dns === 'verified' && active.report.https === 'verified';
    const protectedStandbys = ready && reports.filter(({ floating }) => floating.state === 'standby_ready' &&
      floating.leafDigest === active.floating.leafDigest && floating.routesRevision === active.floating.routesRevision);
    const protection = protectedStandbys && protectedStandbys.length === members.length - 1 ? 'protected' : ready || conflict ? 'degraded' : 'preparing';
    const state = ready ? 'ready' : conflict || ingress.lastVerifiedAt ? 'degraded' : active?.report.dns !== 'verified' ? 'pending_dns' : 'pending_tls';
    const message = conflict ? 'Multiple runners reported the same gateway ownership epoch.' : !ready ?
      'Verify the private wildcard record, gateway TLS and local ownership for the floating IP.' :
      protection !== 'protected' ? 'Waiting for all standby gateways to verify the current certificate and routes.' : undefined;
    return { revision, workspaceDomain, state,
      ...(active?.runner.observedAt ? { observedAt: active.runner.observedAt } : {}),
      ...(!ready && message ? { firstBlocker: { code: 'verification_required', message, ...(owner ? { resource: ingress.rolloutId } : {}) } } : {}),
      ...(owner ? { dnsRecord: wildcardRecord(workspaceDomain, ingress.floating.address),
        failover: { state: protection, members, ...(ready ? { activeRunnerId: active.runner.id } : {}),
          ...(message ? { firstBlocker: { code: 'verification_required', message } } : {}) } } : {}) };
  }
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
