import { recordLocalRunnerObservation } from './diagnostics.ts';
import { certificateRenewalAgent } from '../fleet/certificate-renewals.ts';
import type { FleetUpdaterState } from './fleet-update.ts';
import { createPrivateKey, generateKeyPairSync, randomUUID, sign, X509Certificate } from 'node:crypto';
import { constants } from 'node:fs';
import { lchown, mkdir, open, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { connect } from 'node:tls';
import { networkInterfaces } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { validateAgainst, validateResponse, type SpecDocument } from '@platfolio/api-contract';
import {
  runnerDigest, runnerDocumentDigest, runnerFingerprint, runnerRawKey, verifyFabricAssignment, verifyRunnerInstallProfile, writeInstallationRunnerProof,
  type RunnerSchemas as Model,
} from '../fleet/server-runner-wire.ts';
import { atomicFile, jsonFile, loadManagedEngineConfiguration, paths, secureDirectory, serverConfig, type ManagedEngineConfig } from './config.ts';
import { docker, execute, hostSnapshot } from './preflight.ts';
import { nvidiaRunnerGpus, runnerCapacity } from './capacity.ts';
import { serverProxyImage } from './compose-proxy.ts';
import { runnerVersion } from './preflight.ts';
import { openIngress } from './ingress.ts';
import { ingressInterface } from './ingress-network.ts';
import { engineRequest, fleetRunnerHttp, runnerHttp } from './http.ts';
import { activateRunnerCertificate, prepareRunnerCertificate, retainedRunnerCertificate, type CertificateMaterial } from './managed-certificates.ts';

const directory = '/var/lib/platfolio-server-runner';
const managedPaths = {
  setup: join(directory, 'managed-setup.json'),
  intent: join(directory, 'managed-intent.json'),
  receipt: join(directory, 'managed-receipt.json'),
  preflight: '/run/platfolio-server-fabric/preflight.json',
};
export type ManagedSetup = { issuerKey: string; profile: Model['ServerRunnerInstallProfile']; credential?: string; publisherKey?: string; ownerEmail?: string };
type Setup = ManagedSetup;
type Receipt = Model['ServerRunnerProfileReceipt'];
type Settings = Model['ServerRunnerInstallProfilePayload'];
type EnrollmentIntent = { privateKey: string; request?: { challengeId: string; signature: string; requestKey: string } };

export function configuredProfile(spec: SpecDocument, envelope: Setup): Settings {
  if (!envelope || !/^[A-Za-z0-9_-]{43}$/.test(envelope.issuerKey) || envelope.credential !== undefined && !/^[A-Za-z0-9_-]{43}$/.test(envelope.credential) ||
      !validateAgainst(spec, { $ref: '#/components/schemas/ServerRunnerInstallProfile' }, envelope.profile).ok) {
    throw new Error('Invalid configured Server runner installer');
  }
  const payload = verifyRunnerInstallProfile(envelope.profile, envelope.issuerKey);
  if (!validateAgainst(spec, { $ref: '#/components/schemas/ServerRunnerInstallProfilePayload' }, payload).ok) {
    throw new Error('Invalid signed Server runner profile');
  }
  return payload as Settings;
}

export async function readOptional<T>(file: string): Promise<T | undefined> {
  try { return JSON.parse(await readFile(file, 'utf8')) as T; }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
}

async function verifyHost(target: Settings['target']) {
  const observed = await hostSnapshot({ domain: target.workspaceDomain });
  const hostname = observed.hostname.toLowerCase();
  if (hostname !== target.hostname.toLowerCase() && hostname !== target.hostname.split('.')[0]!.toLowerCase() ||
      observed.distribution + '-' + observed.architecture !== target.package.platform ||
      !Object.values(networkInterfaces()).flatMap(entries => entries ?? []).some(address => !address.internal && address.address === target.privateAddress)) {
    throw new Error('Use the configured installer on its reviewed destination host');
  }
  return { ...observed, hostname: target.hostname };
}

export async function installManagedRunner(contract: SpecDocument) {
  if (process.getuid?.() !== 0) throw new Error('Run the configured installer with sudo');
  let body = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    body += chunk;
    if (body.length > 100_000) throw new Error('Invalid configured Server runner installer');
  }
  const envelope = JSON.parse(body) as Setup;
  const reviewed = configuredProfile(contract, envelope);
  if (await stat(paths.configuration).then(() => true, () => false)) {
    throw new Error('Use a reviewed migration for the existing Server runner configuration');
  }
  const existing = await readOptional<Setup>(managedPaths.setup);
  if (existing?.profile.installProfileDigest === envelope.profile.installProfileDigest && await readOptional<Receipt>(managedPaths.receipt)) {
    console.log('This runner is already registered. Review it in Server runners.');
    return;
  }
  if (existing && await readOptional<Receipt>(managedPaths.receipt)) {
    throw new Error('Use a reviewed runner change for the existing registration');
  }
  if (Date.parse(reviewed.expiresAt) <= Date.now() || reviewed.action !== 'enroll' || !envelope.credential) {
    throw new Error('Use a current configured enrollment download');
  }
  await activateManagedRunner(envelope, reviewed);
  console.log('Started Server runner enrollment. Review its fingerprint in Server runners.');
}

export async function activateManagedRunner(envelope: Setup, reviewed: Settings, approved?: { privateKey: string; receipt: Receipt }) {
  await verifyHost(reviewed.target);
  const owner = await stat(directory);
  const { tls } = reviewed.target;
  const shared = reviewed.target.fabricId.startsWith('fleet-');
  if (reviewed.target.scope.installationRole === 'hub' || shared) {
    const config = await loadManagedEngineConfiguration().catch(error => {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    });
    if (config && config.installProfileDigest !== envelope.profile.installProfileDigest) throw new Error('Use the original configured download to resume this installation');
    const settings = serverConfig.parse({ hub: reviewed.target.issuer, api: reviewed.target.api, teamId: reviewed.target.scope.teamId,
      jobKey: envelope.issuerKey, releaseKey: envelope.publisherKey, ownerEmail: envelope.ownerEmail,
      domain: reviewed.target.workspaceDomain, listenAddress: reviewed.target.privateAddress,
      certificate: join(directory, 'listener-certificate.pem'), certificateKey: join(directory, 'listener-key.pem') });
    if ('ed25519-' + runnerFingerprint(settings.releaseKey).slice('SHA256:'.length) !== reviewed.target.package.publisherKeyId) {
      throw new Error('Installer publisher does not match the reviewed Server release');
    }
    const privateKey = approved?.privateKey ?? config?.privateKey ?? generateKeyPairSync('ed25519').privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64url');
    await jsonFile(paths.managedEngine, { settings, privateKey, installationId: reviewed.target.scope.installationId,
      targetId: reviewed.target.targetId, ...(shared && approved?.receipt.bindingRevision ? { fleetId: reviewed.target.fabricId, scopeRole: reviewed.target.scope.installationRole,
        native: reviewed.target.package, bindingRevision: approved.receipt.bindingRevision, runnerId: approved.receipt.runnerId } : {}),
      installProfileDigest: envelope.profile.installProfileDigest } satisfies ManagedEngineConfig);
    if (!approved) {
      await jsonFile(managedPaths.intent, { privateKey });
      await lchown(managedPaths.intent, owner.uid, owner.gid);
    }
  }
  if (tls.mode === 'existing_certificate') {
    const stage = '/etc/platfolio-server-runner/provided-tls';
    await mkdir(stage, { recursive: true, mode: 0o700 });
    const stagedFiles = await stat(stage);
    if (!stagedFiles.isDirectory() || stagedFiles.uid !== 0 || (stagedFiles.mode & 0o022)) {
      throw new Error('Use a root-owned folder for provided certificate files');
    }
    for (const name of [tls.certificateSlot, tls.keySlot]) {
      const input = await open(join('/etc/platfolio-server-runner/tls', name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const status = await input.stat();
        if (!status.isFile() || status.uid !== 0 || status.size > 1048576 || status.mode & 0o022) {
          throw new Error('Use root-owned files for the reviewed certificate slots');
        }
        const file = join(stage, name);
        await atomicFile(file, await input.readFile(), 0o640);
        await lchown(file, 0, owner.gid);
      } finally { await input.close(); }
    }
    await execute('/usr/bin/chgrp', ['platfolio-runner', stage]);
    await execute('/usr/bin/chmod', ['0750', stage]);
  }
  if (approved) {
    await jsonFile(managedPaths.intent, { privateKey: approved.privateKey });
    await lchown(managedPaths.intent, owner.uid, owner.gid);
    await jsonFile(managedPaths.receipt, approved.receipt);
    await lchown(managedPaths.receipt, owner.uid, owner.gid);
  }
  await atomicFile(managedPaths.setup, JSON.stringify(envelope));
  await lchown(managedPaths.setup, owner.uid, owner.gid);
  await execute('/usr/bin/systemctl', ['enable', '--now', 'platfolio-server-fabric-preflight.timer', 'platfolio-server-runner-enrollment.service',
    ...(reviewed.target.scope.installationRole === 'hub' || shared ? ['platfolio-server-engine.service'] : []),
    ...(shared ? ['platfolio-server-updater.timer'] : [])], { timeout: 30_000 });
}

export class ServerRunnerHttpError extends Error {
  readonly status: number;
  constructor(status: number) {
    super('Server runner request failed (' + status + ')');
    this.status = status;
  }
}
type RequestOptions = { credential?: string; body?: object; key?: string };
export function managedHttp(target: Pick<Settings['target'], 'api'>, contract: SpecDocument) {
  return async (name: string, request: RequestOptions, identity?: { receipt: Receipt; key: ReturnType<typeof createPrivateKey> }) => {
    const api = contract.paths as Record<string, Record<string, { operationId?: string }>>;
    const path = Object.entries(api).find(([, operations]) => Object.values(operations).some(operation => operation.operationId === name));
    if (!path) throw new Error('Unknown Server runner operation');
    const method = Object.keys(path[1]).find(key => path[1][key]?.operationId === name)?.toUpperCase() as 'GET' | 'POST';
    const root = String((contract.servers as Array<{ url: string }>)[0]?.url ?? '/api/v2');
    if (!root.startsWith('/')) throw new Error('Invalid Server runner API path');
    const url = new URL(root.replace(/\/$/, '') + path[0].replace('{runnerId}', identity?.receipt.runnerId ?? ''), target.api);
    const raw = request.body ? JSON.stringify(request.body) : '';
    const token = identity ? writeInstallationRunnerProof({ method, path: url.pathname, body: raw,
      ...(request.key ? { requestKey: request.key } : {}) }, identity.receipt, target.api, identity.key) : request.credential;
    const response = await fetch(url, { method, redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: { authorization: 'Bearer ' + token, 'user-agent': certificateRenewalAgent, ...(raw ? { 'content-type': 'application/json' } : {}),
        ...(request.key ? { 'idempotency-key': request.key } : {}) }, ...(raw ? { body: raw } : {}) });
    if (!response.ok) throw new ServerRunnerHttpError(response.status);
    const value: unknown = await response.json();
    if (!validateResponse(contract, name, response.status, value).ok) throw new Error('Invalid Server runner reply');
    return value;
  };
}

function workspaceDispatch(contract: SpecDocument, target: Settings['target'], issuerKey: string, privateKey: string) {
  const http = managedHttp(target, contract);
  let pending: { key: string; signed: string; expiresAt: number; kind: Model['ServerFabricPlacementSubject']['kind'] } | undefined;
  return async (identity: { receipt: Receipt; key: ReturnType<typeof createPrivateKey> }, capacity: Model['ServerRunnerObservedCapacity'],
    observation?: Model['SharedServerFleetObservation']) => {
    if (!identity.receipt.bindingRevision) return;
    if (pending && pending.expiresAt <= Date.now()) pending = undefined;
    if (!pending) {
      const fleet = target.fabricId.startsWith('fleet-') ? fleetRunnerHttp(target.api, contract, { fleetId: target.fabricId,
        runnerId: identity.receipt.runnerId, bindingRevision: identity.receipt.bindingRevision }, identity.key) : undefined;
      const offers = fleet ? (await fleet('getSharedServerFleetRunnerWork', 'work') as Model['SharedServerFleetRunnerWork']).offers :
        (await http('listServerFabricPlacementOffers', {}, identity) as Model['ServerFabricOfferPage']).items;
      const offer = offers.find(item => item.mode === 'reconcile') ?? offers.find(({ resources }) =>
        resources.cpuMillis <= capacity.cpuCores * 1000 - capacity.cpuUsedMillis &&
        resources.memoryBytes <= capacity.memoryBytes - capacity.memoryUsedBytes && resources.storageBytes <= capacity.availableStorageBytes);
      if (offer) {
        const claim = { offerId: offer.id, round: offer.round, planDigest: offer.planDigest,
          bindingRevision: identity.receipt.bindingRevision, capacity };
        const requestKey = randomUUID();
        const lease = (fleet ? await fleet('claimSharedServerFleetWork', 'claims', claim, requestKey)
          : await http('claimServerFabricPlacement', { key: requestKey, body: claim }, identity)) as Model['ServerFabricPlacementLease'];
        const value = verifyFabricAssignment(lease.signedAssignment, issuerKey);
        if (!validateAgainst(contract, { $ref: '#/components/schemas/ServerFabricAssignment' }, value).ok) throw new Error('Invalid Server placement assignment');
        const assignment = value as Model['ServerFabricAssignment'];
        if (assignment.runnerId !== identity.receipt.runnerId || assignment.bindingRevision !== identity.receipt.bindingRevision ||
            assignment.subject.kind === 'workspace' && runnerDocumentDigest(assignment.scope) !== runnerDocumentDigest(identity.receipt.scope) ||
            assignment.subject.kind === 'app_environment' && !fleet || assignment.offerId !== offer.id ||
            assignment.round !== offer.round || assignment.planDigest !== offer.planDigest || Date.parse(assignment.expiresAt) <= Date.now()) {
          throw new Error('Server placement assignment does not match this runner');
        }
        pending = { key: assignment.id, signed: lease.signedAssignment, expiresAt: Date.parse(assignment.expiresAt), kind: assignment.subject.kind };
      }
    }
    if (pending?.kind === 'app_environment') {
      if (observation) {
        await engineRequest('/fleet-app', JSON.stringify({ signedAssignment: pending.signed, observation }));
        pending = undefined;
      }
      return;
    }
    if (target.scope.installationRole !== 'hub') return;
    const jobs = runnerHttp(target.api, contract, { privateKey, receipt: identity.receipt });
    const job = await jobs<Model['ServerRunnerClaim']>('claimServerRunnerJob', 'claims', 'POST', { requestKey: pending?.key ?? randomUUID() });
    if (job) {
      await engineRequest('/job', JSON.stringify({ ...(pending ? { assignment: pending.signed } : {}), job: job.signedJob }));
      pending = undefined;
    }
  };
}

export async function runManagedRunner(contract: SpecDocument) {
  const managed = await readOptional<Setup>(managedPaths.setup);
  if (!managed) throw new Error('Install this runner with a configured download');
  const review = configuredProfile(contract, managed);
  const { target } = review;
  const keyIntent = await readOptional<EnrollmentIntent>(managedPaths.intent);
  const privateKey = keyIntent?.privateKey ??
    generateKeyPairSync('ed25519').privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64url');
  const key = createPrivateKey({ key: Buffer.from(privateKey, 'base64url'), format: 'der', type: 'pkcs8' });
  if (!keyIntent) await jsonFile(managedPaths.intent, { privateKey });
  const http = managedHttp(target, contract);
  let receipt = await readOptional<Receipt>(managedPaths.receipt);
  if (!receipt) {
    if (Date.parse(review.expiresAt) <= Date.now() || !managed.credential) throw new Error('Use a fresh configured installer to enroll this runner');
    let enrollment = keyIntent?.request;
    if (!enrollment) {
      const input = { installProfileDigest: managed.profile.installProfileDigest, privateAddress: target.privateAddress,
        signingPublicKey: runnerRawKey(key), host: await verifyHost(target) };
      const challenge = await http('challengeServerRunnerProfileEnrollment', { credential: managed.credential, body: input }) as Model['ServerRunnerProfileChallenge'];
      const bytes = Buffer.from(challenge.signingBytes, 'base64url');
      const transcript = JSON.parse(bytes.toString('utf8')) as unknown[];
      if (transcript[0] !== 'platfolio-server-profile-enrollment-v1' || transcript[1] !== target.api ||
          runnerDocumentDigest(transcript[2]) !== runnerDocumentDigest(target.scope) || transcript[3] !== target.targetId ||
          transcript[4] !== input.installProfileDigest || transcript[5] !== review.rolloutRevision || transcript[6] !== challenge.id ||
          transcript[7] !== challenge.expiresAt || Date.parse(challenge.expiresAt) <= Date.now() ||
          transcript[9] !== runnerDocumentDigest(input)) throw new Error('Invalid managed Server runner enrollment proof');
      enrollment = { challengeId: challenge.id, signature: sign(null, bytes, key).toString('base64url'), requestKey: randomUUID() };
      await jsonFile(managedPaths.intent, { privateKey, request: enrollment });
    }
    const { requestKey, ...proof } = enrollment;
    const result = await http('registerServerRunnerProfile', { credential: managed.credential, key: requestKey, body: proof }) as Receipt;
    if (runnerDocumentDigest(result.scope) !== runnerDocumentDigest(target.scope) || result.targetId !== target.targetId ||
        result.installProfileDigest !== managed.profile.installProfileDigest || result.fingerprint !== runnerFingerprint(runnerRawKey(key))) {
      throw new Error('The Server runner receipt did not match its configuration');
    }
    await jsonFile(managedPaths.receipt, result);
    await jsonFile(managedPaths.intent, { privateKey });
    await jsonFile(managedPaths.setup, { issuerKey: managed.issuerKey, profile: managed.profile });
    receipt = result;
    console.log('Submitted Server runner registration ' + result.fingerprint);
  }
  const capacity = runnerCapacity('/var/lib', nvidiaRunnerGpus);
  const offerCapacity = runnerCapacity('/var/lib', nvidiaRunnerGpus);
  const dispatch = workspaceDispatch(contract, target, managed.issuerKey, privateKey);
  let listener: Awaited<ReturnType<typeof openIngress>> | undefined;
  let active: X509Certificate | undefined;
  let activeMaterial: CertificateMaterial | undefined;
  let nextRenewal = 0;
  let renewalBlocked = false;
  let nextWorkspaceCertificate = 0;
  let attemptedRenewal: string | undefined;
  let lastHeartbeat: Model['ServerRunnerProfileHeartbeat'] | undefined;
  let renewalResult: Model['ServerRunnerCertificateRenewalResult'] | undefined;
  const managedHub = target.scope.installationRole === 'hub';
  const shared = target.fabricId.startsWith('fleet-');
  let destinations: Record<string, number> = Object.create(null);
  let ready: Receipt | undefined;
  let fleetObservation: Model['SharedServerFleetObservation'] | undefined;
  let polling = false;
  let engineSeenAt = 0;
  const workTimer = managedHub || shared ? setInterval(async () => {
    if (polling) return;
    polling = true;
    try {
      const ports = JSON.parse(await engineRequest('/destinations')) as Record<string, number>;
      engineSeenAt = Date.now();
      destinations = Object.assign(Object.create(null), ports);
      if (ready && (managedHub || fleetObservation) && (await engineRequest('/active').catch(() => '{"busy":false}')).trim() === '{"busy":false}') {
        const observed = await offerCapacity();
        if (observed) await dispatch({ receipt: ready, key }, observed, fleetObservation);
      }
    } catch { /* The next poll retries discovery; the issuer owns each reservation and lease. */ }
    finally { polling = false; }
  }, 3500) : undefined;
  while (true) {
    try {
      const current = await http('getServerRunnerProfileBinding', {}, { receipt, key }) as Receipt;
      if (current.state === 'revoked' || current.state === 'rejected') {
        clearInterval(workTimer);
        listener?.close();
        return;
      }
      if (current.bindingRevision && ['ready', 'checking'].includes(current.state)) {
        const identity = { receipt: current, key };
        const bindingRevision = current.bindingRevision;
        const fleet = shared ? fleetRunnerHttp(target.api, contract, { fleetId: target.fabricId, runnerId: current.runnerId,
          bindingRevision }, key) : undefined;
        let appRemoval = false;
        if (fleet) {
          // Read routing changes through the approved binding during TLS checks.
          // Readiness still controls workload dispatch and fleet observations.
          const work = await fleet('getSharedServerFleetRunnerWork', 'work', undefined, undefined, undefined, headers => {
            appRemoval = headers.get('Platfolio-Fleet-App-Removal') === 'supported';
          }).catch(() => undefined) as
            Model['SharedServerFleetRunnerWork'] | undefined;
          if (work?.signedRouteConfiguration) await engineRequest('/routes', work.signedRouteConfiguration).catch(() => undefined);
          if (!active) {
            const retained = await retainedRunnerCertificate(directory, target.workspaceDomain).catch(() => undefined);
            if (retained && await servesCertificate(target, retained.leaf)) {
              active = retained.leaf;
              activeMaterial = retained.material;
            }
          }
        }
        if (shared && current.pendingChangeProfile && Date.now() >= nextWorkspaceCertificate) {
          nextWorkspaceCertificate = Date.now() + 120_000;
          await updateWorkspaceCertificate(contract, current.pendingChangeProfile, managed.issuerKey, current, target, key)
            .catch(() => undefined);
        }
        const assignment = target.scope.installationRole === 'spoke' && target.tls.mode === 'dns_01' &&
          current.certificateRenewalAssignment?.bindingRevision === bindingRevision && Date.parse(current.certificateRenewalAssignment.expiresAt) > Date.now()
          ? current.certificateRenewalAssignment : undefined;
        const manual = assignment && assignment.assignmentId !== attemptedRenewal ? assignment : undefined;
        if (manual || Date.now() >= nextRenewal) {
          if (manual) {
            attemptedRenewal = manual.assignmentId;
            if (lastHeartbeat?.bindingRevision === bindingRevision && Date.now() - Date.parse(lastHeartbeat.tls.checkedAt) < 60_000) {
              await http('recordServerRunnerProfileHeartbeat', { key: randomUUID(), body: { ...lastHeartbeat,
                certificateRenewalResult: { assignmentId: manual.assignmentId, state: 'renewing' } } }, identity).catch(() => undefined);
            }
          }
          try {
            const candidate = await prepareRunnerCertificate(target, directory, command =>
              http('applyServerRunnerDnsChallenge', { key: manual ? 'certificate-renewal:' + manual.assignmentId + ':' + randomUUID() : randomUUID(),
                body: { ...command, bindingRevision, installProfileDigest: current.installProfileDigest } }, identity) as
                Promise<Model['ServerRunnerDnsChallengeReceipt']>, Date.now(), manual?.priorCertificateDigest);
            const fingerprint = new X509Certificate(candidate.certificate).fingerprint256;
            if ((!shared && !listener) || active?.fingerprint256 !== fingerprint) {
              const changed = await activateRunnerCertificate(directory, candidate, async leaf => {
                const staged = await stageCertificate(candidate, target);
                if (shared) await engineRequest('/proxy', '{}');
                else if (listener) await listener.reload(staged);
                else listener = await openIngress(staged, () => destinations);
                if (await servesCertificate(target, leaf)) return true;
                if (activeMaterial) {
                  const previous = await stageCertificate(activeMaterial, target);
                  if (shared) await engineRequest('/proxy', '{}');
                  else await listener?.reload(previous);
                } else if (listener) { listener.close(); listener = undefined; }
                return false;
              });
              if (!changed) throw new Error('Managed certificate listener failed readback');
              active = new X509Certificate(candidate.certificate);
              activeMaterial = candidate;
            }
            renewalBlocked = false;
            if (manual) renewalResult = { assignmentId: manual.assignmentId, state: 'renewed' };
            nextRenewal = Date.now() + 3600_000;
          } catch {
            renewalBlocked = true;
            if (manual) renewalResult = { assignmentId: manual.assignmentId, state: 'blocked' };
            nextRenewal = Date.now() + 300_000;
          }
        }
        const observation = await capacity();
        const preflight = await readOptional<{ compose: Model['ServerRunnerCheck']; checkedAt: string }>(managedPaths.preflight);
        if (observation) {
          const ingress = active && Date.parse(active.validTo) > Date.now() && await servesCertificate(target, active);
          const evidence = {
            bindingRevision, installProfileDigest: current.installProfileDigest, artifactDigest: target.package.artifactDigest,
            privateAddress: target.privateAddress, capacity: observation, preflight: {
              service: !managedHub && !shared || Date.now() - engineSeenAt < 15_000 ? 'passed' : 'failed',
              compose: preflight && Date.now() - Date.parse(preflight.checkedAt) < 90_000 ? preflight.compose : 'failed',
              storage: observation.availableStorageBytes >= 2147483648 ? 'passed' : 'failed',
              registry: await registryReachable() ? 'passed' : 'failed',
              ingress: ingress ? 'passed' : 'failed',
            }, tls: { state: ingress ? renewalBlocked ? 'renewal_blocked' : 'verified' : 'invalid',
              checkedAt: new Date().toISOString(),
              ...(active ? { certificateFingerprint: runnerDigest(active.raw), validUntil: new Date(active.validTo).toISOString() } : {}),
              ...(renewalBlocked ? { firstBlocker: { code: 'provider_unavailable', message: 'Check the reviewed TLS authorization and provider availability.' } } : {}),
            },
            ...(renewalResult && assignment?.assignmentId === renewalResult.assignmentId ? { certificateRenewalResult: renewalResult } : {}),
          } satisfies Model['ServerRunnerProfileHeartbeat'];
          const heartbeat = await http('recordServerRunnerProfileHeartbeat', { key: randomUUID(), body: evidence }, identity) as Receipt;
          lastHeartbeat = evidence;
          await recordLocalRunnerObservation(target.workspaceDomain, evidence, heartbeat.state).catch(() => undefined);
          ready = heartbeat.state === 'ready' ? heartbeat : undefined;
          if (fleet && ingress && ready?.bindingRevision) {
            const proxy = JSON.parse(await engineRequest('/proxy')) as Model['SharedServerFleetProxyObservation'];
            const installed = await engineRequest('/installed-release').then(value => JSON.parse(value) as FleetUpdaterState['installed']).catch(() => undefined);
            const installedRelease = installed?.release ?? { integrationReleaseId: target.package.integrationReleaseId, version: runnerVersion,
              bundleDigest: target.package.bundleDigest, nativeDescriptorDigest: target.package.descriptorDigest,
              proxyDigest: serverProxyImage.split('@')[1]!, protocol: target.package.protocol };
            const peer = await engineRequest('/peer').then(value => JSON.parse(value) as Model['SharedServerFleetPeer'], () => undefined);
            const workspaceOwnerSetup = await engineRequest('/workspace-owner-setup')
              .then(value => JSON.parse(value) as Model['ServerWorkspaceOwnerSetupObservation'][]).catch(() => undefined);
            const network = ingressInterface(target.privateAddress);
            const currentObservation = { bindingRevision: ready.bindingRevision,
              observedAt: new Date().toISOString(), capacity: observation, proxy, ...(peer ? { peer } : {}),
              ...(workspaceOwnerSetup?.length ? { workspaceOwnerSetup } : {}),
              ...(network ? { ingressNetwork: { address: network.address, prefixLength: network.prefixLength } } : {}),
              artifactDigest: installed?.native.artifactDigest ?? target.package.artifactDigest, installedRelease,
              ...(appRemoval ? { appRemoval: true as const } : {}) };
            await fleet('recordSharedServerFleetObservation', 'observations', currentObservation, randomUUID());
            fleetObservation = currentObservation;
          }
        }
      } else ready = undefined;
    } catch {
      ready = undefined;
      // Keep the last certificate and registration while the issuing installation is unreachable.
    }
    await delay(30_000);
  }
}

async function updateWorkspaceCertificate(spec: SpecDocument, signed: Model['ServerRunnerInstallProfile'],
  issuerKey: string, receipt: Receipt, target: Settings['target'], key: ReturnType<typeof createPrivateKey>) {
  if (!receipt.bindingRevision) return;
  const verified = configuredProfile(spec, { issuerKey, profile: signed });
  const workspace = verified.target;
  const revision = workspace.workspaceIngressRevision;
  if (!revision || verified.action !== 'reconfigure' || Date.parse(verified.expiresAt) <= Date.now() ||
      workspace.runnerId !== receipt.runnerId || workspace.expectedBindingRevision !== receipt.bindingRevision ||
      workspace.fabricId !== target.fabricId || workspace.api !== target.api ||
      runnerDocumentDigest(workspace.scope) !== runnerDocumentDigest(target.scope) ||
      workspace.privateAddress !== target.privateAddress) return;
  const observation = JSON.parse(await engineRequest('/proxy')) as Model['SharedServerFleetProxyObservation'];
  if (observation.workspaceIngress?.revision !== revision) return;
  const slot = join(directory, 'fleet-ingress-' + revision);
  await secureDirectory(slot);
  const binding = { ...receipt, targetId: workspace.targetId, installProfileDigest: signed.installProfileDigest };
  const http = managedHttp(workspace, spec);
  const candidate = await prepareRunnerCertificate(workspace, slot, command =>
    http('applyServerRunnerDnsChallenge', { key: randomUUID(), body: { ...command,
      bindingRevision: receipt.bindingRevision!, installProfileDigest: signed.installProfileDigest } }, { receipt: binding, key }) as
      Promise<Model['ServerRunnerDnsChallengeReceipt']>, Date.now());
  const certFile = join(slot, 'listener-certificate.pem');
  const keyFile = join(slot, 'listener-key.pem');
  const previous = await Promise.all([readFile(certFile), readFile(keyFile)]).catch(() => undefined);
  const changed = await activateRunnerCertificate(slot, candidate, async leaf => {
    await atomicFile(keyFile, candidate.key);
    await atomicFile(certFile, candidate.certificate);
    try {
      await engineRequest('/proxy', '{}');
      if (await servesCertificate(workspace, leaf)) return true;
    } catch { /* Restore the prior independently verified listener below. */ }
    if (previous) {
      await atomicFile(keyFile, previous[1]!);
      await atomicFile(certFile, previous[0]!);
    } else {
      await rm(keyFile, { force: true });
      await rm(certFile, { force: true });
    }
    await engineRequest('/proxy', '{}').catch(() => undefined);
    return false;
  });
  if (!changed) throw new Error('The fleet workspace certificate failed gateway readback');
}

async function registryReachable() {
  return fetch('https://ghcr.io/v2/', { redirect: 'error', signal: AbortSignal.timeout(7000) })
    .then(response => response.ok || response.status === 401, () => false);
}

async function stageCertificate(material: CertificateMaterial, target: Settings['target']) {
  const certificate = join(directory, 'listener-certificate.pem');
  const certificateKey = join(directory, 'listener-key.pem');
  await atomicFile(certificate, material.certificate);
  await atomicFile(certificateKey, material.key);
  return { certificate, certificateKey, domain: target.workspaceDomain, listenAddress: target.privateAddress };
}

function servesCertificate(target: Settings['target'], leaf: X509Certificate) {
  return new Promise<boolean>(resolve => {
    const socket = connect({ host: target.privateAddress, port: 443, servername: 'platfolio-check.' + target.workspaceDomain,
      rejectUnauthorized: false });
    const finish = (matches: boolean) => { socket.destroy(); resolve(matches); };
    socket.setTimeout(1500, () => finish(false));
    socket.once('error', () => finish(false));
    socket.once('secureConnect', () => finish(socket.getPeerCertificate().fingerprint256 === leaf.fingerprint256));
  });
}

export async function managedRunnerPreflight() {
  if (process.getuid?.() !== 0) throw new Error('Run managed preflight as root');
  const compose = await execute(docker, ['compose', 'version', '--short'], { timeout: 10_000 })
    .then(() => execute(docker, ['info', '--format', '{{.ServerVersion}}'], { timeout: 10_000 }))
    .then(() => 'passed', () => 'failed');
  await atomicFile(managedPaths.preflight, JSON.stringify({ compose, checkedAt: new Date().toISOString() }), 0o644);
}
