import { parseArgs } from 'node:util';
import { basename, dirname, join, resolve } from 'node:path';
import { realpath } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { SpokeRecoveryIndexSchema } from '../packages/contracts/src/spoke-recovery-bundle.ts';
import { captureSpokeRecovery, loadSpokeRecoveryKey, recoveryPathOutside, verifySpokeRecovery }
  from '../packages/workspaces/src/recovery-bundle.ts';
import { composeRecoveryVolumes } from '../packages/workspaces/src/spoke-compose-volumes.ts';
import { publishRecoveryInventory } from '../packages/workspaces/src/recovery-inventory.ts';
import { recoveryScheduleDue, runSpokeRecoverySchedule } from '../packages/workspaces/src/recovery-schedule.ts';
import { composeSpokeRestore } from '../packages/workspaces/src/spoke-compose-restore.ts';

export async function runSpokeRecovery(args: string[]) {
  const { positionals: [action], values } = parseArgs({ args, allowPositionals: true, options: {
    config: { type: 'string' }, project: { type: 'string' }, workspace: { type: 'string' },
    directory: { type: 'string' }, key: { type: 'string' }, 'worker-state': { type: 'string' },
    'signing-key': { type: 'string' }, output: { type: 'string' },
    'policy-directory': { type: 'string' },
    'recovered-origin': { type: 'string' }, point: { type: 'string' },
  } });
  const { config, project, workspace, directory, key: keyFile, 'worker-state': worker } = values;
  if (!workspace || !/^[a-zA-Z0-9_-]{1,128}$/.test(workspace)) throw new Error('Select the installation with --workspace');
  const { 'signing-key': signingKey, output, 'policy-directory': policyDirectory } = values;
  const schedule = signingKey && output && policyDirectory ? { workspace, signingKey, output, policyDirectory } : undefined;
  if (action === 'due') {
    if (!schedule) throw new Error('Due needs --signing-key, --output and --policy-directory');
    return recoveryScheduleDue(schedule);
  }
  if (!directory || !keyFile || !['inventory', 'capture', 'verify', 'restore', 'tick', 'serve'].includes(action ?? '')) {
    throw new Error('Use capture, verify, inventory, tick, restore, or serve with --directory and --key.');
  }
  const key = await loadSpokeRecoveryKey(keyFile);
  try {
    if (action === 'inventory') {
      if (!signingKey || !output) throw new Error('Inventory needs --signing-key and --output');
      return await publishRecoveryInventory(directory, workspace, key, signingKey, output);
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
      if ((action !== 'capture' && action !== 'tick') || error.code !== 'ENOENT') throw error;
      return join(await realpath(dirname(destination)), basename(destination));
    });
    if (workerDirectory && (!recoveryPathOutside(workerDirectory, bundle) || !recoveryPathOutside(workerDirectory, await realpath(keyFile)))) {
      throw new Error('Keep the bundle and its key outside the worker-state directory');
    }
    if (action === 'serve') {
      const entry = values['recovered-origin'] ? new URL(values['recovered-origin']) : undefined;
      if (entry && (entry.username || entry.password || entry.pathname !== '/' || entry.search || entry.hash ||
          (entry.protocol !== 'https:' && !(entry.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(entry.hostname))))) {
        throw new Error('Use an HTTPS recovered origin or a local rehearsal address');
      }
      const { point } = values;
      if ((point || signingKey || output) && (!SpokeRecoveryIndexSchema.shape.id.safeParse(point).success || !signingKey || !output)) {
        throw new Error('Publishing a recovery preflight needs --point, --signing-key and --output together');
      }
      const selection = composeSpokeRestore(config, project, workspace, workerDirectory);
      const handoff = point ? { pointId: point, digest: (await selection.review(join(bundle, point), key)).digest } : undefined;
      const { openRecoveryRunner } = await import('../apps/api/src/recovery-runner/index.ts');
      const runner = await openRecoveryRunner({ directory: bundle, project, workspace, ownerKey: key,
        selection, ...(handoff ? { handoff } : {}), ...(entry ? { recoveredOrigin: entry.origin } : {}) });
      let close: (() => void) | undefined;
      try {
        if (handoff && signingKey && output) {
          await publishRecoveryInventory(bundle, workspace, key, signingKey, output, {
            target: { ...handoff, id: randomUUID(), project, origin: runner.origin, expiresAt: runner.expiresAt },
          });
        }
        console.log(JSON.stringify({ origin: runner.origin, accessCode: runner.accessCode }));
        await new Promise<void>((resolve) => { close = resolve; process.once('SIGTERM', close); process.once('SIGINT', close); });
      } finally {
        if (close) { process.off('SIGTERM', close); process.off('SIGINT', close); }
        await runner.close();
      }
      return;
    }
    const engine = composeRecoveryVolumes(config, project, workerDirectory);
    async function capture() {
      const source = await engine.inspect('source');
      return captureSpokeRecovery(bundle, { workspace: workspace!, project: project!, images: source.images, uncovered: source.uncovered }, key, engine.read, async () => {
        if ((await engine.inspect('source')).fingerprint !== source.fingerprint) throw new Error('The source changed during capture');
      });
    }
    if (action === 'capture') {
      await engine.inspect('source');
      const release = await engine.reserve('backup');
      try {
        const point = await capture();
        return { ...point, directory: join(bundle, point.id) };
      } finally { await release(); }
    }
    if (action === 'tick') {
      if (!schedule) throw new Error('Tick needs --signing-key, --output and --policy-directory');
      return await runSpokeRecoverySchedule({ ...schedule, directory: bundle, archiveKey: key }, capture, async () => {
        await engine.inspect('source');
        return engine.reserve('backup');
      });
    }
    return await composeSpokeRestore(config, project, workspace, workerDirectory).apply(bundle, key);
  } finally { key.fill(0); }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const info = await runSpokeRecovery(process.argv.slice(2));
    if (!info) process.exitCode = 0;
    else console.log(JSON.stringify('id' in info
      ? { id: info.id, workspace: info.workspace, createdAt: info.createdAt, uncovered: info.uncovered,
        ...('directory' in info ? { directory: info.directory } : {}) }
      : info));
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Workspace recovery failed');
    process.exitCode = 1;
  }
}
