import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, type X509Certificate } from 'node:crypto';
import { type SpecDocument } from '../../packages/api-contract/src/index.ts';
import { fleetPeerName, fleetPeerPort } from '../../integrations/server/src/fleet/fleet-peer-trust.ts';
import { managedServerRunners } from '../../integrations/server/src/fleet/managed-server-runners.ts';
import { applyFleetReview, reviewFleetChange } from '../../integrations/server/src/fleet/review.ts';
import {
  claimFabricPlacement, listFabricPlacementOffers, openFabricPlacement, recordFabricPlacement,
} from '../../integrations/server/src/fleet/server-fabric-placement.ts';
import { runnerDiscoveryPlatforms, runnerRawKey, signFleetRoutes, type RunnerSchemas as Model } from '../../integrations/server/src/fleet/server-runner-wire.ts';
import { activateFleetRelease, fleetPeerConfiguration, newSharedServerFleet, observeFleetRunner } from '../../integrations/server/src/fleet/shared-server-fleet.ts';
import { acceptFleetRoutes } from '../../integrations/server/src/runner/fleet-peer-routes.ts';

export const fleetDomain = 'fleet.platfolio.test';
export const origins: Model['ServerSpokeOrigins'] = {
  site: 'https://workspace-site.' + fleetDomain,
  api: 'https://workspace-api.' + fleetDomain,
  identity: 'https://workspace-identity.' + fleetDomain,
  registry: 'https://workspace-registry.' + fleetDomain,
};

export type RunnerFixture = { name: string; id: string; address: string; certificate: X509Certificate };
export const runnerDomain = (name: string) => name + '.platfolio.test';

export function rehearsalFleet(spec: SpecDocument, runners: readonly [RunnerFixture, RunnerFixture, RunnerFixture],
  vip: string, prefixLength: number, proxyDigest: string) {
  const now = Date.now();
  const observedAt = new Date(now).toISOString();
  const scope = { installationId: 'fixture-hub', installationRole: 'hub', teamId: 'fixture-team' } as const;
  const hub = 'https://hub.platfolio.test';
  const digest = 'sha256:' + 'a'.repeat(64);
  const capacity = { observedAt, sampleWindowSeconds: 30, cpuCores: 8, cpuUsedMillis: 500, memoryBytes: 64000,
    memoryUsedBytes: 1000, storageBytes: 128000, storageUsedBytes: 1000, availableStorageBytes: 127000 };
  const release = { integrationReleaseId: 'fixture-server', version: '1.0.0', bundleDigest: digest,
    nativeDescriptorDigest: digest, proxyDigest, protocol: 'server-runner-discovery-v1' } as const;
  const native = { platform: 'debian-x86_64', protocol: release.protocol, integrationReleaseId: release.integrationReleaseId,
    bundleDigest: digest, descriptorDigest: digest, launcher: hub + '/install', launcherDigest: digest,
    artifact: hub + '/native.deb', artifactDigest: digest, publisherKeyId: 'fixture-publisher' } as const;
  const [gateway, , backend] = runners;
  const managed = managedServerRunners();
  const fleet = newSharedServerFleet(scope);
  managed.sharedFleet = fleet;
  const tls = { mode: 'existing_certificate', certificateSlot: 'server-cert', keySlot: 'server-key' } as const;
  managed.tls = { scope, revision: 1, dnsChoices: [], defaultPreference: tls };
  const { privateKey } = generateKeyPairSync('ed25519');
  assert.ok(activateFleetRelease(fleet, { release, native: Object.fromEntries(runnerDiscoveryPlatforms.map(platform => [platform, { ...native, platform }])),
    workspaceFeatures: ['attested_workspace_manifest', 'floating_workspace_ingress'] }, fleet.revision));
  for (const runner of runners) {
    const domain = runnerDomain(runner.name);
    const host = { hostname: domain, workspaceDomain: domain, distribution: 'debian', distributionVersion: '13',
      architecture: 'x86_64', runnerVersion: release.version } as const;
    managed.runners[runner.id] = { key: 'fixture', host, receiptEvidenceAt: now,
      receipt: { runnerId: runner.id, scope, targetId: runner.id, fingerprint: 'fixture', installProfileDigest: digest,
        state: 'ready', bindingRevision: 1 },
      target: { targetId: runner.id, scope, fabricId: fleet.id, label: runner.name, hostname: host.hostname, workspaceDomain: domain,
        privateAddress: runner.address, tlsPolicyRevision: 1, tls, package: native, issuer: hub, api: hub,
        tlsSource: 'team_default', tlsOverrideRevision: 0 } };
    const peer = { runnerId: runner.id, bindingRevision: 1, endpoint: 'https://' + runner.address + ':' + fleetPeerPort,
      serverName: fleetPeerName(runner.id), certificate: runner.certificate.raw.toString('base64') };
    assert.equal(observeFleetRunner(fleet, managed, runner.id, { bindingRevision: 1, observedAt, capacity, peer,
      ingressNetwork: { address: runner.address, prefixLength }, installedRelease: release, artifactDigest: digest,
      proxy: { state: 'verified', observedAt, imageDigest: proxyDigest, configurationDigest: digest } }, false, now).status, 200);
  }

  const plan = reviewFleetChange(fleet, scope, randomUUID(), { action: 'configure_ingress', expectedRevision: fleet.revision,
    workspaceIngress: { workspaceDomain: fleetDomain,
    floatingAddress: vip } }, managed, now);
  assert.ok(plan?.workspaceIngress, 'The fleet must accept the private ingress review');
  assert.equal(applyFleetReview(managed, scope, plan, privateKey, now).status, 200);

  const operation = randomUUID();
  const pin = { kind: 'release', id: 'fixture-workspace', digest } as const;
  openFabricPlacement(fleet.placements, operation, { scope, planDigest: digest, pin,
    review: { fabricId: fleet.id, fabricRevision: fleet.revision, policy: 'first_eligible', resources: {
      cpuMillis: 1000, memoryBytes: 1000, storageBytes: 1000 }, integrationDigest: digest, servicePlanDigest: digest,
      serviceNames: Object.keys(origins), subject: { kind: 'workspace', name: 'workspace', packageReleaseId: pin.id },
      candidates: [{ runnerId: backend.id, bindingRevision: 1, state: 'eligible' }] },
    workspace: { installer: { packageReleaseId: pin.id, artifact: hub + '/workspace', installerDigest: digest, profileDigest: digest, pin },
      spokeId: 'fixture-spoke', approvalId: 'fixture-approval', adapterRevision: 'fixture-revision', origins: { [backend.id]: origins } },
  }, now);
  const binding = { id: backend.id, revision: 1, fabricId: fleet.id, ready: true, capacity };
  const [offer] = listFabricPlacementOffers(fleet.placements, binding, now);
  assert.ok(offer);
  const claim = claimFabricPlacement(fleet.placements, binding, { offerId: offer.id, round: offer.round,
    planDigest: offer.planDigest, bindingRevision: 1, capacity }, randomUUID(), now);
  assert.ok('body' in claim);
  const assignmentId = claim.body.id;
  assert.equal(recordFabricPlacement(fleet.placements, binding, { assignmentId, sequence: 1, state: 'started' }, false, now).status, 200);
  assert.equal(recordFabricPlacement(fleet.placements, binding, { assignmentId, sequence: 2, state: 'verified', observedDigest: digest }, true, now).status, 200);

  let active: Model['SharedServerFleetRouteConfiguration'] | undefined;
  return (state: 'ready' | 'checking' | 'revoked') => {
    managed.runners[backend.id]!.receipt.state = state;
    const configuration = fleetPeerConfiguration(fleet, managed, gateway.id, now);
    assert.ok(configuration?.workspaceIngress?.floating, 'Expected signed floating gateway configuration');
    const accepted = acceptFleetRoutes(spec, signFleetRoutes(configuration, privateKey), {
      fleetId: fleet.id, runnerId: gateway.id, issuerKey: runnerRawKey(privateKey), domain: runnerDomain(gateway.name),
      ...(active ? { active } : {}),
    });
    assert.ok(accepted, 'The gateway must accept the signed route revision');
    active = accepted.configuration;
    return accepted.remote;
  };
}
