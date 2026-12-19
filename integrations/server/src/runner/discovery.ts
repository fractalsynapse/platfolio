import { createPrivateKey, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { constants } from 'node:fs';
import { open, rm, stat } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { validateAgainst, type SpecDocument } from '@platfolio/api-contract';
import {
  privateDiscoveryAddress, runnerDiscoveryMatrix, runnerDiscoveryProtocol, runnerDocumentDigest, runnerFingerprint,
  runnerRawKey, verifyRunnerDiscoveryProfile, type RunnerSchemas as Model,
} from '../fleet/server-runner-wire.ts';
import { jsonFile, paths } from './config.ts';
import { activateManagedRunner, configuredProfile, managedHttp, ServerRunnerHttpError } from './managed-install.ts';
import { execute, hostSnapshot } from './preflight.ts';

type Installer = Model['ServerRunnerDiscoveryInstallerBatch']['installers'][number];
export type DiscoverySetup = Pick<Installer, 'profile' | 'profileDigest' | 'signature'> & {
  issuerKey: string;
  publisherKey: string;
  ownerEmail?: string;
  credential?: string;
};
type Host = Model['ServerRunnerDiscoveredHost'];
type Receipt = Model['ServerRunnerProfileReceipt'];
type Enrollment = DiscoverySetup & {
  privateKey: string;
  host: Host;
  proof?: { challengeId: string; signature: string; requestKey: string };
  receipt?: Receipt;
};
const setupPath = '/etc/platfolio-server-runner/discovery.json';
const timer = 'platfolio-server-runner-discovery.timer';

export class RunnerDiscoveryError extends Error {}

function rejectedEnrollment(error: unknown, phase: 'challenge' | 'registration'): never {
  if (error instanceof ServerRunnerHttpError) {
    if (error.status === 401 || error.status === 412) {
      throw new RunnerDiscoveryError(phase === 'challenge'
        ? 'The hub or spoke rejected this enrollment. Download the current installer from Server runners and try again.'
        : 'The enrollment proof was not accepted. Retry while the installer is valid, or download its replacement.');
    }
    if (error.status === 409) throw new RunnerDiscoveryError('This runner key already has a registration or an outstanding challenge. Check Server runners before retrying.');
    if (error.status === 429) throw new RunnerDiscoveryError('The fleet is processing too many enrollment requests. Retry in a few minutes.');
    throw new RunnerDiscoveryError('The hub or spoke could not complete runner ' + phase + ' (HTTP ' + error.status + ').');
  }
  throw new RunnerDiscoveryError('The runner could not complete the enrollment exchange. Check outbound HTTPS to the owning installation.');
}

function verifiedSetup(contract: SpecDocument, setup: DiscoverySetup) {
  if (!setup || !validateAgainst(contract, { $ref: '#/components/schemas/ServerRunnerDiscoveryInstallerProfile' }, setup.profile).ok ||
      !/^[A-Za-z0-9_-]{43}$/.test(setup.issuerKey) || !/^[A-Za-z0-9_-]{43}$/.test(setup.publisherKey) ||
      typeof setup.signature !== 'string' || !runnerDiscoveryMatrix(setup.profile.packages) ||
      !verifyRunnerDiscoveryProfile(setup, setup.issuerKey) ||
      setup.profile.packages[0]!.publisherKeyId !== 'ed25519-' + runnerFingerprint(setup.publisherKey).slice('SHA256:'.length)) {
    throw new Error('Use a current installer downloaded from Server fabrics');
  }
  return setup.profile;
}

export function selectDiscoveredListener(interfaces: ReturnType<typeof networkInterfaces>, routeDevices: string[]) {
  const connected = Object.entries(interfaces).flatMap(([device, addresses]) =>
    (addresses ?? []).filter(address => !address.internal && privateDiscoveryAddress(address.address))
      .map(({ address }) => ({ device, address })));
  const addresses = [...new Set(connected.map(link => link.address))].sort();
  const routed = [...new Set(connected.filter(link => routeDevices.includes(link.device)).map(link => link.address))];
  const listenerAddress = addresses.length === 1 ? addresses[0] : routed.length === 1 ? routed[0] : undefined;
  const reported = addresses.slice(0, 32);
  if (listenerAddress && !reported.includes(listenerAddress)) reported[31] = listenerAddress;
  return { addresses: reported.sort(), ...(listenerAddress ? { listenerAddress } : {}) };
}

async function discoveredHost(profile: Installer['profile']): Promise<Host> {
  const { workspaceDomain: _domain, ...host } = await hostSnapshot({ domain: '' });
  // The native launcher has already verified this exact package before installing it.
  const pkg = profile.packages.find(candidate => candidate.platform === host.distribution + '-' + host.architecture);
  if (!pkg) throw new Error('The signed Server release does not support this Linux distribution or CPU');
  const devices = (await Promise.all(['-4', '-6'].map(family =>
    execute('/usr/sbin/ip', ['-j', family, 'route', 'show', 'default'], { timeout: 4000, maxBuffer: 65536 })
      .then(({ stdout }) => JSON.parse(stdout) as { dev?: string; metric?: number; nexthops?: unknown }[])
      .then(routes => {
        const metric = Math.min(...routes.map(route => route.metric ?? 0));
        return routes.filter(route => (route.metric ?? 0) === metric).flatMap(route => route.dev && !route.nexthops ? [route.dev] : []);
      }).catch(() => [])))).flat();
  return { ...host, ...selectDiscoveredListener(networkInterfaces(), devices), artifactDigest: pkg.artifactDigest };
}

async function readEnrollment() {
  const file = await open(setupPath, constants.O_RDONLY | constants.O_NOFOLLOW).catch(error => {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  });
  if (!file) return;
  try {
    const info = await file.stat();
    if (!info.isFile() || info.uid !== 0 || info.mode & 0o077 || info.size > 100_000) throw new Error('Use a root-owned Server discovery state file');
    return JSON.parse(await file.readFile('utf8')) as Enrollment;
  } finally { await file.close(); }
}

async function register(contract: SpecDocument, state: Enrollment) {
  const { profile, credential, privateKey, host, profileDigest } = state;
  if (!credential || !/^[A-Za-z0-9_-]{43}$/.test(credential) || Date.parse(profile.expiresAt) <= Date.now()) {
    throw new RunnerDiscoveryError('This installer is past its enrollment deadline. Download the current fleet installer from Server runners.');
  }
  const key = createPrivateKey({ key: Buffer.from(privateKey, 'base64url'), type: 'pkcs8', format: 'der' });
  const http = managedHttp(profile, contract);
  const signingPublicKey = runnerRawKey(key);
  let proof = state.proof;
  if (!proof) {
    const body: Model['ServerRunnerDiscoveryEnrollment'] = { protocol: runnerDiscoveryProtocol, installProfileDigest: profileDigest, signingPublicKey, host };
    const challenge = await http('challengeServerRunnerProfileEnrollment', { credential, body }).catch(error => rejectedEnrollment(error, 'challenge')) as Model['ServerRunnerProfileChallenge'];
    const bytes = Buffer.from(challenge.signingBytes, 'base64url');
    const transcript = JSON.parse(bytes.toString('utf8')) as unknown[];
    if (transcript[0] !== runnerDiscoveryProtocol || transcript[1] !== profile.api ||
        runnerDocumentDigest(transcript[2]) !== runnerDocumentDigest(profile.scope) || transcript[3] !== profile.fabricId ||
        transcript[4] !== challenge.targetId || transcript[5] !== profileDigest || transcript[6] !== challenge.id ||
        transcript[7] !== challenge.expiresAt || Date.parse(challenge.expiresAt) <= Date.now() ||
        Date.parse(challenge.expiresAt) > Date.parse(profile.expiresAt) || transcript[9] !== runnerDocumentDigest(body)) {
      throw new Error('The enrollment challenge does not match the signed team installer');
    }
    proof = { challengeId: challenge.id, signature: sign(null, bytes, key).toString('base64url'), requestKey: randomUUID() };
    await jsonFile(setupPath, { ...state, proof });
  }
  const { requestKey, ...body } = proof;
  const receipt = await http('registerServerRunnerProfile', { credential, key: requestKey, body }).catch(async error => {
    if (error instanceof ServerRunnerHttpError && error.status === 401) await jsonFile(setupPath, { ...state, proof: undefined });
    rejectedEnrollment(error, 'registration');
  }) as Receipt;
  if (receipt.scope.teamId !== profile.scope.teamId || receipt.scope.installationId !== profile.scope.installationId ||
      receipt.scope.installationRole !== profile.scope.installationRole || receipt.installProfileDigest !== profileDigest ||
      receipt.fingerprint !== runnerFingerprint(signingPublicKey) || receipt.state !== 'pending_approval') {
    throw new Error('The registration receipt does not match this installer');
  }
  const pending = { ...state, receipt, credential: undefined, proof: undefined };
  await jsonFile(setupPath, pending);
  return pending;
}

async function enableTimer() {
  await execute('/usr/bin/systemctl', ['enable', '--now', timer], { timeout: 30_000 });
}

export async function installDiscoveredRunner(contract: SpecDocument) {
  if (process.getuid?.() !== 0) throw new Error('Run the downloaded installer with sudo');
  let body = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    body += chunk;
    if (body.length > 100_000) throw new Error('Invalid Server discovery installer');
  }
  const setup = JSON.parse(body) as DiscoverySetup;
  const profile = verifiedSetup(contract, setup);
  const configured = await Promise.all([paths.configuration, paths.managedEngine, '/var/lib/platfolio-server-runner/managed-setup.json']
    .map(file => stat(file).then(() => true, error => {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return false;
    })));
  if (configured.some(Boolean)) throw new Error('Use a reviewed change for the existing Server runner');
  let state = await readEnrollment();
  if (state?.receipt && state.profileDigest === setup.profileDigest) {
    await enableTimer();
    console.log('Compare this runner fingerprint in Server fabrics: ' + state.receipt.fingerprint);
    return;
  }
  if (state?.receipt && state.host.listenerAddress) {
    throw new Error('Review the existing pending registration in Server fabrics before replacing it');
  }
  if (!state || state.profileDigest !== setup.profileDigest || state.credential !== setup.credential || state.receipt) {
    const previousKey = state && !state.receipt && state.profile.api === profile.api && state.profile.issuer === profile.issuer &&
      state.profile.fabricId === profile.fabricId && runnerDocumentDigest(state.profile.scope) === runnerDocumentDigest(profile.scope)
      ? state.privateKey : undefined;
    const privateKey = previousKey ??
      generateKeyPairSync('ed25519').privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64url');
    state = { ...setup, host: await discoveredHost(profile), privateKey };
    await jsonFile(setupPath, state);
  }
  const pending = await register(contract, state);
  await enableTimer();
  console.log('Compare this runner fingerprint in Server fabrics: ' + pending.receipt.fingerprint);
  if (!pending.host.listenerAddress) console.log('No unique private listener was found. Correct local routing and use a fresh installer.');
}

export async function pollDiscoveredRunner(contract: SpecDocument) {
  if (process.getuid?.() !== 0) throw new Error('Run the local Server discovery service as root');
  const state = await readEnrollment();
  if (!state?.receipt) return;
  const profile = verifiedSetup(contract, state);
  const { receipt, privateKey } = state;
  const key = createPrivateKey({ key: Buffer.from(privateKey, 'base64url'), type: 'pkcs8', format: 'der' });
  const current = await managedHttp(profile, contract)('getServerRunnerProfileBinding', {}, { receipt, key }) as Receipt;
  if (runnerDocumentDigest(current.scope) !== runnerDocumentDigest(receipt.scope) || current.runnerId !== receipt.runnerId ||
      current.targetId !== receipt.targetId || current.fingerprint !== receipt.fingerprint) throw new Error('Runner binding did not match the local identity');
  if (current.state === 'rejected' || current.state === 'revoked') {
    await execute('/usr/bin/systemctl', ['disable', '--now', timer], { timeout: 30_000 });
    await rm(setupPath);
    return;
  }
  if (!current.pendingChangeProfile || current.state !== 'checking' && current.state !== 'ready') return;
  const envelope = { profile: current.pendingChangeProfile, issuerKey: state.issuerKey,
    publisherKey: state.publisherKey, ...(state.ownerEmail ? { ownerEmail: state.ownerEmail } : {}) };
  const approved = configuredProfile(contract, envelope);
  const target = approved.target;
  const host = await discoveredHost(profile);
  if (approved.action !== 'enroll' || approved.rolloutId !== receipt.runnerId || target.fabricId !== profile.fabricId ||
      target.issuer !== profile.issuer || target.api !== profile.api || target.targetId !== receipt.targetId ||
      runnerDocumentDigest(target.scope) !== runnerDocumentDigest(receipt.scope) || target.expectedHostKey !== receipt.fingerprint ||
      target.hostname !== host.hostname || target.privateAddress !== host.listenerAddress ||
      runnerDocumentDigest(host) !== runnerDocumentDigest(state.host) ||
      !profile.packages.some(pkg => pkg.artifactDigest === host.artifactDigest && runnerDocumentDigest(pkg) === runnerDocumentDigest(target.package)) ||
      current.installProfileDigest !== envelope.profile.installProfileDigest) {
    throw new Error('The approved profile or the local host changed. Review the runner again.');
  }
  const { pendingChangeProfile: _applied, ...binding } = current;
  await activateManagedRunner(envelope, approved, { privateKey, receipt: binding });
  await execute('/usr/bin/systemctl', ['disable', '--now', timer], { timeout: 30_000 });
  await rm(setupPath);
}
