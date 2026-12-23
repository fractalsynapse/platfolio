import { createReadStream, createWriteStream } from 'node:fs';
import { readFile, rename, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { runnerDocumentDigest } from '../fleet/server-runner-wire.ts';
import { composeCommand, nonVaultWorkspaceServices, volumeNames, type Bundle } from './compose.ts';
import { jsonFile, secureDirectory } from './config.ts';
import { docker, execute } from './preflight.ts';
import type { Model } from './http.ts';

const fixedContents = '/workspace-data';
type Checkpoint = Model['ServerRunnerRecoveryPoint'];
type Manifest = { placementId: string; sourceReleaseId: string; capturedAt: string; parts: Record<string, string>;
  retainedVaultImage?: string };
const nonVaultVolumes = volumeNames.filter(name => name !== 'vault');

function stopCheckpointServices(directory: string, project: string, retainVault: boolean, signal: AbortSignal) {
  return composeCommand(directory, project, ['stop', '-t', '45', ...(retainVault ? nonVaultWorkspaceServices : [])], signal);
}

async function fileDigest(file: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return 'sha256:' + hash.digest('hex');
}

async function archiveVolume(image: string, volume: string, file: string, restore: boolean, signal: AbortSignal) {
  await execute(docker, ['volume', 'inspect', volume], { signal, timeout: 10000, maxBuffer: 5000 });
  const child = spawn(docker, ['run', '--rm', '-i', '--network', 'none', '--mount',
    'type=volume,src=' + volume + ',dst=' + fixedContents + (restore ? '' : ',readonly'), '--entrypoint',
    restore ? '/bin/sh' : '/bin/tar', image, ...(restore
      ? ['-ec', 'find /workspace-data -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +; exec tar --numeric-owner -xzf - -C /workspace-data']
      : ['--numeric-owner', '-czf', '-', '-C', fixedContents, '.'])],
  { signal, stdio: restore ? ['pipe', 'ignore', 'ignore'] : ['ignore', 'pipe', 'ignore'] });
  const exit = new Promise<void>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', status => status === 0 ? resolve() : reject(new Error('Volume archive process failed')));
  });
  const data = restore ? pipeline(createReadStream(file), child.stdin!) :
    pipeline(child.stdout!, createWriteStream(file, { mode: 0o600, flags: 'wx' }));
  await Promise.all([exit, data]);
}

export async function captureCheckpoint(directory: string, project: string, placementId: string, source: Bundle,
  retainVault: boolean, signal: AbortSignal) {
  const id = randomUUID();
  const root = join(directory, 'checkpoints');
  await secureDirectory(root);
  const pending = join(root, id + '.partial');
  await secureDirectory(pending);
  const capturedAt = new Date().toISOString();
  const manifest: Manifest = { placementId, sourceReleaseId: source.release, capturedAt, parts: {},
    ...(retainVault ? { retainedVaultImage: source.images.openbao } : {}) };
  try {
    await stopCheckpointServices(directory, project, retainVault, signal);
    for (const name of retainVault ? nonVaultVolumes : volumeNames) {
      const archive = join(pending, name + '.tar.gz');
      await archiveVolume(source.images.database, project + '_' + name, archive, false, signal);
      manifest.parts[name] = await fileDigest(archive);
    }
    const evidenceDigest = runnerDocumentDigest(manifest);
    await jsonFile(join(pending, 'checkpoint.json'), manifest);
    await rename(pending, join(root, id));
    return { id, capturedAt, verifiedAt: new Date().toISOString(), evidenceDigest, sourceReleaseId: source.release } satisfies Checkpoint;
  } catch (error) {
    await rm(pending, { recursive: true, force: true });
    throw error;
  }
}

export async function prepareCheckpointRestore(directory: string, project: string, placementId: string, point: Checkpoint,
  candidate: Bundle, signal: AbortSignal) {
  if (!/^[a-f0-9-]{36}$/.test(point.id)) throw new Error('Invalid recovery point');
  const location = join(directory, 'checkpoints', point.id);
  const manifest = JSON.parse(await readFile(join(location, 'checkpoint.json'), 'utf8')) as Manifest;
  if (manifest.placementId !== placementId || manifest.sourceReleaseId !== candidate.release ||
      point.evidenceDigest !== runnerDocumentDigest(manifest)) throw new Error('Recovery point does not match this reviewed placement');
  const retainVault = manifest.retainedVaultImage !== undefined;
  if (retainVault && manifest.retainedVaultImage !== candidate.images.openbao) {
    throw new Error('The recovery point requires the original Vault image');
  }
  const volumes = retainVault ? nonVaultVolumes : volumeNames;
  if (Object.keys(manifest.parts).length !== volumes.length) throw new Error('Unexpected recovery archive inventory');
  for (const name of volumes) {
    signal.throwIfAborted();
    if (manifest.parts[name] !== await fileDigest(join(location, name + '.tar.gz'))) {
      throw new Error('Recovery archive digest mismatch');
    }
  }
  return {
    retainVault,
    async apply() {
      signal.throwIfAborted();
      await stopCheckpointServices(directory, project, retainVault, signal);
      for (const name of volumes) {
        await archiveVolume(candidate.images.database, project + '_' + name, join(location, name + '.tar.gz'), true, signal);
      }
    },
  };
}
