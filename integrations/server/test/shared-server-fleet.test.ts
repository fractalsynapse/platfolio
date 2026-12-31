import { certificateSnapshot, certificateOperation, observeCertificateRenewal, queueCertificateRenewals, runnerCertificateAssignment } from '../src/fleet/certificate-renewals.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomUUID, sign, X509Certificate } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { samplePlan } from '../../../packages/contracts/src/conformance.ts';
import type { HostingTarget } from '../../../packages/contracts/src/customer-hosting-commands.ts';
import { fleetAppHostname } from '../src/fleet/app-recipe.ts';
import { canRollbackFleetApp, fleetRecipeFor, observeFleetApp, queueFleetApp, reviewFleetApp } from '../src/fleet/app-deployments.ts';
import { applyFleetReview, reviewFleetChange } from '../src/fleet/review.ts';
import { currentIngressBinding, projectWorkspaceIngress, workspaceIngressProfile } from '../src/fleet/workspace-ingress.ts';
import { managedServerRunners } from '../src/fleet/managed-server-runners.ts';
import { stageNativeUpdateArtifact } from '../src/fleet/native-update-artifact.ts';
import { verifiedRunnerUpdateBytes } from '../src/runner/fleet-update.ts';
import { enrolledUpdateReader } from '../src/runner/http.ts';
import {
  activateFleetRelease, changeFleetDelegation, claimFleetOffer, fleetInventory, fleetPeerConfiguration, fleetUpdateArtifact, issueFleetUpdate, listFleetOffers,
  newSharedServerFleet, observeFleetRunner, projectFleetServer, readFleetExecutionPlan, readFleetRecipe, readFleetWorkload, submitFleetOffer,
} from '../src/fleet/shared-server-fleet.ts';
import {
  readFleetRunnerProof, runnerDigest, runnerDiscoveryPlatforms, runnerDocumentDigest, runnerRawKey, signFleetUpdate, verifyFleetUpdate, verifyRunnerProof,
  writeFleetRunnerProof, type RunnerSchemas as Model,
} from '../src/fleet/server-runner-wire.ts';

const now = Date.parse('2026-12-18T20:00:00Z');
const stamp = (instant: number) => new Date(instant).toISOString();
const digest = (digit: string) => 'sha256:' + digit.repeat(64);
const hub = { installationId: 'hub', installationRole: 'hub', teamId: 'hosting' } as const;
const spoke = { installationId: 'spoke', installationRole: 'spoke', teamId: 'apps' } as const;
const outsider = { ...spoke, teamId: 'another-team' };
const protocol = 'server-runner-discovery-v1' as const;
const resources = { cpuMillis: 6000, memoryBytes: 16000, storageBytes: 16000 };
const localhost = 'https://fleet.example';
const runnerId = randomUUID();

function release(version: string, digit: string) {
  const release = { integrationReleaseId: 'release-' + version, version, bundleDigest: digest(digit),
    nativeDescriptorDigest: digest('b'), proxyDigest: digest('c'), protocol };
  const native = Object.fromEntries(runnerDiscoveryPlatforms.map(platform => [platform, {
    platform, protocol, integrationReleaseId: release.integrationReleaseId, bundleDigest: release.bundleDigest,
    descriptorDigest: release.nativeDescriptorDigest, launcher: localhost + '/launcher.sh', launcherDigest: digest('d'),
    artifact: localhost + '/' + platform, artifactDigest: digest(digit), publisherKeyId: 'publisher',
  } satisfies Model['ServerRunnerNativePackage']]));
  return { release, native };
}

const previous = release('1.0.0', '1');
const next = release('1.1.0', '2');

function observation(installation = previous, observed = now): Model['SharedServerFleetObservation'] {
  return { bindingRevision: 1, observedAt: stamp(observed), artifactDigest: installation.release.bundleDigest,
    installedRelease: installation.release,
    capacity: { observedAt: stamp(observed), sampleWindowSeconds: 20, cpuCores: 10, cpuUsedMillis: 1000,
      memoryBytes: 64000, memoryUsedBytes: 8000, storageBytes: 512000, storageUsedBytes: 1000, availableStorageBytes: 511000 },
    proxy: { state: 'verified', observedAt: stamp(observed), imageDigest: installation.release.proxyDigest, configurationDigest: digest('e') } };
}

function enrolled(scope: Model['ServerRunnerIssuerScope'] = hub) {
  const state = managedServerRunners();
  const fleet = newSharedServerFleet(scope);
  const host = { hostname: 'cp1.example', workspaceDomain: 'cp1.example', distribution: 'debian',
    distributionVersion: '13', architecture: 'x86_64', runnerVersion: previous.release.version } as const;
  state.runners[runnerId] = {
    key: 'fixture',
    receipt: { runnerId, scope, targetId: 'target', fingerprint: 'fingerprint', installProfileDigest: digest('a'),
      state: 'ready', bindingRevision: 1 },
    host, receiptEvidenceAt: now,
    target: { targetId: 'target', scope, fabricId: fleet.id, label: 'cp1', hostname: host.hostname,
      workspaceDomain: host.workspaceDomain, privateAddress: '10.0.0.10', tlsPolicyRevision: 1,
      tls: { mode: 'existing_certificate', certificateSlot: 'server-cert', keySlot: 'server-key' },
      package: previous.native['debian-x86_64']!, issuer: localhost, api: localhost,
      tlsSource: 'team_default', tlsOverrideRevision: 0,
    },
  };
  assert.ok(activateFleetRelease(fleet, previous, fleet.revision));
  assert.equal(observeFleetRunner(fleet, state, runnerId, observation(), false, now).status, 200);
  return { fleet, state };
}

test('an enrolled runner can read only the current native assignment and its recorded predecessor', () => {
  const { fleet, state } = enrolled();
  assert.ok(activateFleetRelease(fleet, next, fleet.revision));
  const rollout = fleet.rollouts[fleet.desiredRolloutId!]!;
  const assignment = issueFleetUpdate(fleet, state, runnerId, now)!;
  const resolve = (id: string, artifact: string, at = now) => fleetUpdateArtifact(fleet, state, runnerId, id, artifact, at);
  assert.deepEqual(resolve(assignment.id, digest('2')), next.native['debian-x86_64']);
  assert.deepEqual(resolve(assignment.id, digest('1')), previous.native['debian-x86_64']);
  assert.equal(resolve(randomUUID(), digest('2')), undefined);
  assert.equal(resolve(assignment.id, digest('3')), undefined);
  const platform = state.runners[runnerId]!.target.package.platform;
  state.runners[runnerId]!.target.package.platform = 'rhel-arm64';
  assert.equal(resolve(assignment.id, digest('2')), undefined);
  state.runners[runnerId]!.target.package.platform = platform;
  const expires = Date.parse(assignment.expiresAt);
  assert.equal(resolve(assignment.id, digest('2'), expires), undefined);
  rollout.results[runnerId] = { assignmentId: assignment.id, generation: assignment.generation, sequence: 2, state: 'applying' };
  assert.deepEqual(resolve(assignment.id, digest('2'), expires), next.native['debian-x86_64']);
  state.runners[runnerId]!.receipt.state = 'revoked';
  assert.equal(resolve(assignment.id, digest('2')), undefined);
});

test('the enrolled artifact reader binds both parts to the assignment and checks the publisher signature', async () => {
  const runner = generateKeyPairSync('ed25519');
  const publisher = generateKeyPairSync('ed25519');
  const bytes = Buffer.from('reviewed native package fixture');
  const signature = sign(null, bytes, publisher.privateKey);
  const pkg = { ...next.native['debian-x86_64']!, artifactDigest: runnerDigest(bytes) };
  const publishers = [{ id: pkg.publisherKeyId, origin: localhost, key: runnerRawKey(publisher.publicKey) }];
  const binding = { fleetId: 'fleet', runnerId, bindingRevision: 1 };
  const assignment = randomUUID();
  const seen: string[] = [];
  const keys = runnerRawKey(runner.publicKey);
  const read = enrolledUpdateReader(localhost, binding, runner.privateKey, assignment, async (input, options) => {
    const url = new URL(String(input));
    assert.equal(url.origin, localhost);
    assert.equal(options?.redirect, 'error');
    assert.match(url.pathname, new RegExp('/updates/' + assignment + '/artifacts/sha256%3A[0-9a-f]{64}/'));
    const token = new Headers(options?.headers).get('authorization')!.slice('Bearer '.length);
    const proof = readFleetRunnerProof(token, { method: 'GET', path: url.pathname, body: '' },
      binding.fleetId, binding.runnerId, localhost, Date.now());
    assert.ok(proof && verifyRunnerProof(proof, keys));
    const part = url.pathname.split('/').at(-1);
    seen.push(part!);
    return new Response(new Uint8Array(part === 'signature' ? signature : bytes));
  });
  assert.deepEqual(await verifiedRunnerUpdateBytes(pkg, publishers, read), bytes);
  assert.deepEqual(seen.sort(), ['package', 'signature']);
  await assert.rejects(verifiedRunnerUpdateBytes(pkg, publishers, async (_pkg, part) => part === 'signature' ? Buffer.alloc(64) : bytes),
    /failed verification/);
  await assert.rejects(stageNativeUpdateArtifact(pkg, 'package', publishers, async () => new Response('different bytes')),
    /digest does not match/);
});

test('floating ingress preserves one DNS target across ownership epochs and protects gateway updates', async t => {
  const { fleetPeerName, fleetPeerPort } = await import('../src/fleet/fleet-peer-trust.ts');
  const { fleet, state } = enrolled();
  state.sharedFleet = fleet;
  state.tls = { scope: hub, revision: 1, dnsChoices: [], defaultPreference: {
    mode: 'existing_certificate', certificateSlot: 'server-cert', keySlot: 'server-key',
  } };
  const rollout = fleet.rollouts[fleet.desiredRolloutId!]!;
  rollout.desired = { ...rollout.desired, workspaceFeatures: ['attested_workspace_manifest', 'floating_workspace_ingress'] };
  const members = [runnerId, randomUUID(), randomUUID()] as const;
  const runner = state.runners[runnerId]!;
  const fixture = await mkdtemp(join(tmpdir(), 'platfolio-floating-ingress-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  for (const [index, id] of members.entries()) {
    const privateAddress = '10.0.0.' + (10 + index);
    const hostname = 'cp' + (1 + index) + '.example';
    const row = structuredClone(runner);
    row.host = { ...row.host, hostname };
    row.receipt.runnerId = id;
    row.target.privateAddress = privateAddress;
    state.runners[id] = row;
    const certificateFile = join(fixture, id + '.pem');
    const serverName = fleetPeerName(id);
    execFileSync('/usr/bin/openssl', ['req', '-new', '-newkey', 'ed25519', '-nodes', '-x509', '-days', '1',
      '-subj', '/CN=' + serverName, '-addext', 'subjectAltName=DNS:' + serverName + ',IP:' + privateAddress,
      '-addext', 'basicConstraints=critical,CA:FALSE', '-addext', 'extendedKeyUsage=serverAuth,clientAuth',
      '-keyout', join(fixture, id + '.key'), '-out', certificateFile], { stdio: 'ignore' });
    const leaf = new X509Certificate(await readFile(certificateFile));
    const peer = { runnerId: id, bindingRevision: 1, endpoint: 'https://' + privateAddress + ':' + fleetPeerPort,
      serverName, certificate: leaf.raw.toString('base64') };
    const observedAt = Date.now();
    assert.equal(observeFleetRunner(fleet, state, id, { ...observation(previous, observedAt), peer,
      ingressNetwork: { address: privateAddress, prefixLength: 24 } }, false, observedAt).status, 200);
  }
  const instant = Date.now();
  const intent = { action: 'configure_ingress', expectedRevision: fleet.revision,
    workspaceIngress: { workspaceDomain: 'fleet.example.test', floatingAddress: '10.0.0.50' } } as const;
  const id = randomUUID();
  assert.ok(reviewFleetChange(fleet, hub, id, { ...intent, workspaceIngress: { ...intent.workspaceIngress,
    floatingAddress: '10.1.0.50' } }, state, instant)?.blockers.length);
  const plan = reviewFleetChange(fleet, hub, id, intent, state, instant)!;
  assert.deepEqual(plan.workspaceIngress?.failover?.members.map(member => member.runnerId), members);
  const { privateKey } = generateKeyPairSync('ed25519');
  assert.equal(applyFleetReview(state, hub, plan, privateKey, instant).status, 200);
  const revision = fleet.workspaceIngress!.revision;
  for (const member of members) {
    assert.equal(fleetPeerConfiguration(fleet, state, member, instant)?.workspaceIngress?.floating?.address, '10.0.0.50');
  }
  const [first, second, third] = members;
  const failedProxyState = structuredClone(state);
  const failedProxyFleet = failedProxyState.sharedFleet!;
  const readyDirectory = fleetPeerConfiguration(failedProxyFleet, failedProxyState, second, instant)!;
  assert.equal(readyDirectory.approvedPeers?.length, 3);
  failedProxyState.runners[first]!.receipt.state = 'checking';
  const degradedDirectory = fleetPeerConfiguration(failedProxyFleet, failedProxyState, second, instant)!;
  assert.deepEqual(degradedDirectory.approvedPeers, readyDirectory.approvedPeers);
  assert.equal(degradedDirectory.revision, readyDirectory.revision);
  const backendId = randomUUID();
  const backend = structuredClone(failedProxyState.runners[third]!);
  backend.receipt.runnerId = backendId;
  failedProxyState.runners[backendId] = backend;
  const backendDirectory = fleetPeerConfiguration(failedProxyFleet, failedProxyState, backendId, instant)!;
  assert.deepEqual(backendDirectory.approvedPeers, readyDirectory.approvedPeers);
  assert.equal(backendDirectory.revision, readyDirectory.revision);
  assert.notEqual(projectFleetServer(failedProxyFleet, failedProxyState, first, instant)?.state, 'ready');
  failedProxyState.runners[first]!.receipt.state = 'revoked';
  failedProxyState.runners[second]!.receipt.state = 'checking';
  const revokedDirectory = fleetPeerConfiguration(failedProxyFleet, failedProxyState, second, instant)!;
  assert.equal(revokedDirectory.workspaceIngress?.floating?.address, '10.0.0.50');
  assert.ok(!revokedDirectory.approvedPeers?.some(peer => peer.runnerId === first));
  assert.equal(revokedDirectory.approvedPeers?.length, 2);
  assert.equal(revokedDirectory.revision, readyDirectory.revision + 1);
  const floatingNext = { ...next, workspaceFeatures: rollout.desired.workspaceFeatures };
  let unservedState = structuredClone(state);
  let unservedFleet = unservedState.sharedFleet!;
  assert.ok(activateFleetRelease(unservedFleet, floatingNext, unservedFleet.revision));
  const thirdObservation = unservedFleet.observations[third]!;
  unservedFleet.observations[third] = { ...thirdObservation, observedAt: new Date(instant - 90_000).toISOString() };
  assert.equal(issueFleetUpdate(unservedFleet, unservedState, first, instant), undefined);
  unservedFleet.observations[third] = thirdObservation;
  const assignment = issueFleetUpdate(unservedFleet, unservedState, first, instant);
  assert.ok(assignment);
  assert.equal(issueFleetUpdate(unservedFleet, unservedState, second, instant), undefined);
  function completeUpdate(update: NonNullable<ReturnType<typeof issueFleetUpdate>>) {
    for (const [index, phase] of (['draining', 'applying', 'verified'] as const).entries()) {
      const report = observation(phase === 'verified' ? floatingNext : previous, instant);
      assert.equal(observeFleetRunner(unservedFleet, unservedState, update.runnerId, { ...report, update: {
        assignmentId: update.id, generation: update.generation, sequence: index + 1, state: phase,
      } }, false, instant).status, 200);
    }
  }
  completeUpdate(assignment);
  const upgraded = unservedFleet.observations[first]!;
  assert.equal(observeFleetRunner(unservedFleet, unservedState, first, { ...upgraded, proxy: { ...upgraded.proxy,
    workspaceIngress: { revision, dns: 'verified', https: 'verified', floating: {
      state: 'active', routesRevision: revision, leafDigest: digest('a'), ownershipEpoch: 1,
    } },
  } }, false, instant).status, 200);
  assert.equal(projectWorkspaceIngress(unservedFleet, unservedState, instant, true)?.failover?.activeRunnerId, first);
  unservedState = JSON.parse(JSON.stringify(unservedState)) as typeof unservedState;
  unservedFleet = unservedState.sharedFleet!;
  const secondAssignment = issueFleetUpdate(unservedFleet, unservedState, second, instant);
  assert.ok(secondAssignment);
  assert.equal(issueFleetUpdate(unservedFleet, unservedState, third, instant), undefined);
  completeUpdate(secondAssignment);
  const waiting = unservedFleet.observations[third]!;
  assert.equal(observeFleetRunner(unservedFleet, unservedState, third, { ...waiting, proxy: { ...waiting.proxy,
    workspaceIngress: { revision, dns: 'verified', https: 'verified', floating: {
      state: 'active', routesRevision: revision, leafDigest: digest('a'), ownershipEpoch: 2,
    } },
  } }, false, instant).status, 200);
  assert.equal(issueFleetUpdate(unservedFleet, unservedState, third, instant), undefined);
  assert.equal(observeFleetRunner(unservedFleet, unservedState, third, waiting, false, instant).status, 200);
  const thirdAssignment = issueFleetUpdate(unservedFleet, unservedState, third, instant);
  assert.ok(thirdAssignment);
  completeUpdate(thirdAssignment);
  assert.equal(projectWorkspaceIngress(unservedFleet, unservedState, instant, true)?.failover?.activeRunnerId, first);

  const degradedState = structuredClone(state);
  const degradedFleet = degradedState.sharedFleet!;
  degradedFleet.workspaceIngress!.lastVerifiedAt = instant;
  assert.ok(activateFleetRelease(degradedFleet, next, degradedFleet.revision));
  assert.equal(issueFleetUpdate(degradedFleet, degradedState, first, instant), undefined);

  function report(runner: string, stateName: 'active' | 'standby_ready', epoch?: number) {
    const prior = fleet.observations[runner]!;
    const ingress = { revision, dns: stateName === 'active' ? 'verified' : 'pending', https: 'verified',
      floating: { state: stateName, routesRevision: revision, leafDigest: digest('a'),
        ...(epoch === undefined ? {} : { ownershipEpoch: epoch }) } } as const;
    assert.equal(observeFleetRunner(fleet, state, runner, { ...prior, proxy: { ...prior.proxy, workspaceIngress: ingress } },
      false, instant).status, 200);
  }
  report(members[0]!, 'active', 5);
  report(members[1]!, 'standby_ready');
  report(members[2]!, 'standby_ready');
  const before = projectWorkspaceIngress(fleet, state, instant, true)!;
  assert.equal(before.failover?.state, 'protected');
  assert.equal(before.failover?.activeRunnerId, members[0]);
  report(members[1]!, 'active', 6);
  const after = projectWorkspaceIngress(fleet, state, instant, true)!;
  assert.deepEqual(after.dnsRecord, before.dnsRecord);
  assert.equal(after.state, 'ready');
  assert.equal(after.failover?.activeRunnerId, members[1]);
  assert.equal(projectWorkspaceIngress(fleet, state, instant, false)?.failover, undefined);
  assert.equal(projectWorkspaceIngress(fleet, state, instant, false)?.dnsRecord, undefined);
  report(members[0]!, 'standby_ready');
  assert.ok(activateFleetRelease(fleet, next, fleet.revision));
  assert.equal(issueFleetUpdate(fleet, state, members[1]!, instant), undefined);
  const handoffState = structuredClone(state);
  const handoffFleet = handoffState.sharedFleet!;
  const formerStandby = issueFleetUpdate(handoffFleet, handoffState, members[0]!, instant);
  assert.ok(formerStandby);
  const newOwner = handoffFleet.observations[members[0]!]!;
  assert.equal(observeFleetRunner(handoffFleet, handoffState, members[0]!, { ...newOwner, proxy: { ...newOwner.proxy,
    workspaceIngress: { revision, dns: 'verified', https: 'verified', floating: {
      state: 'active', routesRevision: revision, leafDigest: digest('a'), ownershipEpoch: 7,
    } },
  } }, false, instant).status, 200);
  assert.equal(issueFleetUpdate(handoffFleet, handoffState, members[0]!, instant), undefined);
  assert.ok(issueFleetUpdate(handoffFleet, handoffState, members[2]!, instant),
    'An issued download for the new gateway owner must not hold up the standbys');

  const standby = members[2]!;
  const standbyAssignment = issueFleetUpdate(fleet, state, standby, instant)!;
  assert.ok(standbyAssignment);
  assert.equal(issueFleetUpdate(fleet, state, members[1]!, instant), undefined);
  const sample = fleet.observations[standby]!;
  const update = { assignmentId: standbyAssignment.id, generation: standbyAssignment.generation, sequence: 1, state: 'draining' } as const;
  assert.equal(observeFleetRunner(fleet, state, standby, { ...sample, update }, false, instant).status, 200);
  // Another peer lost its HTTPS evidence while this runner was fetching the
  // reviewed package. The same grant can still fetch both signed parts.
  delete fleet.observations[members[0]!]!.proxy.workspaceIngress;
  assert.equal(issueFleetUpdate(fleet, state, standby, instant), undefined);
  assert.deepEqual(fleetUpdateArtifact(fleet, state, standby, standbyAssignment.id, standbyAssignment.nativePackage.artifactDigest, instant),
    standbyAssignment.nativePackage);
  assert.equal(observeFleetRunner(fleet, state, standby, { ...sample,
    update: { ...update, sequence: 2, state: 'applying' } }, false, instant).status, 409);
});

test('certificate batches coalesce across restart and require a verified replacement under the reviewed binding', () => {
  const { state } = enrolled(spoke);
  const runner = state.runners[runnerId]!;
  const tls = { mode: 'dns_01', connectionId: 'dns', connectionRevision: 3, dnsReleaseId: 'dns-release',
    bundleDigest: digest('5'), zoneId: 'zone', zoneName: 'example' } as const;
  runner.target.tls = tls;
  runner.target.tlsPolicyRevision = 0;
  runner.certificateRenewalCapable = true;
  const original = { state: 'verified', checkedAt: stamp(now), certificateFingerprint: digest('6'),
    validUntil: stamp(now + 11 * 86_400_000) } as const;
  runner.observed = { bindingRevision: 1, installProfileDigest: runner.receipt.installProfileDigest,
    artifactDigest: runner.target.package.artifactDigest, privateAddress: runner.target.privateAddress,
    preflight: { service: 'passed', compose: 'passed', storage: 'passed', registry: 'passed', ingress: 'passed' },
    capacity: observation().capacity, tls: original };
  const choice = { connectionId: tls.connectionId, connectionRevision: tls.connectionRevision, releaseId: tls.dnsReleaseId,
    bundleDigest: tls.bundleDigest, packageName: '@platfolio/cloudflare', state: 'available',
    zones: [{ id: tls.zoneId, name: tls.zoneName }] } as const satisfies Model['ServerRunnerDnsChoice'];
  const choices = [choice];
  const snapshot = certificateSnapshot(state, spoke, choices, now, now);
  assert.equal(snapshot.items[0]?.status, 'expiring');
  assert.equal(snapshot.items[0]?.renewal, 'automatic');
  assert.equal(snapshot.targets.length, 1);
  assert.equal(certificateSnapshot(state, outsider, choices, now, now).items.length, 0);
  assert.equal(certificateSnapshot(state, spoke, [], now, now).targets.length, 0);
  assert.equal(certificateSnapshot(state, spoke, choices, now, now + 100_000).items[0]?.status, 'unverified');
  const downgraded = managedServerRunners(JSON.parse(JSON.stringify(state)));
  downgraded.runners[runnerId]!.certificateRenewalCapable = false;
  assert.equal(certificateSnapshot(downgraded, spoke, choices, now, now).targets.length, 0);

  queueCertificateRenewals(state, 'initial', snapshot.targets, choices, now);
  const assignment = runnerCertificateAssignment(state, runnerId, now);
  assert.ok(assignment);
  const recovered = managedServerRunners(JSON.parse(JSON.stringify(state)));
  queueCertificateRenewals(recovered, 'parallel', snapshot.targets, choices, now);
  assert.equal(runnerCertificateAssignment(recovered, runnerId, now)?.assignmentId, assignment.assignmentId);
  assert.equal(Object.keys(recovered.certificateRenewals!.assignments).length, 1);
  observeCertificateRenewal(recovered, runnerId, { ...runner.observed,
    certificateRenewalResult: { assignmentId: assignment.assignmentId, state: 'renewed' } }, true, now);
  assert.equal(certificateOperation(recovered, 'initial', now)?.[0]?.state, 'running');
  const laterLeaf = { ...original, certificateFingerprint: digest('7'), validUntil: stamp(now + 80 * 86_400_000) };
  observeCertificateRenewal(recovered, runnerId, { ...runner.observed, tls: laterLeaf }, true, now);
  assert.equal(certificateOperation(recovered, 'initial', now)?.[0]?.state, 'renewed');
  assert.equal(certificateOperation(recovered, 'parallel', now)?.[0]?.state, 'renewed');
  assert.equal(runnerCertificateAssignment(recovered, runnerId, now), undefined);
  queueCertificateRenewals(recovered, 'revoked-grant', snapshot.targets, [], now);
  assert.equal(certificateOperation(recovered, 'revoked-grant', now)?.[0]?.state, 'blocked');
});

test('hub and authorized spoke claims compete for the same reservation after reload', () => {
  const { fleet, state } = enrolled();
  const offer = changeFleetDelegation(fleet, hub, { action: 'offer_delegation', expectedRevision: fleet.revision, consumer: spoke });
  assert.ok('body' in offer);
  const accept = { action: 'accept_delegation', expectedRevision: fleet.revision, delegationId: offer.body.id } as const;
  assert.equal(changeFleetDelegation(fleet, outsider, accept).status, 403);
  assert.equal(changeFleetDelegation(fleet, spoke, accept).status, 200);

  function work(id: string, subject: Model['ServerFabricPlacementSubject'], delegationId: string) {
    const review: Model['ServerFabricPlacementPlan'] = {
      policy: 'first_eligible', fabricId: fleet.id, fabricRevision: fleet.revision, subject,
      servicePlanDigest: digest('f'), integrationDigest: previous.release.bundleDigest, serviceNames: ['web'],
      resources, candidates: [{ runnerId, bindingRevision: 1, state: 'eligible' }],
    };
    const input: Model['SharedServerFleetOfferInput'] = { delegationId, operationId: 'operation-' + id, workloadId: id,
      planDigest: digest('b'), servicePlanDigest: review.servicePlanDigest, requirements: resources,
      desiredPin: { kind: 'release', releaseId: id, digest: digest('f') } };
    return { input, review };
  }
  const hubWork = work('workspace', { kind: 'workspace', name: 'work', packageReleaseId: 'release' }, fleet.id);
  const spokeWork = work('app', { kind: 'app_environment', appId: 'app', environment: 'staging', releaseId: 'release' }, offer.body.id);
  assert.equal(submitFleetOffer(fleet, outsider, spokeWork.input, spokeWork.review, now).status, 403);
  assert.equal(submitFleetOffer(fleet, hub, hubWork.input, hubWork.review, now).status, 201);
  assert.equal(submitFleetOffer(fleet, spoke, spokeWork.input, spokeWork.review, now).status, 201);
  const reloaded = structuredClone(fleet);
  const [first, second] = listFleetOffers(reloaded, state, runnerId, now);
  const claim = (item: Model['ServerFabricOffer']) => ({ bindingRevision: 1, offerId: item.id, planDigest: item.planDigest,
    round: item.round, capacity: observation().capacity });
  assert.equal(claimFleetOffer(reloaded, state, runnerId, claim(first!), 'workspace-claim', now).status, 201);
  assert.equal(claimFleetOffer(reloaded, state, runnerId, claim(second!), 'app-claim', now).status, 422);
  assert.equal(readFleetWorkload(reloaded, outsider, 'workspace', now), undefined);
  assert.equal(readFleetWorkload(reloaded, hub, 'workspace', now)?.placement.state, 'reserved');
  assert.equal(changeFleetDelegation(reloaded, hub, { action: 'revoke_delegation', expectedRevision: reloaded.revision, delegationId: offer.body.id }).status, 200);
  assert.equal(claimFleetOffer(reloaded, state, runnerId, claim(second!), 'app-after-revoke', now).status, 403);
  assert.equal(readFleetWorkload(reloaded, spoke, 'app', now)?.placement.state, 'offering');
});

test('a runner can read only the retained plan for its acknowledged, current placement lease', () => {
  const { fleet, state } = enrolled();
  const review = { policy: 'first_eligible', fabricId: fleet.id, fabricRevision: fleet.revision,
    subject: { kind: 'workspace', name: 'starter-web', packageReleaseId: 'release' },
    servicePlanDigest: digest('f'), integrationDigest: previous.release.bundleDigest, serviceNames: ['web'], resources,
    candidates: [{ runnerId, bindingRevision: 1, state: 'eligible' }] } satisfies Model['ServerFabricPlacementPlan'];
  const input = { delegationId: fleet.id, operationId: 'operation', workloadId: 'workspace',
    planDigest: digest('b'), servicePlanDigest: review.servicePlanDigest, requirements: resources,
    desiredPin: { kind: 'release', releaseId: 'release', digest: digest('f') } } satisfies Model['SharedServerFleetOfferInput'];
  const execution = { plan: { rel: 'execution-plan', href: 'https://fleet.example/approved-plan' }, scopedInputRefs: [] };
  assert.equal(submitFleetOffer(fleet, hub, input, review, now, execution).status, 201);
  assert.equal(submitFleetOffer(fleet, hub, input, review, now, { ...execution, scopedInputRefs: ['different'] }).status, 409);
  const [offer] = listFleetOffers(fleet, state, runnerId, now);
  assert.ok(offer);
  const claim = claimFleetOffer(fleet, state, runnerId, { bindingRevision: 1, offerId: offer.id, planDigest: offer.planDigest,
    round: offer.round, capacity: observation().capacity }, 'workspace-claim', now);
  assert.ok('body' in claim);
  const initial = claim.body;
  assert.equal(readFleetExecutionPlan(fleet, state, runnerId, initial.placementId, initial, now).status, 412);
  const started = observeFleetRunner(fleet, state, runnerId, { ...observation(previous, now + 1000),
    deployment: { assignmentId: initial.id, sequence: 1, state: 'started' } }, false, now + 1000);
  const lease = 'body' in started ? started.body.deployment?.assignment : undefined;
  assert.ok(lease);
  assert.deepEqual(readFleetExecutionPlan(fleet, state, runnerId, lease.placementId, lease, now + 1000), {
    status: 200, body: { ...execution, placementId: lease.placementId, servicePlanDigest: review.servicePlanDigest },
  });
  assert.equal(readFleetExecutionPlan(fleet, state, randomUUID(), lease.placementId, lease, now + 1000).status, 403);
  assert.equal(readFleetExecutionPlan(fleet, state, runnerId, 'another-placement', lease, now + 1000).status, 412);
  assert.equal(readFleetExecutionPlan(fleet, state, runnerId, lease.placementId, lease, Date.parse(lease.expiresAt)).status, 412);
  const revoked = structuredClone(state);
  revoked.runners[runnerId]!.receipt.state = 'revoked';
  assert.equal(readFleetExecutionPlan(fleet, revoked, runnerId, lease.placementId, lease, now + 1000).status, 403);
});

test('the fleet requires a signed managed PostgreSQL profile before offering a stateful app', () => {
  const { fleet, state } = enrolled(spoke);
  const appId = randomUUID();
  const environment = samplePlan().environments[0]!;
  const plan = samplePlan({ provider: 'server', teamId: spoke.teamId, instanceId: appId, environments: [{
    ...environment, buckets: [], domains: [], services: [{ ...environment.services[0]!, replicas: 1,
      references: [{ database: 'app-db', variable: 'DATABASE_URL' }],
    }],
  }] });
  const target: HostingTarget = { id: appId, teamId: spoke.teamId, name: 'fixture-app', provider: 'server', workspaceId: fleet.id };
  assert.equal(observeFleetRunner(fleet, state, runnerId, observation(previous, now), false, now).status, 200);
  const unsupported = reviewFleetApp(fleet, state, target, plan, previous.release.bundleDigest, 1, now);
  assert.ok(unsupported && 'blocker' in unsupported);
  assert.match(unsupported.blocker.message, /supports managed PostgreSQL/);
  const desired = fleet.rollouts[fleet.desiredRolloutId!]!.desired;
  desired.managedPostgres = true;
  const selected = reviewFleetApp(fleet, state, target, plan, previous.release.bundleDigest, 1, now);
  assert.ok(selected && 'placement' in selected);
  assert.deepEqual(selected.placement.serviceNames, ['api', 'app-db']);
  assert.equal(selected.placement.resources.storageBytes, 4 * 1024 ** 3);
});

test('an expired first app attempt permits a native update and only the original runner can release the empty placement', () => {
  const { fleet, state } = enrolled(spoke);
  const appId = randomUUID();
  const environment = 'production';
  const workloadId = randomUUID();
  const operationId = randomUUID();
  const pin = { kind: 'release', id: 'fixture-release', digest: digest('a') } as const;
  const offer = { workloadId, operationId, delegationId: fleet.id, desiredPin: pin, requirements: resources,
    planDigest: digest('d'), servicePlanDigest: digest('e') };
  const review: Model['ServerFabricPlacementPlan'] = {
    fabricId: fleet.id, fabricRevision: fleet.revision, integrationDigest: previous.release.bundleDigest,
    subject: { kind: 'app_environment', appId, environment, releaseId: pin.id },
    policy: 'first_eligible', resources, servicePlanDigest: offer.servicePlanDigest, serviceNames: ['keycloak'],
    candidates: [{ runnerId, bindingRevision: 1, state: 'eligible' }],
  };
  assert.equal(submitFleetOffer(fleet, spoke, offer, review, now).status, 201);
  const claimOf = (at: number) => {
    const [candidate] = listFleetOffers(fleet, state, runnerId, at);
    assert.ok(candidate);
    return { offerId: candidate.id, round: candidate.round, bindingRevision: 1, planDigest: candidate.planDigest,
      capacity: observation(previous, at).capacity };
  };
  const claim = claimOf(now);
  const first = claimFleetOffer(fleet, state, runnerId, claim, 'initial', now);
  assert.ok('body' in first);
  const report = (deployment: Model['ServerFabricPlacementEvent'], at: number, verified: boolean, installed = previous) =>
    observeFleetRunner(fleet, state, runnerId, { ...observation(installed, at), deployment }, verified, at);
  assert.equal(report({ assignmentId: first.body.id, sequence: 1, state: 'started' }, now, false).status, 200);
  assert.ok(activateFleetRelease(fleet, next, fleet.revision));
  const update = issueFleetUpdate(fleet, state, runnerId, now)!;
  const phase = (state: 'draining' | 'applying' | 'verified', sequence: number) =>
    ({ assignmentId: update.id, generation: update.generation, state, sequence });
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...observation(), update: phase('draining', 1) }, false, now).status, 200);
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...observation(), update: phase('applying', 2) }, false, now).status, 409);
  const later = Date.parse(fleet.placements[operationId]!.attempt!.assignment.expiresAt) + 1000;
  assert.equal(observeFleetRunner(fleet, state, runnerId, observation(previous, later), false, later).status, 200);
  assert.deepEqual(listFleetOffers(fleet, state, runnerId, later), []);
  assert.equal(claimFleetOffer(fleet, state, runnerId, { ...claim, capacity: observation(previous, later).capacity }, 'during-drain', later).status, 412);
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...observation(previous, later), update: phase('applying', 2) }, false, later).status, 200);
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...observation(next, later), update: phase('verified', 3) }, false, later).status, 200);

  const retry = { ...offer, operationId: randomUUID() };
  const fresh = { ...review, fabricRevision: fleet.revision, integrationDigest: next.release.bundleDigest };
  assert.equal(submitFleetOffer(fleet, spoke, retry, fresh, later).status, 409);
  const reconciled = claimFleetOffer(fleet, state, runnerId, claimOf(later), 'readback', later);
  assert.ok('body' in reconciled);
  assert.equal(reconciled.body.mode, 'reconcile');
  assert.equal(reconciled.body.placementId, first.body.placementId);
  const cleanup = { assignmentId: reconciled.body.id, sequence: 1, state: 'cleaned_up' as const,
    observedDigest: offer.servicePlanDigest };
  assert.equal(report(cleanup, later, false, next).status, 409);
  assert.equal(report({ ...cleanup, observedDigest: digest('f') }, later, true, next).status, 409);
  assert.equal(report(cleanup, later, true, next).status, 200);
  assert.equal(report(cleanup, later, true, next).status, 200);
  assert.equal(readFleetWorkload(fleet, spoke, workloadId, later)?.placement.state, 'blocked');
  assert.equal(readFleetWorkload(fleet, outsider, workloadId, later), undefined);
  const otherApp = { ...fresh, subject: { ...fresh.subject, appId: randomUUID() } };
  assert.equal(submitFleetOffer(fleet, spoke, retry, otherApp, later).status, 409);
  assert.equal(submitFleetOffer(fleet, spoke, retry, fresh, later).status, 201);
  const second = claimFleetOffer(fleet, state, runnerId, claimOf(later), 'new-review', later);
  assert.ok('body' in second);
  assert.equal(second.body.mode, 'execute');
  assert.notEqual(second.body.placementId, first.body.placementId);
  assert.equal(fleet.workloadOperations?.[operationId]?.operationId, operationId);
});

test('the spoke reviews, leases, and rolls back an exact app recipe on the serving placement', async () => {
  const { fleet, state } = enrolled(spoke);
  const appId = randomUUID();
  const snapshots = [
    { image: 'ghcr.io/platfolio-fixtures/starter-web:rehearsal.1', digest: digest('1') },
    { image: 'ghcr.io/platfolio-fixtures/starter-web@' + digest('2'), digest: digest('2') },
  ];
  const initial = samplePlan().environments[1]!;
  const target: HostingTarget = { id: appId, teamId: spoke.teamId, name: 'starter-web', provider: 'server', workspaceId: fleet.id };

  async function deploy(revision: number, time: number, prior?: string, rollback = false) {
    const capacity = { ...observation(previous, time).capacity, memoryBytes: 16 * 1024 ** 3, storageBytes: 64 * 1024 ** 3,
      availableStorageBytes: 64 * 1024 ** 3 - 1000 };
    const sample = { ...observation(previous, time), capacity };
    assert.equal(observeFleetRunner(fleet, state, runnerId, sample, false, time).status, 200);
    const image = snapshots[revision]!;
    const plan = samplePlan({ provider: 'server', teamId: spoke.teamId, instanceId: appId, planHash: 'revision-' + revision, environments: [{
      ...initial, databases: [], services: [{ ...initial.services[0]!, ...image, secrets: [{ name: 'WEBHOOK_KEY', source: 'customer-held' }] }],
    }] });
    const pinnedImage = image.image.split('@')[0] + '@' + image.digest;
    const combined = structuredClone(plan);
    combined.environments[0]!.services[0]!.image = pinnedImage;
    assert.deepEqual(fleetRecipeFor(spoke, plan), fleetRecipeFor(spoke, combined));
    combined.environments[0]!.services[0]!.image = image.image.split('@')[0] + '@' + digest('f');
    assert.equal(fleetRecipeFor(spoke, combined), undefined);
    const selected = reviewFleetApp(fleet, state, target, plan, previous.release.bundleDigest, 1, time);
    assert.ok(selected && 'placement' in selected);
    const approved = { id: randomUUID(), digest: digest('4'), proposed: { kind: 'source' as const, digest: image.digest, sourceCommit: String(revision + 1).repeat(40), composeDigest: digest('b') },
      serverFabricPlacement: selected.placement };
    assert.equal(canRollbackFleetApp(fleet, approved), rollback);
    const reviewed = { ...target, appIntegrations: selected.evidence, serverOperation: { id: approved.id, ...(prior ? { previous: prior } : {}) } };
    assert.equal(queueFleetApp(fleet, reviewed, plan, approved, localhost, rollback, time), true);
    assert.equal(queueFleetApp(fleet, reviewed, plan, approved, localhost, rollback, time), undefined);
    const [offer] = listFleetOffers(fleet, state, runnerId, time);
    assert.ok(offer);
    const claimed = claimFleetOffer(fleet, state, runnerId, { bindingRevision: 1, offerId: offer.id, planDigest: offer.planDigest,
      round: offer.round, capacity }, 'claim-' + approved.id, time);
    assert.ok('body' in claimed);
    assert.equal(readFleetRecipe(fleet, state, runnerId, claimed.body.placementId, claimed.body, time).status, 412);
    const begun = observeFleetRunner(fleet, state, runnerId, { ...sample,
      deployment: { assignmentId: claimed.body.id, sequence: 1, state: 'started' } }, false, time);
    const started = 'body' in begun ? begun.body.deployment?.assignment : undefined;
    assert.ok(started);
    const wrong = { ...started, scope: outsider };
    assert.equal(readFleetRecipe(fleet, state, runnerId, started.placementId, wrong, time).status, 412);
    const recipe = readFleetRecipe(fleet, state, runnerId, started.placementId, started, time);
    assert.ok('body' in recipe);
    assert.equal(recipe.body.recipe.services[0]?.image, pinnedImage);
    assert.deepEqual(recipe.body.recipe.inputs.map(input => input.variable), ['WEBHOOK_KEY']);
    const report = { ...sample, deployment: { assignmentId: started.id, sequence: 2, state: 'verified' as const,
      observedDigest: started.servicePlanDigest } };
    assert.equal(await observeFleetApp(fleet, state, reviewed, plan, approved.id, time, async () => false), 'pending');
    assert.equal(observeFleetRunner(fleet, state, runnerId, report, false, time).status, 409);
    assert.equal(observeFleetRunner(fleet, state, runnerId, report, true, time).status, 200);
    const snapshot = await observeFleetApp(fleet, state, reviewed, plan, approved.id, time, async () => false);
    assert.equal(typeof snapshot === 'object' && snapshot.services[0]?.deployedDigest, image.digest);
    return { operation: approved.id, placement: started.placementId, digest: started.servicePlanDigest };
  }

  const original = await deploy(0, now);
  const updated = await deploy(1, now + 1000, original.digest);
  const restored = await deploy(0, now + 2000, updated.digest, true);
  assert.equal(original.placement, updated.placement);
  assert.equal(updated.placement, restored.placement);
  assert.equal(original.digest, restored.digest);
  assert.equal(fleet.placements[original.operation]?.released, true);
  assert.equal(fleet.placements[updated.operation]?.released, true);
  assert.equal(fleet.placements[restored.operation]?.verified, true);
});

test('a signed update belongs to one host and generation and can rejoin only after the pinned version verifies', () => {
  const { fleet, state } = enrolled();
  assert.ok(activateFleetRelease(fleet, next, fleet.revision));
  assert.equal(projectFleetServer(fleet, state, runnerId, now)?.state, 'queued');
  const assignment = issueFleetUpdate(fleet, state, runnerId, now);
  assert.ok(assignment);
  const owner = generateKeyPairSync('ed25519');
  const other = generateKeyPairSync('ed25519');
  const envelope = signFleetUpdate(assignment, owner.privateKey);
  assert.deepEqual(verifyFleetUpdate(envelope, runnerRawKey(owner.publicKey)), assignment);
  assert.equal(verifyFleetUpdate(envelope, runnerRawKey(other.publicKey)), undefined);
  const update = { assignmentId: assignment.id, generation: assignment.generation };
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...observation(),
    update: { ...update, sequence: 1, state: 'applying' } }, false, now).status, 409);
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...observation(),
    update: { ...update, sequence: 1, state: 'draining' } }, false, now).status, 200);
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...observation(),
    update: { ...update, sequence: 2, state: 'applying' } }, false, now).status, 200);
  assert.equal(projectFleetServer(fleet, state, runnerId, now)?.state, 'upgrading');
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...observation(),
    update: { ...update, sequence: 3, state: 'verified' } }, false, now).status, 422);
  const fresh = now + 1000;
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...observation(next, fresh),
    update: { ...update, sequence: 3, state: 'verified' } }, false, fresh).status, 200);
  assert.equal(projectFleetServer(fleet, state, runnerId, fresh)?.state, 'ready');
});

test('fleet-specific proof binds the encoded request, issuer and scoped key', () => {
  const key = generateKeyPairSync('ed25519');
  const other = generateKeyPairSync('ed25519');
  const target = { method: 'POST' as const, path: '/fleet/claims', body: '{"claim":1}', requestKey: 'a-valid-request-key' };
  const token = writeFleetRunnerProof(target, { fleetId: 'fleet-one', runnerId, bindingRevision: 2 }, localhost, key.privateKey, now);
  const proof = readFleetRunnerProof(token, target, 'fleet-one', runnerId, localhost, now);
  assert.ok(proof && verifyRunnerProof(proof, runnerRawKey(key.publicKey)));
  assert.equal(verifyRunnerProof(proof, runnerRawKey(other.publicKey)), false);
  assert.equal(readFleetRunnerProof(token, target, 'fleet-two', runnerId, localhost, now), undefined);
  assert.equal(readFleetRunnerProof(token, { ...target, body: '{}' }, 'fleet-one', runnerId, localhost, now), undefined);
  assert.equal(readFleetRunnerProof(token, target, 'fleet-one', runnerId, localhost, now + 60_000), undefined);
});

test('a seven-day fleet installer registers distinct keys and browser downloads stay session-bound and single-disclosure', async () => {
  const { loadSpec } = await import('@platfolio/api-contract');
  const { prepareFleetDownload, takeFleetDownload } = await import('../src/fleet/shared-fleet-installer.ts');
  const { challengeDiscoveredRunner, registerDiscoveredRunner, discoveredRunnerProposal, decideDiscoveredRunner } =
    await import('../src/fleet/server-runner-discovery.ts');
  const { runnerDigest, runnerFingerprint } = await import('../src/fleet/server-runner-wire.ts');
  const spec = loadSpec(await readFile(new URL('../../../design/openapi.yaml', import.meta.url), 'utf8'));
  const state = managedServerRunners();
  const fleet = newSharedServerFleet(hub);
  state.sharedFleet = fleet;
  const issuer = generateKeyPairSync('ed25519');
  const nativePublisher = generateKeyPairSync('ed25519');
  const publisherKey = runnerRawKey(nativePublisher.publicKey);
  const publisherKeyId = 'ed25519-' + runnerFingerprint(publisherKey).slice(7);
  const launcher = 'test "$#" -eq 0\n';
  const desired = release('1.0.0', '1');
  const packages = Object.values(desired.native).map(pkg => ({ ...pkg, publisherKeyId, launcherDigest: runnerDigest(launcher) }));
  desired.native = Object.fromEntries(packages.map(pkg => [pkg.platform, pkg]));
  assert.ok(activateFleetRelease(fleet, desired, fleet.revision));
  const distribution = { packages, launcher, publisherKey };
  const id = randomUUID();
  const actor = { id: 'owner', sessionDigest: digest('8'), email: 'owner@example.test' };
  const prepared = prepareFleetDownload(state, id, fleet.revision, 'idempotent-download', actor,
    { api: localhost, site: localhost, operationPath: '/installer' }, issuer.privateKey, distribution, spec, now);
  assert.ok('body' in prepared);
  assert.equal(prepared.body.download.href, localhost + '/installer/' + id);
  assert.equal(takeFleetDownload(state, id, { ...actor, sessionDigest: digest('7') }, issuer.privateKey, distribution, spec, now).status, 404);
  const delivered = takeFleetDownload(state, id, actor, issuer.privateKey, distribution, spec, now);
  assert.ok('body' in delivered);
  assert.equal(runnerDigest(delivered.body), prepared.body.digest);
  assert.equal(takeFleetDownload(state, id, actor, issuer.privateKey, distribution, spec, now).status, 412);
  const encoded = /^profile_envelope='([^']+)'/m.exec(delivered.body)?.[1];
  assert.ok(encoded);
  const { profileDigest, credential, profile } = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8')) as {
    profileDigest: string; credential: string; profile: Model['ServerRunnerDiscoveryInstallerProfile'];
  };
  const day = 86_400_000;
  assert.equal(Date.parse(profile.expiresAt) - Date.parse(profile.issuedAt), 7 * day);
  assert.equal(JSON.stringify(state).includes(credential), false);
  assert.equal(prepared.body.filename, 'platfolio-runner-installer.sh');
  assert.equal(delivered.filename, prepared.body.filename);
  const another = prepareFleetDownload(state, randomUUID(), fleet.revision, 'another-download', actor,
    { api: localhost, site: localhost, operationPath: '/installer' }, issuer.privateKey, distribution, spec, now + day);
  assert.ok('body' in another);
  assert.equal(another.body.expiresAt, prepared.body.expiresAt);
  assert.equal(another.body.digest, prepared.body.digest);
  const unclaimed = another.body.download.href.split('/').at(-1)!;
  assert.equal(fleetInventory(fleet, state, hub, now)?.enrollment?.registrationCount, 0);

  const host = (index: number): Model['ServerRunnerDiscoveredHost'] => ({ hostname: 'cp' + index + '.example',
    architecture: 'x86_64', distribution: 'debian', distributionVersion: '13', runnerVersion: '1.0.0',
    addresses: ['10.0.0.' + index], listenerAddress: '10.0.0.' + index, artifactDigest: packages[0]!.artifactDigest });
  const hostInput = (index: number, keys: { publicKey: ReturnType<typeof generateKeyPairSync>['publicKey'] }) => ({
    protocol, installProfileDigest: profileDigest, signingPublicKey: runnerRawKey(keys.publicKey), host: host(index),
  });
  const makeHost = (index: number, clock: number) => {
    const keys = generateKeyPairSync('ed25519');
    const input = hostInput(index, keys);
    const challenge = challengeDiscoveredRunner(state, credential, input, clock);
    assert.equal(challenge.status, 201);
    assert.ok('body' in challenge);
    const proof = { challengeId: challenge.body.id,
      signature: sign(null, Buffer.from(challenge.body.signingBytes, 'base64url'), keys.privateKey).toString('base64url') };
    return { proof, input, challenge: challenge.body, requestKey: 'register-host-' + index };
  };
  const cp1 = makeHost(1, now);
  const cp2 = makeHost(2, now);
  assert.deepEqual(challengeDiscoveredRunner(state, credential, cp1.input, now), { status: 201, body: cp1.challenge });
  assert.notEqual(cp1.challenge.targetId, cp2.challenge.targetId);
  const registration = registerDiscoveredRunner(state, credential, cp1.proof, cp1.requestKey, now);
  assert.equal(registration?.status, 201);
  assert.ok(registration && 'body' in registration);
  const recovered = managedServerRunners(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(registerDiscoveredRunner(recovered, credential, cp1.proof, cp1.requestKey, now + 1000), registration);
  assert.equal(registerDiscoveredRunner(recovered, credential, cp1.proof, 'different-request', now + 1000)?.status, 409);
  assert.equal(challengeDiscoveredRunner(state, credential, cp1.input, now + 1000).status, 409);
  assert.equal(challengeDiscoveredRunner(managedServerRunners(), credential, cp1.input, now + 1000).status, 401);
  assert.equal(registerDiscoveredRunner(state, credential, cp2.proof, cp2.requestKey, now + 1000)?.status, 201);

  const cp3 = makeHost(3, now + day);
  assert.equal(registerDiscoveredRunner(state, credential, cp3.proof, cp3.requestKey, now + day)?.status, 201);
  assert.equal(fleetInventory(fleet, state, hub, now + day)?.enrollment?.registrationCount, 3);
  assert.equal(challengeDiscoveredRunner(state, credential, hostInput(5, generateKeyPairSync('ed25519')), now + 7 * day).status, 401);
  const offer = changeFleetDelegation(fleet, hub, { action: 'offer_delegation', expectedRevision: fleet.revision, consumer: spoke });
  assert.ok('body' in offer);
  assert.ok('body' in changeFleetDelegation(fleet, spoke, { action: 'accept_delegation', delegationId: offer.body.id, expectedRevision: fleet.revision }));
  assert.equal(fleetInventory(fleet, state, spoke, now + day)?.enrollment, undefined);

  const unused = makeHost(4, now + day);
  const replacement = prepareFleetDownload(state, randomUUID(), fleet.revision, 'replace-download', actor,
    { api: localhost, site: localhost, operationPath: '/installer' }, issuer.privateKey, distribution, spec, now + day, 1);
  assert.ok('body' in replacement);
  assert.equal(replacement.body.filename, prepared.body.filename);
  assert.notEqual(replacement.body.digest, prepared.body.digest);
  assert.equal(takeFleetDownload(state, unclaimed, actor, issuer.privateKey, distribution, spec, now + day).status, 412);
  assert.equal(registerDiscoveredRunner(state, credential, unused.proof, unused.requestKey, now + day)?.status, 401);
  assert.equal(prepareFleetDownload(state, randomUUID(), fleet.revision, 'stale-replacement', actor,
    { api: localhost, site: localhost, operationPath: '/installer' }, issuer.privateKey, distribution, spec, now + day, 1).status, 412);

  const idToApprove = registration.body.runnerId;
  assert.equal(fleetInventory(fleet, state, hub, now + 8 * day)?.awaitingApproval.length, 3);
  const review = discoveredRunnerProposal(state, idToApprove)!.view;
  assert.equal(decideDiscoveredRunner(state, idToApprove, { action: 'approve', expectedDigest: review.reviewDigest,
    keyFingerprint: review.fingerprint }, actor.id, issuer.privateKey, now + 8 * day).status, 200);
  assert.equal(state.discovery.registrations[idToApprove]!.receipt.state, 'pending_approval');
  const approved = fleetInventory(fleet, state, hub, now + 8 * day);
  assert.equal(approved?.awaitingApproval.length, 2);
  assert.equal(approved?.servers.find(row => row.id === idToApprove)?.state, 'checking');
});

test('the browser and MCP capability declarations are locked to the approved operation schemas', async () => {
  const { readProductContract, approvedProductContribution } = await import('@platfolio/api-contract/product');
  const [{ default: verify }, sitemap, openapi, mcp] = await Promise.all([
    import('../../../apps/api/src/product-contribution.ts').then(module => ({ default: module.productContributionPolicy })),
    ...['sitemap', 'openapi', 'mcp'].map(name => readFile(new URL('../../../design/' + name + '.yaml', import.meta.url), 'utf8')),
  ] as const);
  const contract = readProductContract({ sitemap: sitemap as string, openapi: openapi as string, mcp: mcp as string });
  const { runnerOperations } = await import('../../../packages/web-session/src/runner-continuation.ts');
  for (const [id, [method, path]] of Object.entries(runnerOperations)) {
    const operation = contract.operations.get(id);
    assert.equal(operation?.method, method);
    assert.equal(operation?.path, path);
  }
  const contribution = approvedProductContribution(contract, '@platfolio/server');
  assert.ok(contribution);
  assert.ok(contribution.operationIds.includes('recordSharedServerFleetObservation'));
  assert.equal(contribution.tools.some(tool => /installer|claim|update_assignment/.test(tool)), false);
  const { runtimeIntegrationManifest } = await import('../../../packages/contracts/src/runtime-integration.ts');
  const manifest = runtimeIntegrationManifest.parse({
    name: '@platfolio/server', version: '1.0.0', platfolioIntegration: {
      format: 1, sdk: '^1.0.0', entry: './dist/index.mjs', productContribution: contribution,
      capabilities: [{ name: 'installation', targets: [{ role: 'hub', process: 'api' }],
        permissions: [{ operation: 'manage-installation', resource: 'server-runner', access: 'write' }] }],
    },
  });
  const check = verify(contract);
  assert.equal(check(manifest), true);
  assert.ok(contribution.cliCommands?.includes('runner.doctor'));
  const scopedPullCandidate = { ...manifest, version: '0.0.0-staging.51516463414.1',
    platfolioIntegration: { ...manifest.platfolioIntegration, productContribution: {
      ...contribution, schemaDigest: 'sha256:9af213d8cb4444dec891947f3c07fd753a2557be21a91b21f2a2268a55cf1033',
    } } };
  assert.equal(check(scopedPullCandidate), true);
  assert.equal(check({ ...scopedPullCandidate, version: '0.13.18' }), false);
  assert.equal(check({ ...scopedPullCandidate, platfolioIntegration: { ...scopedPullCandidate.platfolioIntegration,
    productContribution: { ...scopedPullCandidate.platfolioIntegration.productContribution, operationIds: [] } } }), false);
  const previousContribution = { ...contribution,
    schemaDigest: 'sha256:50cc688d0197f465515b8bbe766a59d972b4e458cc22f1236aadc8b779ed4033' };
  const previousManifest = { ...manifest, version: '0.13.7',
    platfolioIntegration: { ...manifest.platfolioIntegration, productContribution: previousContribution } };
  assert.equal(check(previousManifest), true);
  assert.equal(check({ ...previousManifest, version: '0.13.6' }), true);
  assert.equal(check({ ...previousManifest, version: '0.13.8' }), false);
  assert.equal(check({ ...previousManifest, platfolioIntegration: { ...previousManifest.platfolioIntegration,
    productContribution: { ...previousContribution, routeIds: [] } } }), false);
  assert.equal(check({ ...manifest, platfolioIntegration: { ...manifest.platfolioIntegration,
    productContribution: { ...contribution, cliCommands: ['runner.shell'] } } }), false);
  assert.equal(check({ ...manifest, name: '@platfolio/another' }), false);
  assert.equal(check({ ...manifest, platfolioIntegration: { ...manifest.platfolioIntegration,
    productContribution: { ...contribution, operationIds: [...contribution.operationIds, 'approvePlan'] } } }), false);
  assert.equal(check({ ...manifest, platfolioIntegration: { ...manifest.platfolioIntegration,
    productContribution: { ...contribution, schemaDigest: digest('a') } } }), false);
});

test('updater waits for active writes, restores the previous signed package and replays a lost terminal report', async () => {
  const { convergeFleetRunner } = await import('../src/runner/fleet-update.ts');
  const { fleet, state } = enrolled();
  assert.ok(activateFleetRelease(fleet, next, fleet.revision));
  const assignment = issueFleetUpdate(fleet, state, runnerId, now);
  assert.ok(assignment);
  const savedPrevious = { release: previous.release, native: previous.native['debian-x86_64']! };
  let original = { generation: assignment.generation - 1, installed: savedPrevious } as
    import('../src/runner/fleet-update.ts').FleetUpdaterState;
  let busy = true;
  let lostReply = true;
  const packageWrites: string[] = [];
  const reports: string[] = [];
  const updater = {
    async activeWrites() { return busy; },
    async retain(pkg: Model['ServerRunnerNativePackage']) { assert.ok(pkg.artifactDigest); },
    async install(pkg: Model['ServerRunnerNativePackage']) { packageWrites.push(pkg.artifactDigest); },
    async healthy(installed: typeof savedPrevious) { return installed.release.version === previous.release.version; },
    async save(nextState: typeof original) { original = structuredClone(nextState); },
    async report(_assignment: typeof assignment, status: string) {
      reports.push(status);
      if (status === 'rolled_back' && lostReply) throw new Error('receipt unavailable');
    },
  };
  assert.equal(await convergeFleetRunner(original, assignment, updater), 'draining');
  assert.deepEqual(packageWrites, []);
  busy = false;
  await assert.rejects(convergeFleetRunner(original, assignment, updater), /receipt unavailable/);
  assert.equal(original.outcome?.status, 'rolled_back');
  assert.deepEqual(packageWrites, [next.release.bundleDigest, previous.release.bundleDigest]);
  lostReply = false;
  assert.equal(await convergeFleetRunner(original, assignment, updater), 'rolled_back');
  assert.equal(original.outcome, undefined);
  assert.deepEqual(original.lastRollback, { assignmentId: assignment.id, attemptedVersion: next.release.version,
    restoredVersion: previous.release.version, reason: 'candidate_health_failed' });
  assert.deepEqual(packageWrites, [next.release.bundleDigest, previous.release.bundleDigest]);
  assert.deepEqual(reports, ['draining', 'draining', 'applying', 'rolled_back', 'rolled_back']);
});

test('a restarted updater finishes the recorded recovery without reinstalling a failed candidate', async () => {
  const { convergeFleetRunner, fleetUpdateToRun } = await import('../src/runner/fleet-update.ts');
  const { fleet, state } = enrolled();
  assert.ok(activateFleetRelease(fleet, next, fleet.revision));
  const assignment = issueFleetUpdate(fleet, state, runnerId, now);
  assert.ok(assignment);
  const installed = { release: previous.release, native: previous.native['debian-x86_64']! };
  let journal: import('../src/runner/fleet-update.ts').FleetUpdaterState = { generation: assignment.generation - 1, installed };
  let actual = installed.native.artifactDigest;
  let interrupt = true;
  const writes: string[] = [];
  const updater = {
    async activeWrites() { return false; },
    async retain() {},
    async install(pkg: Model['ServerRunnerNativePackage']) {
      writes.push(pkg.artifactDigest);
      actual = pkg.artifactDigest;
      if (pkg.artifactDigest === assignment.nativePackage.artifactDigest) throw new Error('package manager exited');
    },
    async healthy(value: typeof installed) { return value.native.artifactDigest === actual; },
    async save(value: typeof journal) {
      if (value.outcome && interrupt) throw new Error('process stopped before saving the result');
      journal = structuredClone(value);
    },
    async report() {},
  };
  await assert.rejects(convergeFleetRunner(journal, assignment, updater), /process stopped/);
  assert.equal(journal.intent?.phase, 'restoring');
  const retained = await fleetUpdateToRun(journal, async () => { throw new Error('issuer is unavailable'); });
  assert.equal(retained?.id, assignment.id);
  interrupt = false;
  assert.equal(await convergeFleetRunner(journal, retained!, updater), 'rolled_back');
  assert.deepEqual(writes, [assignment.nativePackage.artifactDigest, installed.native.artifactDigest]);
  assert.equal(journal.lastRollback?.reason, 'native_install_failed');
});

test('a prepared update still needs issuer approval, while an acknowledged native write recovers offline', async () => {
  const { convergeFleetRunner, fleetUpdateToRun } = await import('../src/runner/fleet-update.ts');
  const { fleet, state } = enrolled();
  assert.ok(activateFleetRelease(fleet, next, fleet.revision));
  const assignment = issueFleetUpdate(fleet, state, runnerId, now);
  assert.ok(assignment);
  const installed = { release: previous.release, native: previous.native['debian-x86_64']! };
  const initial = { generation: 0, installed };
  const unavailable = async () => { throw new Error('issuer unavailable'); };
  await assert.rejects(fleetUpdateToRun({ ...initial, intent: { assignment, previous: installed, phase: 'prepared' } }, unavailable));
  let local: import('../src/runner/fleet-update.ts').FleetUpdaterState = {
    ...initial, intent: { assignment, previous: installed, phase: 'installing' },
  };
  const authorized = await fleetUpdateToRun(local, unavailable);
  assert.equal(authorized, assignment);
  let readback = false;
  await assert.rejects(convergeFleetRunner(local, authorized!, {
    activeWrites: unavailable,
    retain: unavailable,
    healthy: async () => {
      if (!readback) throw new Error('The native package was partially installed');
      return true;
    },
    install: async pkg => { assert.equal(pkg.artifactDigest, assignment.nativePackage.artifactDigest); readback = true; },
    save: async nextState => { local = nextState; },
    report: unavailable,
  }), /issuer unavailable/);
  assert.equal(local.outcome?.status, 'verified');
  assert.equal(local.installed.release.version, next.release.version);
  assert.equal(await fleetUpdateToRun(local, unavailable), assignment);
});

test('the issuer accepts fresh terminal evidence after an acknowledged offline native write', () => {
  const { fleet, state } = enrolled();
  assert.ok(activateFleetRelease(fleet, next, fleet.revision));
  const assignment = issueFleetUpdate(fleet, state, runnerId, now)!;
  const update = { assignmentId: assignment.id, generation: assignment.generation };
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...observation(),
    update: { ...update, sequence: 1, state: 'draining' } }, false, now).status, 200);
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...observation(),
    update: { ...update, sequence: 2, state: 'applying' } }, false, now).status, 200);
  const reconnected = Date.parse(assignment.expiresAt) + 60_000;
  const terminal = { ...update, sequence: 3, state: 'verified' } as const;
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...observation(next, reconnected),
    update: terminal }, false, reconnected).status, 200);
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...observation(next, reconnected + 1000),
    update: terminal }, false, reconnected + 1000).status, 200);
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...observation(next, reconnected + 1000),
    update: { ...update, sequence: 2, state: 'applying' } }, false, reconnected + 1000).status, 412);
});

test('an interrupted applying receipt is retried before any native write', async () => {
  const { convergeFleetRunner } = await import('../src/runner/fleet-update.ts');
  const { fleet, state } = enrolled();
  assert.ok(activateFleetRelease(fleet, next, fleet.revision));
  const assignment = issueFleetUpdate(fleet, state, runnerId, now)!;
  let local: import('../src/runner/fleet-update.ts').FleetUpdaterState = {
    generation: 0, installed: { release: previous.release, native: previous.native['debian-x86_64']! },
  };
  let interrupted = true;
  const events: string[] = [];
  const updater = {
    activeWrites: async () => false,
    retain: async () => {},
    healthy: async () => true,
    install: async () => { events.push('write'); },
    save: async (nextState: typeof local) => { local = structuredClone(nextState); },
    report: async (_assignment: typeof assignment, status: string) => {
      events.push(status);
      if (interrupted && status === 'applying') throw new Error('applying receipt lost');
    },
  };
  await assert.rejects(convergeFleetRunner(local, assignment, updater), /applying receipt lost/);
  assert.equal(local.intent?.phase, 'requesting_apply');
  assert.deepEqual(events, ['draining', 'applying']);
  interrupted = false;
  assert.equal(await convergeFleetRunner(local, assignment, updater), 'verified');
  assert.deepEqual(events, ['draining', 'applying', 'applying', 'write', 'verified']);
});

test('only both linked installations can activate a fleet offer after review', async () => {
  const { loadSpec } = await import('@platfolio/api-contract');
  const { acceptFleetDelegation, projectFleetDelegationOffer, recordFleetDecision, verifyFleetDecision } = await import('../src/fleet/delegation.ts');
  const { runnerDigest, signFleetDelegationDecision } = await import('../src/fleet/server-runner-wire.ts');
  const spec = loadSpec(await readFile(new URL('../../../design/openapi.yaml', import.meta.url), 'utf8'));
  const ownerKeys = generateKeyPairSync('ed25519');
  const consumerKeys = generateKeyPairSync('ed25519');
  const owner = { scope: hub, revision: 'linked-hub', publicKey: runnerRawKey(ownerKeys.publicKey) };
  const consumer = { scope: spoke, revision: 'linked-spoke', publicKey: runnerRawKey(consumerKeys.publicKey) };
  const { fleet } = enrolled();
  const offer = changeFleetDelegation(fleet, hub, { action: 'offer_delegation', expectedRevision: fleet.revision, consumer: spoke });
  assert.ok('body' in offer);
  const claims = { action: 'offer', relay: localhost, fleetId: fleet.id, owner: hub, consumer: spoke, delegationId: offer.body.id,
    delegationRevision: 1, fleetRevision: fleet.revision, planId: 'owner-review', planDigest: digest('4'),
    operationId: 'owner-apply' } satisfies Model['SharedServerFleetDelegationDecisionClaims'];
  const signedOffer = signFleetDelegationDecision(claims, ownerKeys.privateKey);
  const record = verifyFleetDecision(spec, signedOffer, owner, localhost);
  assert.ok(record);
  const journal: import('../src/fleet/delegation.ts').FleetDelegationJournal = {};
  assert.equal(recordFleetDecision(journal, record, owner, consumer).status, 200);
  const pending = Object.values(journal)[0]!;
  assert.equal(acceptFleetDelegation(fleet, pending, owner, consumer).status, 403);
  const acceptable = { ...claims, action: 'accept', delegationRevision: 2, offerDigest: runnerDigest(signedOffer.signedDecision),
    planId: 'consumer-review', planDigest: digest('5'), operationId: 'consumer-apply' } as const;
  const signedAccept = signFleetDelegationDecision(acceptable, consumerKeys.privateKey);
  assert.equal(verifyFleetDecision(spec, signedAccept, owner, localhost), undefined);
  assert.equal(verifyFleetDecision(spec, signedAccept, consumer, 'https://different.example'), undefined);
  const acceptance = verifyFleetDecision(spec, signedAccept, consumer, localhost)!;
  assert.equal(recordFleetDecision(journal, acceptance, owner, { ...consumer, revision: 'new-link' }).status, 412);
  assert.equal(recordFleetDecision(journal, acceptance, owner, consumer).status, 200);
  assert.equal(projectFleetDelegationOffer(pending).delegation.state, 'active');
  assert.equal(acceptFleetDelegation(fleet, pending, owner, consumer).status, 200);
  assert.equal(acceptFleetDelegation(fleet, pending, owner, consumer).status, 200);
  const revoked = verifyFleetDecision(spec, signFleetDelegationDecision({ ...acceptable, action: 'revoke',
    planId: 'owner-revoke', planDigest: digest('6'), operationId: 'owner-revoke-apply' }, ownerKeys.privateKey), owner, localhost)!;
  assert.equal(recordFleetDecision(journal, revoked, owner, consumer).status, 200);
  assert.equal(projectFleetDelegationOffer(pending).delegation.state, 'revoked');
  assert.equal(acceptFleetDelegation(fleet, pending, owner, consumer).status, 403);
});

test('verified fleet updates and rollback keep one placement and release predecessor reservations after readback', () => {
  const { fleet, state } = enrolled();
  const submit = (operationId: string, releaseId: string, planDigest: string, servicePlanDigest: string,
    successor?: Model['SharedServerFleetOfferInput']['successor']) => {
    const review = { policy: 'first_eligible', fabricId: fleet.id, fabricRevision: fleet.revision,
      subject: { kind: 'workspace', name: 'starter-web', packageReleaseId: releaseId },
      integrationDigest: previous.release.bundleDigest, serviceNames: ['web'], resources,
      servicePlanDigest, candidates: [{ runnerId, bindingRevision: 1, state: 'eligible' }],
    } satisfies Model['ServerFabricPlacementPlan'];
    return submitFleetOffer(fleet, hub, { delegationId: fleet.id, operationId, workloadId: 'workspace', planDigest, servicePlanDigest,
      requirements: resources, desiredPin: { kind: 'release', releaseId, digest: servicePlanDigest }, ...(successor ? { successor } : {}) }, review, now);
  };
  const execute = (time: number, servicePlanDigest: string, inFlight?: () => void) => {
    const [offer] = listFleetOffers(fleet, state, runnerId, time);
    assert.ok(offer);
    const claim = claimFleetOffer(fleet, state, runnerId, { bindingRevision: 1, offerId: offer.id, planDigest: offer.planDigest,
      round: offer.round, capacity: observation(previous, time).capacity }, randomUUID(), time);
    assert.ok('body' in claim);
    const { placementId, id } = claim.body;
    assert.equal(observeFleetRunner(fleet, state, runnerId, { ...observation(previous, time),
      deployment: { assignmentId: id, sequence: 1, state: 'started' } }, false, time).status, 200);
    inFlight?.();
    const evidence = { ...observation(previous, time),
      deployment: { assignmentId: id, sequence: 2, state: 'verified', observedDigest: servicePlanDigest } } as const;
    assert.equal(observeFleetRunner(fleet, state, runnerId, evidence, false, time).status, 409);
    assert.equal(observeFleetRunner(fleet, state, runnerId, evidence, true, time).status, 200);
    return placementId;
  };
  assert.equal(submit('first', 'release-one', digest('1'), digest('a')).status, 201);
  const placementId = execute(now, digest('a'));
  const update = { action: 'update', placementId, predecessorPlanDigest: digest('1') } as const;
  assert.equal(submit('update', 'release-two', digest('2'), digest('b'), update).status, 201);
  assert.equal(execute(now + 1000, digest('b'), () => assert.equal(fleet.placements.first!.released, undefined)), placementId);
  assert.equal(fleet.placements.first!.released, true);
  assert.equal(submit('first', 'release-one', digest('1'), digest('a')).status, 200);
  assert.equal(readFleetWorkload(fleet, hub, 'workspace', now + 1000)?.operationId, 'update');
  const rollback = { action: 'rollback', placementId, predecessorPlanDigest: digest('2') } as const;
  assert.equal(submit('never-verified', 'other', digest('5'), digest('a'), rollback).status, 422);
  assert.equal(submit('rollback', 'release-one', digest('3'), digest('a'), rollback).status, 201);
  assert.equal(execute(now + 2000, digest('a')), placementId);
  assert.equal(fleet.placements.update!.released, true);
  assert.equal(readFleetWorkload(fleet, hub, 'workspace', now + 2000)?.placement.state, 'verified');
});

test('a removal stays on the verified predecessor runner and releases its reservation only after absence evidence', () => {
  const { fleet, state } = enrolled();
  const invitation = changeFleetDelegation(fleet, hub, { action: 'offer_delegation', consumer: spoke, expectedRevision: fleet.revision });
  assert.ok('body' in invitation);
  const delegationId = invitation.body.id;
  assert.equal(changeFleetDelegation(fleet, spoke, { action: 'accept_delegation', expectedRevision: fleet.revision,
    delegationId }).status, 200);
  const recipe: Model['SharedServerFleetAppRecipe'] = { kind: 'app_environment', appId: 'starter-app', scope: spoke,
    environment: 'staging', releaseId: 'reviewed-release', inputs: [], services: [
      { name: 'web', image: 'ghcr.io/platfolio-fixtures/starter-web@' + digest('1'), cpuMillis: 6000, memoryBytes: 16000,
        volumes: [], environment: {}, privatePort: 8080, healthPath: '/healthz' },
    ] };
  const servicePlanDigest = runnerDocumentDigest(recipe);
  const selection = { fabricId: fleet.id, fabricRevision: fleet.revision, resources, policy: 'first_eligible',
    subject: { kind: 'app_environment', appId: recipe.appId, environment: recipe.environment, releaseId: recipe.releaseId },
    integrationDigest: previous.release.bundleDigest, servicePlanDigest, serviceNames: ['web'],
    candidates: [{ runnerId, bindingRevision: 1, state: 'eligible' }] } satisfies Model['ServerFabricPlacementPlan'];
  const offer = { workloadId: 'starter-web', delegationId, operationId: 'deploy-app', requirements: resources,
    planDigest: digest('f'), desiredPin: { kind: 'release', releaseId: recipe.releaseId, digest: digest('1') },
    servicePlanDigest } satisfies Model['SharedServerFleetOfferInput'];
  const report = observation(previous, now);
  const claim = () => {
    const [available] = listFleetOffers(fleet, state, runnerId, now);
    assert.ok(available);
    const result = claimFleetOffer(fleet, state, runnerId, { offerId: available.id, planDigest: available.planDigest,
      round: available.round, bindingRevision: 1, capacity: report.capacity }, randomUUID(), now);
    assert.ok('body' in result);
    return result.body;
  };
  const event = (assignmentId: string, sequence: number, stage: 'started' | 'verified', verified: boolean) =>
    observeFleetRunner(fleet, state, runnerId, { ...report, deployment: { assignmentId, sequence, state: stage,
      ...(stage === 'verified' ? { observedDigest: servicePlanDigest } : {}) } }, verified, now);
  assert.equal(submitFleetOffer(fleet, spoke, offer, selection, now, { recipe,
    plan: { rel: 'execution-recipe', href: localhost }, scopedInputRefs: [] }).status, 201);
  const applied = claim();
  assert.equal(event(applied.id, 1, 'started', false).status, 200);
  assert.equal(event(applied.id, 2, 'verified', true).status, 200);
  const removal = { ...offer, operationId: 'remove-app', planDigest: digest('d'),
    successor: { action: 'remove', placementId: applied.placementId, predecessorPlanDigest: offer.planDigest } } as const;
  assert.equal(submitFleetOffer(fleet, spoke, removal, selection, now).status, 412);
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...report, appRemoval: true }, false, now).status, 200);
  assert.equal(submitFleetOffer(fleet, spoke, { ...removal, desiredPin: { ...offer.desiredPin, digest: digest('4') } }, selection, now).status, 412);
  assert.equal(submitFleetOffer(fleet, spoke, removal, selection, now).status, 201);
  assert.equal(submitFleetOffer(fleet, spoke, removal, selection, now).status, 200);
  const removing = claim();
  assert.equal(removing.placementId, applied.placementId);
  assert.equal(removing.removePredecessor, offer.operationId);
  assert.equal(event(removing.id, 1, 'started', false).status, 200);
  assert.equal(readFleetWorkload(fleet, spoke, 'starter-web', now, state)?.inputLease, undefined);
  assert.equal(event(removing.id, 2, 'verified', false).status, 409);
  assert.equal(fleet.placements[offer.operationId]?.released, undefined);
  assert.equal(event(removing.id, 2, 'verified', true).status, 200);
  assert.equal(event(removing.id, 2, 'verified', true).status, 200);
  assert.equal(fleet.placements[offer.operationId]?.released, true);
  assert.equal(fleet.placements[removal.operationId]?.released, true);
  const removed = readFleetWorkload(fleet, spoke, 'starter-web', now, state);
  assert.equal(removed?.removed, true);
  assert.deepEqual(removed?.routes, []);
  assert.deepEqual(listFleetOffers(fleet, state, runnerId, now), []);
});

test('the fleet attests only the current approved host address and withdraws revoked peer trust', async t => {
  const { fleetPeerName, fleetPeerPort } = await import('../src/fleet/fleet-peer-trust.ts');
  const { fleet, state } = enrolled();
  const fixture = await mkdtemp(join(tmpdir(), 'platfolio-fleet-peer-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const certificateFile = join(fixture, 'certificate.pem');
  const serverName = fleetPeerName(runnerId);
  execFileSync('/usr/bin/openssl', ['req', '-new', '-newkey', 'ed25519', '-nodes', '-x509', '-days', '1', '-subj', '/CN=' + serverName,
    '-addext', 'subjectAltName=DNS:' + serverName, '-addext', 'basicConstraints=critical,CA:FALSE',
    '-addext', 'extendedKeyUsage=serverAuth,clientAuth', '-keyout', join(fixture, 'key.pem'), '-out', certificateFile], { stdio: 'ignore' });
  const leaf = new X509Certificate(await readFile(certificateFile));
  const instant = Date.now();
  const report = observation(previous, instant);
  const peer = { runnerId, bindingRevision: 1, endpoint: 'https://10.0.0.10:' + fleetPeerPort, serverName,
    certificate: leaf.raw.toString('base64') };
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...report, peer: { ...peer, endpoint: 'https://10.0.0.11:' + fleetPeerPort } },
    false, instant).status, 422);
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...report, peer }, false, instant).status, 200);
  state.sharedFleet = fleet;
  const dns = { mode: 'dns_01', connectionId: 'dns', connectionRevision: 1, dnsReleaseId: 'dns-release',
    bundleDigest: digest('4'), zoneId: 'zone', zoneName: 'example.test' } as const;
  state.tls = { scope: hub, revision: 1, defaultPreference: dns, dnsChoices: [] };
  const input = { action: 'configure_ingress', expectedRevision: fleet.revision,
    workspaceIngress: { workspaceDomain: 'fleet.example.test' } } as const;
  const reviewId = randomUUID();
  assert.ok(reviewFleetChange(fleet, hub, reviewId, input, state, instant)?.blockers.length);
  const installed = fleet.rollouts[fleet.desiredRolloutId!]!.desired;
  installed.workspaceFeatures = ['shared_workspace_ingress', 'attested_workspace_manifest'];
  const ingressReview = reviewFleetChange(fleet, hub, reviewId, input, state, instant)!;
  assert.deepEqual(ingressReview.workspaceIngress?.dnsRecord, { name: '*.fleet.example.test', type: 'A', value: '10.0.0.10' });
  const { privateKey } = generateKeyPairSync('ed25519');
  assert.equal(applyFleetReview(state, spoke, ingressReview, privateKey, instant).status, 412);
  assert.equal(applyFleetReview(state, hub, ingressReview, privateKey, instant).status, 200);
  assert.equal(projectWorkspaceIngress(fleet, state, instant, true)?.state, 'pending_dns');
  assert.equal(projectWorkspaceIngress(fleet, state, instant, false)?.dnsRecord, undefined);
  const approved = currentIngressBinding(state, runnerId)!;
  const observed = { revision: approved.revision, dns: 'verified', https: 'pending' } as const;
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...report, peer,
    proxy: { ...report.proxy, workspaceIngress: observed } }, false, instant).status, 200);
  assert.equal(projectWorkspaceIngress(fleet, state, instant, true)?.state, 'pending_tls');
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...report, peer,
    proxy: { ...report.proxy, workspaceIngress: { ...observed, https: 'verified' } } }, false, instant).status, 200);
  assert.equal(projectWorkspaceIngress(fleet, state, instant, true)?.state, 'ready');
  assert.equal(state.rollouts[reviewId]?.state, 'succeeded');
  const originalProfile = approved.profile.installProfileDigest;
  assert.equal(workspaceIngressProfile(state, runnerId, privateKey, instant)?.installProfileDigest, originalProfile);
  assert.notEqual(workspaceIngressProfile(state, runnerId, privateKey, instant + 88 * 86_400_000)?.installProfileDigest, originalProfile);
  assert.equal(currentIngressBinding(state, runnerId, originalProfile), undefined);
  const allowed = changeFleetDelegation(fleet, hub, { action: 'offer_delegation', consumer: spoke, expectedRevision: fleet.revision });
  assert.ok('body' in allowed);
  assert.equal(changeFleetDelegation(fleet, spoke, { action: 'accept_delegation', expectedRevision: fleet.revision,
    delegationId: allowed.body.id }).status, 200);
  const recipe: Model['SharedServerFleetAppRecipe'] = { kind: 'app_environment', appId: randomUUID(), scope: spoke, environment: 'staging',
    releaseId: 'reviewed-release', services: [{ name: 'web', image: 'ghcr.io/platfolio-fixtures/starter-web@' + digest('1'),
      cpuMillis: 6000, memoryBytes: 16000, volumes: [], environment: {}, privatePort: 8080, healthPath: '/healthz' }], inputs: [] };
  const servicePlanDigest = runnerDocumentDigest(recipe);
  const review: Model['ServerFabricPlacementPlan'] = { fabricId: fleet.id, fabricRevision: fleet.revision, resources,
    subject: { kind: 'app_environment', appId: recipe.appId, environment: recipe.environment, releaseId: recipe.releaseId },
    policy: 'first_eligible', servicePlanDigest, integrationDigest: previous.release.bundleDigest, serviceNames: ['web'],
    candidates: [{ runnerId, bindingRevision: 1, state: 'eligible' }] };
  const submission = submitFleetOffer(fleet, spoke, { workloadId: 'starter-web', delegationId: allowed.body.id, operationId: 'app-placement',
    desiredPin: { kind: 'source', digest: digest('1'), sourceCommit: 'a'.repeat(40), composeDigest: digest('1') }, requirements: resources,
    planDigest: digest('f'), servicePlanDigest }, review, instant, { recipe, plan: { rel: 'execution-recipe', href: localhost }, scopedInputRefs: [] });
  assert.equal(submission.status, 201);
  const [offer] = listFleetOffers(fleet, state, runnerId, instant);
  assert.ok(offer);
  const claim = claimFleetOffer(fleet, state, runnerId, { offerId: offer.id, round: offer.round, planDigest: offer.planDigest, bindingRevision: 1,
    capacity: report.capacity }, 'peer-app-claim', instant);
  assert.ok('body' in claim);
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...report,
    deployment: { assignmentId: claim.body.id, sequence: 1, state: 'started' } }, false, instant).status, 200);
  const other = randomUUID();
  state.runners[other] = structuredClone(state.runners[runnerId]!);
  state.runners[other]!.receipt.runnerId = other;
  assert.deepEqual(fleetPeerConfiguration(fleet, state, other, instant)?.entries, []);
  assert.equal(observeFleetRunner(fleet, state, runnerId, { ...report,
    deployment: { assignmentId: claim.body.id, sequence: 2, state: 'verified', observedDigest: servicePlanDigest } }, true, instant).status, 200);
  const routes = fleetPeerConfiguration(fleet, state, runnerId, instant);
  assert.deepEqual(routes?.approvedPeers, [peer]);
  assert.deepEqual(routes?.entries, []);
  const remote = fleetPeerConfiguration(fleet, state, other, instant);
  assert.deepEqual(remote?.entries.map(({ host, backend, placementId }) => ({ host, backend, placementId })), [{
    host: fleetAppHostname(spoke, recipe.appId, 'staging', state.runners[runnerId]!.target.workspaceDomain),
    backend: peer.endpoint, placementId: claim.body.placementId,
  }]);
  const receipt = state.runners[runnerId]!.receipt;
  receipt.state = 'checking';
  assert.deepEqual(fleetPeerConfiguration(fleet, state, other, instant), remote);

  const replacedBinding = structuredClone(state);
  replacedBinding.runners[runnerId]!.receipt.bindingRevision = 2;
  assert.deepEqual(fleetPeerConfiguration(structuredClone(fleet), replacedBinding, other, instant)?.entries, []);

  const releasedFleet = structuredClone(fleet);
  releasedFleet.placements['app-placement']!.released = true;
  assert.deepEqual(fleetPeerConfiguration(releasedFleet, state, other, instant)?.entries, []);

  receipt.state = 'revoked';
  assert.equal(fleetPeerConfiguration(fleet, state, runnerId, instant), undefined);
  const nextRoutes = fleetPeerConfiguration(fleet, state, other, instant);
  assert.equal(nextRoutes?.revision, (routes?.revision ?? 0) + 1);
  assert.deepEqual(nextRoutes?.approvedPeers, []);
  assert.deepEqual(nextRoutes?.entries, []);
});
