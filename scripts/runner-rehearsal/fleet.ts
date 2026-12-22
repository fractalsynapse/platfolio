import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, type X509Certificate } from 'node:crypto';
import { type SpecDocument } from '../../packages/api-contract/src/index.ts';
import { fleetPeerName, fleetPeerPort } from '../../integrations/server/src/fleet/fleet-peer-trust.ts';
import { managedServerRunners } from '../../integrations/server/src/fleet/managed-server-runners.ts';
import { applyFleetReview, reviewFleetChange } from '../../integrations/server/src/fleet/review.ts';
import {
  claimFabricPlacement, listFabricPlacementOffers, openFabricPlacement, recordFabricPlacement,
} from '../../integrations/server/src/fleet/server-fabric-placement.ts';
import { runnerDiscoveryPlatforms, runnerRawKey, signFleetRoutes, signFleetUpdate, type RunnerSchemas as Model } from '../../integrations/server/src/fleet/server-runner-wire.ts';
import { activateFleetRelease, fleetPeerConfiguration, issueFleetUpdate, newSharedServerFleet, observeFleetRunner, projectFleetServer } from '../../integrations/server/src/fleet/shared-server-fleet.ts';
import { acceptedFleetUpdate } from '../../integrations/server/src/runner/fleet-update.ts';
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
  const workspaceFeatures: Model['IntegrationNativeDistributionEvidence']['workspaceFeatures'] =
    ['attested_workspace_manifest', 'floating_workspace_ingress'];
  const baseline = { release, workspaceFeatures,
    native: Object.fromEntries(runnerDiscoveryPlatforms.map(platform => [platform, { ...native, platform }])) };
  assert.ok(activateFleetRelease(fleet, baseline, fleet.revision));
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

  const ingressRevision = fleet.workspaceIngress!.revision;
  for (const runner of runners) {
    const observed = fleet.observations[runner.id]!;
    assert.equal(observeFleetRunner(fleet, managed, runner.id, { ...observed, proxy: { ...observed.proxy,
      workspaceIngress: { revision: ingressRevision, dns: 'verified', https: 'verified', floating: {
        state: runner.id === gateway.id ? 'active' : 'standby_ready', routesRevision: 1, leafDigest: digest,
        ...(runner.id === gateway.id ? { ownershipEpoch: 1 } : {}),
      } } } }, false, now).status, 200);
  }
  const candidateDigest = 'sha256:' + 'b'.repeat(64);
  const candidateRelease = { ...release, integrationReleaseId: 'fixture-server-next', version: '0.42.1', bundleDigest: candidateDigest };
  const candidate = { release: candidateRelease, workspaceFeatures, stagingCandidate: true as const,
    native: Object.fromEntries(runnerDiscoveryPlatforms.map(platform => [platform, {
      ...native, platform, integrationReleaseId: candidateRelease.integrationReleaseId, bundleDigest: candidateDigest, artifactDigest: candidateDigest,
    }])) };
  let update: ReturnType<typeof issueFleetUpdate>;
  const generations = new Map<string, number>();
  function assign(runner: RunnerFixture) {
    const offered = issueFleetUpdate(fleet, managed, runner.id, now);
    assert.ok(offered, 'The reviewed release must assign this runner an update.');
    const current = fleet.observations[runner.id]!;
    const previous = current.installedRelease.integrationReleaseId === release.integrationReleaseId
      ? baseline.native[native.platform]! : candidate.native[native.platform]!;
    assert.ok(acceptedFleetUpdate(spec, signFleetUpdate(offered, privateKey), {
      fleetId: fleet.id, runnerId: runner.id, bindingRevision: current.bindingRevision,
      issuerKey: runnerRawKey(privateKey), state: { generation: generations.get(runner.id) ?? 0,
        installed: { release: current.installedRelease, native: previous } },
    }, now));
    return offered;
  }
  function observeUpdate(runner: RunnerFixture, assignment: NonNullable<typeof update>, state: 'draining' | 'applying' | 'verified', sequence: number) {
    const observed = fleet.observations[runner.id]!;
    assert.equal(observeFleetRunner(fleet, managed, runner.id, { ...observed,
      ...(state === 'verified' ? { installedRelease: assignment.desiredRelease, artifactDigest: assignment.nativePackage.artifactDigest } : {}),
      update: { assignmentId: assignment.id, generation: assignment.generation, sequence, state },
    }, false, now).status, 200);
    if (state === 'verified') generations.set(runner.id, assignment.generation);
  }
  function complete(runner: RunnerFixture) {
    const offered = assign(runner);
    observeUpdate(runner, offered, 'draining', 1);
    observeUpdate(runner, offered, 'applying', 2);
    observeUpdate(runner, offered, 'verified', 3);
    assert.equal(projectFleetServer(fleet, managed, runner.id, now)?.state, 'ready');
  }

  const active = new Map<string, Model['SharedServerFleetRouteConfiguration']>();
  return (state: 'ready' | 'applying' | 'checking' | 'updated' | 'rolled_back' | 'revoked') => {
    const receipt = managed.runners[backend.id]!.receipt;
    if (state === 'applying') {
      assert.ok(activateFleetRelease(fleet, candidate, fleet.revision));
      assert.equal(issueFleetUpdate(fleet, managed, gateway.id, now), undefined,
        'Keep the active gateway on its release until both standbys finish updating.');
      update = assign(backend);
      observeUpdate(backend, update, 'draining', 1);
      observeUpdate(backend, update, 'applying', 2);
      assert.equal(projectFleetServer(fleet, managed, backend.id, now)?.state, 'upgrading');
    } else if (state === 'updated') {
      receipt.state = 'ready';
      complete(runners[1]);
      complete(gateway);
      assert.ok(runners.every(runner => fleet.observations[runner.id]?.installedRelease.integrationReleaseId === candidateRelease.integrationReleaseId));
    } else if (state === 'rolled_back') {
      assert.ok(activateFleetRelease(fleet, baseline, fleet.revision));
      assert.equal(issueFleetUpdate(fleet, managed, gateway.id, now), undefined,
        'Keep the active gateway on its release until both standbys finish rollback.');
      for (const runner of runners.slice(1)) complete(runner);
      complete(gateway);
      assert.ok(runners.every(runner => fleet.observations[runner.id]?.installedRelease.integrationReleaseId === release.integrationReleaseId));
    } else {
      receipt.state = state;
      if (state === 'revoked') managed.runners[runners[0].id]!.receipt.state = 'checking';
      if (state === 'checking') {
        assert.ok(update);
        observeUpdate(backend, update, 'verified', 3);
      }
      assert.equal(projectFleetServer(fleet, managed, backend.id, now)?.state, state);
    }
    return runners.slice(0, 2).map(recipient => {
      const configuration = fleetPeerConfiguration(fleet, managed, recipient.id, now);
      assert.ok(configuration?.workspaceIngress?.floating, 'Expected signed floating gateway configuration');
      const previous = active.get(recipient.id);
      const accepted = acceptFleetRoutes(spec, signFleetRoutes(configuration, privateKey), {
        fleetId: fleet.id, runnerId: recipient.id, issuerKey: runnerRawKey(privateKey), domain: runnerDomain(recipient.name),
        ...(previous ? { active: previous } : {}),
      });
      assert.ok(accepted, 'The gateway must accept the signed route revision');
      active.set(recipient.id, accepted.configuration);
      return accepted.remote;
    });
  };
}
