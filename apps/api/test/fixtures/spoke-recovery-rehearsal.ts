import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

type Run = (command: string, args: string[]) => Promise<{ stdout: string }>;

export async function prepareRecoveryInventory(directory: string) {
  const keys = generateKeyPairSync('ed25519');
  const secret = join(directory, 'inventory-signing-key');
  const inventory = join(directory, 'backup-inventory.json');
  await writeFile(secret, keys.privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600, flag: 'wx' });
  return { secret, inventory, env: {
    PLATFOLIO_RECOVERY_INVENTORY_PATH: inventory,
    PLATFOLIO_RECOVERY_INVENTORY_PUBLIC_KEY: keys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
  } };
}

export async function rehearseSpokeRecovery({ directory, config, project, workspace, workerState, additionalSite, run,
  stopRuntime, startRecovered, verifyRecovered, inventory }: {
  directory: string; config: string; project: string; workspace: string; workerState: string; additionalSite: string; run: Run;
  stopRuntime(): Promise<void>; startRecovered(workerState: string): Promise<void>; verifyRecovered(workerState: string): Promise<void>;
  inventory: Awaited<ReturnType<typeof prepareRecoveryInventory>>;
}) {
  const target = project + '-restored';
  const targetConfig = join(directory, 'recovered-compose.json');
  const targetState = join(directory, 'recovered-worker');
  const bundle = join(directory, 'owned-backups');
  const key = join(directory, 'recovery-key');
  await writeFile(key, randomBytes(32), { mode: 0o600, flag: 'wx' });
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
  await assert.rejects(recovery('capture', bundle, ...origin), /Stop the source Compose project/);
  await stopRuntime();
  await compose(config, project, 'stop');
  const stopped = await compose(config, project, 'ps', '--status', 'running', '-q');
  assert.equal(stopped.stdout.trim(), '', 'The original workspace must be offline during recovery');
  const exported = await recovery('capture', bundle, ...origin);
  const { id, directory: point } = JSON.parse(exported.stdout.trim().split('\n').at(-1)!) as { id: string; directory: string };
  assert.equal(point, join(bundle, id));
  await recovery('verify', point);
  const published = await recovery('inventory', bundle, '--signing-key', inventory.secret, '--output', inventory.inventory);
  assert.equal(JSON.parse(published.stdout.trim().split('\n').at(-1)!).verified, 1);
  await assert.rejects(recovery('restore', point, ...origin), /Choose a new project/);
  try {
    await compose(targetConfig, target, 'create', '--no-build', '--pull', 'never');
    await recovery('restore', point, ...destination);
    await assert.rejects(recovery('restore', point, ...destination), /empty destination storage/);
    await compose(targetConfig, target, 'up', '--no-build', '--pull', 'never', '--wait');
    await startRecovered(targetState);
    await verifyRecovered(targetState);
    assert.equal((await compose(config, project, 'ps', '--status', 'running', '-q')).stdout.trim(), '');
    console.log('The independent workspace recovered the local owner, database, Vault, worker state, and retained registry while the original remained offline.');
  } finally {
    await stopRuntime();
    await compose(targetConfig, target, 'down', '--volumes');
  }
}
