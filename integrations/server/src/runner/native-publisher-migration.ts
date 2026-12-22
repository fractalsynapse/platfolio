import { constants } from 'node:fs';
import { lstat, mkdir, open, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { runnerFingerprint, runnerNativeTrust, runnerPublicKey } from '../fleet/server-runner-wire.ts';
import { atomicFile, loadManagedEngineConfiguration, paths, secureDirectory } from './config.ts';
import { execute, runnerVersion } from './preflight.ts';

const trustFile = '/etc/platfolio-server-runner/native-publisher.pub';
const additionalTrustFile = '/etc/platfolio-server-runner/native-publishers.json';
const stagingReadFile = '/etc/platfolio-server-runner/staging-artifact-reader.json';
const overrideDirectory = '/etc/systemd/system/platfolio-server-updater.service.d';
const overrideFile = join(overrideDirectory, '90-platfolio-publisher-migration.conf');
const bootstrap = join(paths.updater, 'publisher-bootstrap');
const override = '[Service]\nExecStart=\nExecStart=' + bootstrap + ' fleet-update\n';
const stagingUpdater = join(paths.updater, 'staging-updater');
const stagingOverrideFile = join(overrideDirectory, '95-platfolio-staging-updater.conf');
const stagingOverride = '[Service]\nExecStart=\nExecStart=' + stagingUpdater + ' fleet-update\n';
const installed = '/usr/bin/platfolio-server-runner';
const systemctl = '/usr/bin/systemctl';

async function readOwnerFile(path: string, limit: number, ownerOnly = true) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(error => {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  });
  if (!file) return;
  try {
    const info = await file.stat();
    if (!info.isFile() || info.uid !== 0 || (info.mode & (ownerOnly ? 0o077 : 0o022)) || info.size > limit) {
      throw new Error('Use a root-owned Server publisher migration file with restricted permissions');
    }
    return await file.readFile('utf8');
  } finally { await file.close(); }
}

export async function localNativePublishers(releaseKey: string, origin: string) {
  const local = await readOwnerFile(trustFile, 64);
  const additional = await readOwnerFile(additionalTrustFile, 8192);
  const extras: unknown = additional === undefined ? [] : JSON.parse(additional);
  if (!Array.isArray(extras)) throw new Error('Use a list of scoped native publishers');
  // Each local operator entry supplies a distinct key and its HTTPS artifact path.
  const scoped = extras.length ? runnerNativeTrust(JSON.stringify({
    releaseOrigin: origin, releaseKey, additionalPublishers: extras,
  })) : undefined;
  const legacy = [...new Set([releaseKey, ...(local === undefined ? [] : [local.trim()])])].map(key => {
    runnerPublicKey(key);
    return { id: 'ed25519-' + runnerFingerprint(key).slice(7), origin, key };
  });
  return [...legacy, ...scoped?.publishers.slice(1) ?? []];
}

export async function retireDirectArtifactGrant() {
  await unlink(stagingReadFile).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
}

const enrolledTransport = 'enrolled-identity-v1';
async function usesEnrolledTransport(binary: string) {
  return execute(binary, ['--updater-transport'], { timeout: 5000 })
    .then(result => result.stdout.trim() === enrolledTransport, () => false);
}

/** Keep the enrolled updater available even when a native rollback replaces the runner. */
export async function retainEnrolledUpdater(preserveExisting = false) {
  if (process.getuid?.() !== 0) throw new Error('Configure the Server updater as root');
  const configured = await readOwnerFile(stagingOverrideFile, 1024, false);
  if (configured && configured !== stagingOverride) throw new Error('Use the reviewed Server updater service override');
  if (!await usesEnrolledTransport(installed)) return;
  if (configured) {
    const prior = await lstat(stagingUpdater).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (prior && (!prior.isFile() || prior.uid !== 0 || (prior.mode & 0o777) !== 0o700)) {
      throw new Error('Restore the root-owned Server updater executable');
    }
    if (prior && (preserveExisting && await usesEnrolledTransport(stagingUpdater) ||
        await execute('/usr/bin/cmp', ['-s', installed, stagingUpdater], { timeout: 10000 }).then(() => true, () => false))) return;
  }

  await secureDirectory(paths.updater);
  await mkdir(overrideDirectory, { mode: 0o755, recursive: true });
  await atomicFile(stagingUpdater, await readFile(installed), 0o700);
  await atomicFile(stagingOverrideFile, stagingOverride, 0o644);
  await execute(systemctl, ['daemon-reload'], { timeout: 15_000 });
}

/** Preserve the independently running data plane when the old package has no gateway unit. */
export async function retainGatewayForLegacy() {
  const name = 'platfolio-server-gateway.service';
  const source = '/usr/lib/systemd/system/' + name;
  const unit = '/etc/systemd/system/' + name;
  const packaged = await readOwnerFile(source, 4096, false);
  if (!packaged || !await usesEnrolledTransport(stagingUpdater)) return false;
  const start = 'ExecStart=' + installed + ' gateway';
  if (!packaged.split('\n').includes(start)) throw new Error('The retained Server gateway unit has an unexpected entry point');
  const retained = packaged.replace(start, 'ExecStart=' + stagingUpdater + ' gateway') +
    '\n[Install]\nWantedBy=multi-user.target\n';
  const previous = await readOwnerFile(unit, 4096, false);
  if (previous && previous !== retained) throw new Error('An operator-managed Server gateway service is already present');
  if (!previous) {
    await atomicFile(unit, retained, 0o644);
    await execute(systemctl, ['enable', name], { timeout: 15_000 });
  }
  return true;
}

/** Invoke from the owner-verified native package before the fleet assigns its first update with the new key. */
export async function prepareNativePublisherMigration(api: string, previousKey: string, replacementKey: string) {
  if (process.getuid?.() !== 0) throw new Error('Run the native publisher migration as root');
  const config = await loadManagedEngineConfiguration();
  if (!config.fleetId || !config.runnerId || !config.bindingRevision ||
      config.settings.api !== api || config.settings.releaseKey !== previousKey) {
    throw new Error('This migration is for a different enrolled fleet or native publisher');
  }
  runnerPublicKey(replacementKey);
  if (replacementKey === previousKey) throw new Error('A replacement publisher must have a different public key');
  const current = (await readOwnerFile(trustFile, 64))?.trim();
  if (current && current !== replacementKey) throw new Error('A different replacement publisher is already configured');
  const previous = await readOwnerFile(overrideFile, 1024, false);
  if (previous && previous !== override) throw new Error('A different native migration has reserved the update service');
  if ((await execute(installed, ['--version'], { timeout: 5000 })).stdout.trim() === 'platfolio-server-runner ' + runnerVersion) {
    if (current === replacementKey) return;
    throw new Error('Use the migration with the previous enrolled runner version');
  }

  await atomicFile(trustFile, replacementKey + '\n');
  await secureDirectory(paths.updater);
  await mkdir(overrideDirectory, { mode: 0o755, recursive: true });
  await atomicFile(bootstrap, await readFile(process.execPath), 0o700);
  await atomicFile(overrideFile, override, 0o644);
  await execute(systemctl, ['daemon-reload'], { timeout: 15_000 });
}

/** Restore the normal unit after the authenticated update has completed and committed its journal. */
export async function finishNativePublisherMigration(installedVersion: string) {
  if (installedVersion !== runnerVersion || await readOwnerFile(overrideFile, 1024, false) !== override) return;
  await execute('/usr/bin/cmp', ['-s', installed, bootstrap], { timeout: 10_000 });
  await unlink(overrideFile);
  await execute(systemctl, ['daemon-reload'], { timeout: 15_000 });
  await unlink(bootstrap);
}
