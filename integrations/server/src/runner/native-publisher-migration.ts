import { constants } from 'node:fs';
import { lstat, mkdir, open, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { runnerFingerprint, runnerNativeTrust, runnerPublicKey } from '../fleet/server-runner-wire.ts';
import { atomicFile, loadManagedEngineConfiguration, paths, secureDirectory } from './config.ts';
import { execute, runnerVersion } from './preflight.ts';
import { r2Origin } from '../../../../packages/deployments/src/artifacts/r2-read.ts';
import { stagingArtifactReader } from '../../../../packages/integration-marketplace/src/staging-artifact-read.ts';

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

export async function localStagingArtifactReader() {
  const raw = await readOwnerFile(stagingReadFile, 4096);
  if (!raw) return fetch;
  const { origin, accessKeyId, secretAccessKey } = JSON.parse(raw);
  if (typeof origin !== 'string' || !r2Origin.test(new URL(origin).origin) ||
      !/^[a-f0-9]{32}$/i.test(accessKeyId) || !/^[a-f0-9]{64}$/i.test(secretAccessKey)) {
    throw new Error('Use a root-owned staging artifact reader with a bucket-scoped R2 grant.');
  }
  return stagingArtifactReader(origin, accessKeyId, secretAccessKey);
}

/** Prepare the updater for an operator-verified staging package before assigning it. */
export async function prepareStagingCandidateReader(api: string, origin: string, publisher: string) {
  if (process.getuid?.() !== 0) throw new Error('Configure the staging reader as root');
  const config = await loadManagedEngineConfiguration();
  if (!config.fleetId || !config.runnerId || !config.bindingRevision || config.scopeRole !== 'hub' || config.settings.api !== api) {
    throw new Error('Use the reviewed staging issuer and its enrolled fleet');
  }
  const raw = await readOwnerFile(stagingReadFile, 4096);
  if (!raw || JSON.parse(raw).origin !== origin) throw new Error('Provide the read grant for the reviewed artifact origin');
  await localStagingArtifactReader();
  runnerPublicKey(publisher);
  if (publisher === config.settings.releaseKey) throw new Error('Use a separate staging-only native publisher');
  const previous = await readOwnerFile(overrideFile, 1024, false);
  if (previous) {
    if (previous !== override || !await execute('/usr/bin/cmp', ['-s', process.execPath, bootstrap], { timeout: 5000 })
      .then(() => true, () => false)) throw new Error('Finish the existing native publisher transition first');
  }

  const extra = await readOwnerFile(additionalTrustFile, 8192);
  const publishers: Array<{ releaseOrigin: string; releaseKey: string }> = extra ? JSON.parse(extra) : [];
  if (publishers.some(entry => entry.releaseOrigin === origin && entry.releaseKey !== publisher)) {
    throw new Error('The staging artifact scope is already assigned to a different publisher');
  }
  if (!publishers.some(entry => entry.releaseOrigin === origin && entry.releaseKey === publisher)) {
    publishers.push({ releaseOrigin: origin, releaseKey: publisher });
  }
  runnerNativeTrust(JSON.stringify({ releaseOrigin: config.settings.api, releaseKey: config.settings.releaseKey,
    additionalPublishers: publishers }));
  await atomicFile(additionalTrustFile, JSON.stringify(publishers) + '\n');
  await retainStagingUpdater();
}

/** Keep a verified private-artifact updater outside the replaceable runner package. */
export async function retainStagingUpdater(preserveExisting = false) {
  const raw = await readOwnerFile(stagingReadFile, 4096);
  if (!raw) return;
  if (process.getuid?.() !== 0) throw new Error('Configure the staging updater as root');
  const config = await loadManagedEngineConfiguration();
  const { origin } = JSON.parse(raw);
  await localStagingArtifactReader();
  const publishers = await localNativePublishers(config.settings.releaseKey, config.settings.api);
  if (!config.fleetId || config.scopeRole !== 'hub' || !publishers.some(publisher => publisher.origin === origin &&
      publisher.key !== config.settings.releaseKey)) throw new Error('Use the operator-trusted staging publisher and artifact directory');
  const configured = await readOwnerFile(stagingOverrideFile, 1024, false);
  if (configured && configured !== stagingOverride) throw new Error('Use the reviewed staging updater service override');
  if (configured && preserveExisting) {
    const prior = await lstat(stagingUpdater);
    if (!prior.isFile() || prior.uid !== 0 || (prior.mode & 0o777) !== 0o700) throw new Error('Restore the reviewed staging updater executable');
    return;
  }
  // This executable is outside the package so a verified rollback can replace
  // the runner without also reverting its private-artifact transport.
  await secureDirectory(paths.updater);
  await mkdir(overrideDirectory, { mode: 0o755, recursive: true });
  await atomicFile(stagingUpdater, await readFile(process.execPath), 0o700);
  await atomicFile(stagingOverrideFile, stagingOverride, 0o644);
  await execute(systemctl, ['daemon-reload'], { timeout: 15_000 });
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
