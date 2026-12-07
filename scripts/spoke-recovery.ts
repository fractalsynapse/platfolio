import { parseArgs } from 'node:util';
import { basename, dirname, join, resolve } from 'node:path';
import { realpath } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { captureSpokeRecovery, loadSpokeRecoveryKey, recoveryPathOutside, restoreSpokeRecovery, verifySpokeRecovery }
  from '../packages/workspaces/src/recovery-bundle.ts';
import { composeRecoveryVolumes } from './spoke-compose-volumes.ts';
import { publishRecoveryInventory } from '../packages/workspaces/src/recovery-inventory.ts';

export async function runSpokeRecovery(args: string[]) {
  const { positionals: [action], values } = parseArgs({ args, allowPositionals: true, options: {
    config: { type: 'string' }, project: { type: 'string' }, workspace: { type: 'string' },
    directory: { type: 'string' }, key: { type: 'string' }, 'worker-state': { type: 'string' },
    'signing-key': { type: 'string' }, output: { type: 'string' },
  } });
  const { config, project, workspace, directory, key: keyFile, 'worker-state': worker } = values;
  if (!directory || !keyFile || !workspace || !/^[a-zA-Z0-9_-]{1,128}$/.test(workspace) ||
      (action !== 'inventory' && action !== 'capture' && action !== 'verify' && action !== 'restore')) {
    throw new Error('Use capture, verify, inventory, or restore with --workspace, --directory and --key. Capture and restore also need --config and --project.');
  }
  const key = await loadSpokeRecoveryKey(keyFile);
  try {
    if (action === 'inventory') {
      if (!values['signing-key'] || !values.output) throw new Error('Inventory needs --signing-key and --output');
      return await publishRecoveryInventory(directory, workspace, key, values['signing-key'], values.output);
    }
    if (action === 'verify') {
      const verified = await verifySpokeRecovery(directory, key);
      if (verified.workspace !== workspace) throw new Error('This recovery point belongs to a different workspace');
      return verified;
    }
    if (!config || !project) throw new Error('Select the Compose config and project explicitly');
    const workerDirectory = worker ? await realpath(worker) : undefined;
    const destination = resolve(directory);
    const bundle = await realpath(destination).catch(async (error: NodeJS.ErrnoException) => {
      if (action !== 'capture' || error.code !== 'ENOENT') throw error;
      return join(await realpath(dirname(destination)), basename(destination));
    });
    if (workerDirectory && (!recoveryPathOutside(workerDirectory, bundle) || !recoveryPathOutside(workerDirectory, await realpath(keyFile)))) {
      throw new Error('Keep the bundle and its key outside the worker-state directory');
    }
    const engine = composeRecoveryVolumes(config, project, workerDirectory);
    if (action === 'capture') {
      const source = await engine.inspect('source');
      const point = await captureSpokeRecovery(bundle, { workspace, project, images: source.images, uncovered: source.uncovered }, key, engine.read, async () => {
        if ((await engine.inspect('source')).fingerprint !== source.fingerprint) throw new Error('The source changed during capture');
      });
      return { ...point, directory: join(bundle, point.id) };
    }
    let release: (() => Promise<void>) | undefined;
    try {
      return await restoreSpokeRecovery(bundle, key, async (point) => {
        if (point.workspace !== workspace || point.project === project) throw new Error('Choose a new project for the original workspace');
        const target = await engine.inspect('target');
        if (!isDeepStrictEqual(target.images, point.images)) throw new Error('Load the exact archived runtime images before restoring');
        release = await engine.reserveTarget();
        await engine.checkEmpty();
        if ((await engine.inspect('target')).fingerprint !== target.fingerprint) throw new Error('The restore target changed before copying');
        return engine.write;
      });
    } finally { await release?.(); }
  } finally { key.fill(0); }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const info = await runSpokeRecovery(process.argv.slice(2));
    console.log(JSON.stringify('id' in info
      ? { id: info.id, workspace: info.workspace, createdAt: info.createdAt, uncovered: info.uncovered,
        ...('directory' in info ? { directory: info.directory } : {}) }
      : info));
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Workspace recovery failed');
    process.exitCode = 1;
  }
}
