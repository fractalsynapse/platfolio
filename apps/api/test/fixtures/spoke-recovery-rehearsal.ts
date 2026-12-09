import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { publishRecoveryInventory } from '@platfolio/workspaces/recovery-inventory';
import { verifyOfflineRestore, withOfflineRunner } from './offline-restore-browser.ts';
import { writeOlderRecoveryInventory } from './older-recovery-inventory.ts';

type Run = (command: string, args: string[]) => Promise<{ stdout: string }>;

export async function prepareRecoveryInventory(directory: string) {
  const keys = generateKeyPairSync('ed25519');
  const secret = join(directory, 'inventory-signing-key');
  const inventory = join(directory, 'backup-inventory.json');
  const policy = join(directory, 'recovery-policy');
  await mkdir(policy, { mode: 0o700 });
  await writeFile(secret, keys.privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600, flag: 'wx' });
  return { secret, inventory, policy, env: {
    PLATFOLIO_RECOVERY_POLICY_DIR: policy,
    PLATFOLIO_RECOVERY_INVENTORY_PATH: inventory,
    PLATFOLIO_RECOVERY_INVENTORY_PUBLIC_KEY: keys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
  } };
}

export async function initializeRecoveryStore(directory: string, workspace: string, inventory: Awaited<ReturnType<typeof prepareRecoveryInventory>>) {
  const key = randomBytes(32);
  const bundle = join(directory, 'owned-backups');
  await mkdir(bundle, { mode: 0o700 });
  await writeFile(join(directory, 'recovery-key'), key, { mode: 0o600, flag: 'wx' });
  await publishRecoveryInventory(bundle, workspace, key, inventory.secret, inventory.inventory);
  key.fill(0);
}

export async function rehearseSpokeRecovery({ directory, config, project, workspace, workerState, additionalSite, run,
  stopRuntime, startRecovered, verifyRecovered, runOfflineBrowser, inventory }: {
  directory: string; config: string; project: string; workspace: string; workerState: string; additionalSite: string; run: Run;
  stopRuntime(): Promise<void>; startRecovered(workerState: string): Promise<void>;
  verifyRecovered(workerState: string, handoff: NodeJS.ProcessEnv): Promise<void>;
  runOfflineBrowser(env: NodeJS.ProcessEnv): Promise<{ stdout: string }>;
  inventory: Awaited<ReturnType<typeof prepareRecoveryInventory>>;
}) {
  const target = project + '-restored';
  const targetConfig = join(directory, 'recovered-compose.json');
  const targetState = join(directory, 'recovered-worker');
  const bundle = join(directory, 'owned-backups');
  const key = join(directory, 'recovery-key');
  await mkdir(targetState, { mode: 0o700 });
  const definition = JSON.parse(await readFile(config, 'utf8'));
  delete definition.services.identity.build;
  definition.services.identity.image = project + '-identity';
  definition.services.identity.environment.PLATFOLIO_ADDITIONAL_SITE_ORIGIN = additionalSite;
  await writeFile(targetConfig, JSON.stringify(definition), { mode: 0o600, flag: 'wx' });
  const compose = (path: string, name: string, ...args: string[]) =>
    run('docker', ['compose', '--env-file', '/dev/null', '-f', path, '-p', name, ...args]);
  const recovery = (action: string, path: string, ...args: string[]) =>
    run('pnpm', ['run', 'spoke:recovery', action, '--workspace', workspace, '--directory', path, '--key', key, ...args]);
  const origin = ['--config', config, '--project', project, '--worker-state', workerState];
  const destination = ['--config', targetConfig, '--project', target, '--worker-state', targetState];
  const schedule = ['--signing-key', inventory.secret, '--output', inventory.inventory, '--policy-directory', inventory.policy];
  const due = async () => JSON.parse((await recovery('due', bundle, ...schedule)).stdout.trim().split('\n').at(-1)!);
  assert.deepEqual(await due(), { scheduled: 'due' });
  await assert.rejects(recovery('capture', bundle, ...origin), /Stop the source Compose project/);
  await stopRuntime();
  await compose(config, project, 'stop');
  const stopped = await compose(config, project, 'ps', '--status', 'running', '-q');
  assert.equal(stopped.stdout.trim(), '', 'The original workspace must be offline during recovery');
  const tick = async () => JSON.parse((await recovery('tick', bundle, ...origin, ...schedule)).stdout.trim().split('\n').at(-1)!);
  const exported = await tick();
  assert.equal(exported.scheduled, 'captured');
  assert.equal(exported.verified, 1);
  assert.deepEqual(await tick(), { scheduled: 'not_due' });
  assert.deepEqual(await due(), { scheduled: 'not_due' });
  const point = join(bundle, exported.point);
  await recovery('verify', point);
  await assert.rejects(recovery('restore', point, ...origin), /Choose a new project/);
  try {
    await compose(targetConfig, target, 'create', '--no-build', '--pull', 'never');
    await verifyOfflineRestore({ workspace, backup: bundle, key, point, configuration: targetConfig,
      project: target, worker: targetState, recoveredOrigin: additionalSite, runBrowser: runOfflineBrowser });
    await assert.rejects(recovery('restore', point, ...destination), /empty destination storage/);
    await compose(targetConfig, target, 'up', '--no-build', '--pull', 'never', '--wait');
    await startRecovered(targetState);
    const handoffProject = project + '-handoff';
    const handoffWorker = join(directory, 'handoff-worker');
    await mkdir(handoffWorker, { mode: 0o700 });
    try {
      await compose(targetConfig, handoffProject, 'create', '--no-build', '--pull', 'never');
      await withOfflineRunner({ workspace, backup: bundle, key, point, configuration: targetConfig, project: handoffProject,
        worker: handoffWorker, recoveredOrigin: additionalSite, preflight: inventory }, async ({ origin, accessCode }) => {
        const older = join(directory, 'older-backup-inventory.json');
        await writeOlderRecoveryInventory(inventory, older);
        await verifyRecovered(targetState, { PLAYWRIGHT_HANDOFF_ORIGIN: origin, PLAYWRIGHT_HANDOFF_CODE: accessCode,
          PLAYWRIGHT_HANDOFF_PROJECT: handoffProject, PLAYWRIGHT_BACKUP_INVENTORY: inventory.inventory, PLAYWRIGHT_OVERDUE_BACKUP_INVENTORY: older });
      });
      assert.equal((await compose(targetConfig, handoffProject, 'ps', '--status', 'running', '-q')).stdout.trim(), '');
    } finally {
      await compose(targetConfig, handoffProject, 'down', '--volumes');
    }
    assert.equal((await compose(config, project, 'ps', '--status', 'running', '-q')).stdout.trim(), '');
    console.log('The independent workspace recovered the local owner, database, Vault, worker state, and retained registry while the original remained offline.');
  } finally {
    await stopRuntime();
    await compose(targetConfig, target, 'down', '--volumes');
  }
}
