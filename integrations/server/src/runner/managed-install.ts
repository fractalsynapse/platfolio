import { createPrivateKey, generateKeyPairSync, randomUUID, sign, X509Certificate } from 'node:crypto';
import { constants } from 'node:fs';
import { lchown, mkdir, open, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { connect } from 'node:tls';
import { networkInterfaces } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { validateAgainst, type SpecDocument } from '@platfolio/api-contract';
import {
  runnerDigest, runnerDocumentDigest, runnerFingerprint, runnerRawKey, verifyRunnerInstallProfile, writeInstallationRunnerProof,
  type RunnerSchemas as Model,
} from '@platfolio/workspaces/server-runner-wire';
import { atomicFile, jsonFile, paths } from './config.ts';
import { docker, execute, hostSnapshot } from './preflight.ts';
import { nvidiaRunnerGpus, runnerCapacity } from './capacity.ts';
import { openIngress } from './ingress.ts';
import { activateRunnerCertificate, prepareRunnerCertificate, type CertificateMaterial } from './managed-certificates.ts';

const directory = '/var/lib/platfolio-server-runner';
const managedPaths = {
  setup: join(directory, 'managed-setup.json'),
  intent: join(directory, 'managed-intent.json'),
  receipt: join(directory, 'managed-receipt.json'),
  preflight: '/run/platfolio-server-fabric/preflight.json',
};
type Setup = { issuerKey: string; profile: Model['ServerRunnerInstallProfile']; credential?: string };
type Receipt = Model['ServerRunnerProfileReceipt'];
type Settings = Model['ServerRunnerInstallProfilePayload'];
type EnrollmentIntent = { privateKey: string; request?: { challengeId: string; signature: string; requestKey: string } };

function configuredProfile(spec: SpecDocument, envelope: Setup): Settings {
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

async function readOptional<T>(file: string): Promise<T | undefined> {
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
  await verifyHost(reviewed.target);
  const owner = await stat(directory);
  const { tls } = reviewed.target;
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
  await atomicFile(managedPaths.setup, JSON.stringify(envelope));
  await lchown(managedPaths.setup, owner.uid, owner.gid);
  await execute('/usr/bin/systemctl', ['enable', '--now', 'platfolio-server-fabric-preflight.timer', 'platfolio-server-runner-enrollment.service'], { timeout: 30_000 });
  console.log('Started Server runner enrollment. Review its fingerprint in Server runners.');
}

type RequestOptions = { credential?: string; body?: object; key?: string };
function managedHttp(target: Settings['target'], contract: SpecDocument) {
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
      headers: { authorization: 'Bearer ' + token, ...(raw ? { 'content-type': 'application/json' } : {}),
        ...(request.key ? { 'idempotency-key': request.key } : {}) }, ...(raw ? { body: raw } : {}) });
    if (!response.ok) throw new Error('Server runner request failed');
    return response.json() as Promise<unknown>;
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
  let listener: Awaited<ReturnType<typeof openIngress>> | undefined;
  let active: X509Certificate | undefined;
  let activeMaterial: CertificateMaterial | undefined;
  let nextRenewal = 0;
  let renewalBlocked = false;
  const destinations = Object.create(null);
  while (true) {
    try {
      const current = await http('getServerRunnerProfileBinding', {}, { receipt, key }) as Receipt;
      if (current.state === 'revoked' || current.state === 'rejected') {
        listener?.close();
        return;
      }
      if (current.bindingRevision && ['ready', 'checking'].includes(current.state)) {
        const identity = { receipt: current, key };
        const bindingRevision = current.bindingRevision;
        if (Date.now() >= nextRenewal) {
          try {
            const candidate = await prepareRunnerCertificate(target, directory, command =>
              http('applyServerRunnerDnsChallenge', { key: randomUUID(),
                body: { ...command, bindingRevision, installProfileDigest: current.installProfileDigest } }, identity) as
                Promise<Model['ServerRunnerDnsChallengeReceipt']>);
            const fingerprint = new X509Certificate(candidate.certificate).fingerprint256;
            if (!listener || active?.fingerprint256 !== fingerprint) {
              const changed = await activateRunnerCertificate(directory, candidate, async leaf => {
                const staged = await stageCertificate(candidate, target);
                if (listener) await listener.reload(staged);
                else listener = await openIngress(staged, destinations);
                if (await servesCertificate(target, leaf)) return true;
                if (activeMaterial) await listener.reload(await stageCertificate(activeMaterial, target));
                else { listener.close(); listener = undefined; }
                return false;
              });
              if (!changed) throw new Error('Managed certificate listener failed readback');
              active = new X509Certificate(candidate.certificate);
              activeMaterial = candidate;
            }
            renewalBlocked = false;
            nextRenewal = Date.now() + 3600_000;
          } catch {
            renewalBlocked = true;
            nextRenewal = Date.now() + 300_000;
          }
        }
        const observation = await capacity();
        const preflight = await readOptional<{ compose: Model['ServerRunnerCheck']; checkedAt: string }>(managedPaths.preflight);
        if (observation) {
          const ingress = active && Date.parse(active.validTo) > Date.now() && await servesCertificate(target, active);
          await http('recordServerRunnerProfileHeartbeat', { key: randomUUID(), body: {
            bindingRevision, installProfileDigest: current.installProfileDigest, artifactDigest: target.package.artifactDigest,
            privateAddress: target.privateAddress, capacity: observation, preflight: {
              service: 'passed',
              compose: preflight && Date.now() - Date.parse(preflight.checkedAt) < 90_000 ? preflight.compose : 'failed',
              storage: observation.availableStorageBytes >= 2147483648 ? 'passed' : 'failed',
              registry: await registryReachable() ? 'passed' : 'failed',
              ingress: ingress ? 'passed' : 'failed',
            }, tls: { state: ingress ? renewalBlocked ? 'renewal_blocked' : 'verified' : 'invalid',
              checkedAt: new Date().toISOString(),
              ...(active ? { certificateFingerprint: runnerDigest(active.raw), validUntil: new Date(active.validTo).toISOString() } : {}),
              ...(renewalBlocked ? { firstBlocker: { code: 'provider_unavailable', message: 'Check the reviewed TLS authorization and provider availability.' } } : {}),
            },
          } satisfies Model['ServerRunnerProfileHeartbeat'] }, identity);
        }
      }
    } catch {
      // Keep the last certificate and registration while the issuing installation is unreachable.
    }
    await delay(30_000);
  }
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
