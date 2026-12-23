import { prepareNativePublisherMigration, retainEnrolledUpdater } from './native-publisher-migration.ts';
import { prepareLegacyGatewayService } from './legacy-gateway-handoff.ts';
import { updateFleetRunner } from './local-fleet-updater.ts';
import { createPrivateKey, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { runnerDocumentDigest, runnerFingerprint, runnerRawKey } from '../fleet/server-runner-wire.ts';
import { ServerCertificateError } from './certificates.ts';
import { atomicFile, jsonFile, loadConfiguration, loadRunnerContract, paths, readIdentity, serverConfig, secureDirectory } from './config.ts';
import { startManagedServerEngine, startServerEngine } from './engine.ts';
import { superviseGateway } from './gateway-supervisor.ts';
import { engineRequest, enrollmentPath, FleetHttpError, runnerHttp, type Model } from './http.ts';
import { installManagedRunner, managedRunnerPreflight, runManagedRunner } from './managed-install.ts';
import { installDiscoveredRunner, pollDiscoveredRunner, RunnerDiscoveryError } from './discovery.ts';
import { hostSnapshot, runnerVersion } from './preflight.ts';
import { runNativeCli } from './native-cli.ts';

async function stdinCode() {
  let value = '';
  process.stdin.setEncoding('utf8');
  for await (const part of process.stdin) {
    value += part as string;
    if (value.length > 128) throw new Error('Invalid one-time code');
  }
  if (!/^[A-Za-z0-9_-]{43}$/.test(value.trim())) throw new Error('Enter the one-time setup code in the installer');
  return value.trim();
}

function argumentsForConfiguration(args: string[]) {
  const fields = { '--hub': 'hub', '--api': 'api', '--team': 'teamId', '--job-key': 'jobKey', '--release-key': 'releaseKey',
    '--domain': 'domain', '--listen-address': 'listenAddress', '--owner': 'ownerEmail', '--certificate': 'certificate', '--certificate-key': 'certificateKey' } as const;
  const input: Record<string, string> = {};
  for (let i = 0; i < args.length;) {
    const flag = args[i++]!;
    const value = args[i++];
    if (!value) throw new Error('Invalid runner configuration argument');
    if (!Object.hasOwn(fields, flag)) throw new Error('Invalid runner configuration argument');
    input[fields[flag as keyof typeof fields]] = value;
  }
  return serverConfig.parse(input);
}

async function main([command, ...args]: string[]) {
  if (command === 'cli') { await runNativeCli(args); return; }
  if (command === 'fleet-update') { await updateFleetRunner(await loadRunnerContract()); return; }
  if (command === 'prepare-native-publisher-migration' && args.length === 3) {
    await prepareNativePublisherMigration(args[0]!, args[1]!, args[2]!);
    return;
  }
  if (command === '--updater-transport' && !args.length) { console.log('enrolled-identity-v1'); return; }
  if (command === 'retain-enrolled-updater' && !args.length) { await retainEnrolledUpdater(true); return; }
  if (command === 'prepare-legacy-gateway' && !args.length) { await prepareLegacyGatewayService(); return; }
  if (command === 'gateway' && !args.length) {
    if (process.getuid?.() !== 0) throw new Error('Use the host’s Server gateway service');
    await superviseGateway(await loadRunnerContract());
    return;
  }
  if (command === '--version') { console.log('platfolio-server-runner ' + runnerVersion); return; }
  if (command === 'configure') {
    if (process.getuid?.() !== 0) throw new Error('Configure the runner as root');
    const settings = argumentsForConfiguration(args);
    const existing = await loadConfiguration().catch(error => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    });
    if (existing && (existing.hub !== settings.hub || existing.api !== settings.api || existing.teamId !== settings.teamId ||
      existing.jobKey !== settings.jobKey || existing.releaseKey !== settings.releaseKey || existing.domain !== settings.domain)) {
      throw new Error('Use a separate verified installation to change the enrolled hub, team, domain or trust keys.');
    }
    await atomicFile(paths.configuration, JSON.stringify(settings) + '\n', 0o644);
    return;
  }
  if (command === 'first-login') {
    if (process.getuid?.() !== 0 || !process.stdout.isTTY || !/^[a-f0-9-]{36}$/.test(args[0] ?? '')) {
      throw new Error('Run first-login as root in a private terminal with the workspace placement ID');
    }
    const directory = join(paths.engine, args[0]!);
    const once = join(directory, 'first-login.claimed');
    await rename(join(directory, 'bootstrap-disclosure', 'owner'), once).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return rename(join(directory, 'first-login'), once);
    });
    try { console.log('Username: owner\nTemporary password: ' + (await readFile(once, 'utf8')).trim()); }
    finally { await rm(once); }
    return;
  }
  if (command === 'discovery-install') { await installDiscoveredRunner(await loadRunnerContract()); return; }
  if (command === 'discovery-poll') { await pollDiscoveredRunner(await loadRunnerContract()); return; }
  if (command === 'managed-preflight') { await managedRunnerPreflight(); return; }
  if (command === 'managed-install') { await installManagedRunner(await loadRunnerContract()); return; }
  if (command === 'managed-run') {
    if (process.getuid?.() === 0) throw new Error('Run this command as the dedicated Platfolio runner user');
    await runManagedRunner(await loadRunnerContract());
    return;
  }
  if (command === 'engine' && await readFile(paths.managedEngine).then(() => true, error => {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return false;
  })) {
    if (process.getuid?.() !== 0) throw new Error('The execution broker needs the local installation authority');
    await startManagedServerEngine(await loadRunnerContract());
    return;
  }
  const config = await loadConfiguration();
  const contract = await loadRunnerContract();
  if (command === 'engine') {
    if (process.getuid?.() !== 0) throw new Error('The execution broker needs the local installation authority');
    await startServerEngine(config, contract);
    return;
  }
  if (process.getuid?.() === 0) throw new Error('Run this command as the dedicated Platfolio runner user');
  if (command === 'doctor') {
    console.log(await engineRequest('/health'));
    return;
  }
  const host = await hostSnapshot(config);
  if (command === 'enroll') {
    let previous = await readIdentity().catch(error => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    });
    if (previous?.runnerId) {
      if (!previous.hubId || previous.teamId !== config.teamId) throw new Error('Local runner is enrolled to another team');
      const enrolled = runnerHttp(config.api, contract, { hubId: previous.hubId, teamId: config.teamId,
        runnerId: previous.runnerId, privateKey: previous.privateKey });
      const status = await enrolled<Model['ServerRunnerRegistrationReceipt']>('getServerRunnerEnrollmentStatus', 'registration', 'GET');
      if (status?.state !== 'rejected' && status?.state !== 'revoked') {
        console.log('Runner is already registered. Compare its fingerprint in Server runners.');
        return;
      }
      previous = undefined;
    }
    await secureDirectory(join(paths.identity, '..'));
    const key = previous ? createPrivateKey({ key: Buffer.from(previous.privateKey, 'base64url'), format: 'der', type: 'pkcs8' }) :
      generateKeyPairSync('ed25519').privateKey;
    const privateKey = key.export({ format: 'der', type: 'pkcs8' }).toString('base64url');
    await jsonFile(paths.identity, { privateKey });
    const publicKey = runnerRawKey(key);
    const code = await stdinCode();
    const http = runnerHttp(config.api, contract);
    const preflight = JSON.parse(await engineRequest('/health')) as Model['ServerRunnerPreflight'];
    const input = { signingPublicKey: publicKey, host, preflight };
    const challenge = await http<Model['ServerRunnerEnrollmentChallenge']>('challengeServerRunnerEnrollment', enrollmentPath, 'POST', { code, input });
    if (!challenge || challenge.scope.teamId !== config.teamId) throw new Error('The setup code belongs to a different team');
    const transcript = Buffer.from(challenge.signingBytes, 'base64url');
    const signed = JSON.parse(transcript.toString('utf8')) as unknown[];
    if (signed[0] !== 'platfolio-server-runner-enrollment-v1' || signed[1] !== config.api ||
      (signed[2] as Model['ServerRunnerScope'])?.teamId !== config.teamId || (signed[2] as Model['ServerRunnerScope'])?.hubId !== challenge.scope.hubId ||
      signed[3] !== challenge.id || signed[7] !== publicKey || signed[8] !== runnerDocumentDigest(input) || Date.parse(challenge.expiresAt) <= Date.now()) throw new Error('Invalid runner challenge');
    const registration = await http<Model['ServerRunnerRegistrationReceipt']>('registerServerRunner', 'registrations', 'POST',
      { code, requestKey: randomUUID(), input: { challengeId: challenge.id, signature: sign(null, transcript, key).toString('base64url') } });
    if (!registration || registration.scope.hubId !== challenge.scope.hubId || registration.scope.teamId !== config.teamId ||
        registration.keyFingerprint !== runnerFingerprint(publicKey)) throw new Error('Runner registration did not match this identity');
    await jsonFile(paths.identity, { privateKey, runnerId: registration.runnerId, ...registration.scope });
    console.log('Registered with ' + challenge.teamName + '. Review the request in Server runners.\n' + registration.keyFingerprint);
    return;
  }
  if (command !== 'run') throw new Error('Use configure, enroll, run, doctor or first-login.');
  const identity = await readIdentity();
  if (!identity.hubId || !identity.runnerId || identity.teamId !== config.teamId) throw new Error('Register and approve this runner first');
  const http = runnerHttp(config.api, contract, { hubId: identity.hubId, runnerId: identity.runnerId,
    teamId: config.teamId, privateKey: identity.privateKey });
  let failed = false;
  let nextHeartbeat = 0;
  let ready = false;
  while (true) {
    try {
      if (Date.now() >= nextHeartbeat) {
        const enrollment = await http<Model['ServerRunnerRegistrationReceipt']>('getServerRunnerEnrollmentStatus', 'registration', 'GET');
        if (enrollment?.state === 'rejected' || enrollment?.state === 'revoked') {
          console.log('Runner registration ' + enrollment.state + '. Re-enroll using the approved team workflow.');
          return;
        }
        ready = false;
        if (enrollment?.state === 'approved' && enrollment.bindingRevision) {
          const preflight = JSON.parse(await engineRequest('/health')) as Model['ServerRunnerPreflight'];
          const health = await http<Model['ServerRunnerHeartbeatReceipt']>('recordServerRunnerHeartbeat', 'heartbeats', 'POST',
            { requestKey: randomUUID(), input: { expectedBindingRevision: enrollment.bindingRevision, host, preflight } });
          ready = health?.state === 'ready';
        }
        nextHeartbeat = Date.now() + 30_000;
      }
      if (ready) {
        const claim = await http<Model['ServerRunnerClaim']>('claimServerRunnerJob', 'claims', 'POST', { requestKey: randomUUID() });
        if (claim) await engineRequest('/job', claim.signedJob);
      }
      if (failed) console.log('Server runner reconnected.');
      failed = false;
    } catch {
      if (!failed) console.error('Server runner is waiting for the hub or the local execution service.');
      failed = true;
      ready = false;
      nextHeartbeat = 0;
    }
    await delay(failed ? 10_000 : 5000);
  }
}

void main(process.argv.slice(2)).catch(error => {
  // Expose curated CLI errors only. Parser, HTTP and Docker errors can include privileged values.
  const message = error instanceof Error ? error.message : '';
  console.error(error instanceof ServerCertificateError || error instanceof RunnerDiscoveryError || error instanceof FleetHttpError ||
    /^(Use |Run |Configure |Complete |Enter |The setup code|Runner registration|Local runner|Register )[^\r\n]{0,200}$/.test(message)
    ? message : 'Server runner setup failed. Check the host configuration and service status.');
  process.exitCode = 1;
});
