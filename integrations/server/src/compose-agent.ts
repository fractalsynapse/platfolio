#!/usr/bin/env node
import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { z } from 'zod';
import { serverDeployment, type ServerDeployment } from './contract.ts';

const command = z.strictObject({ command: z.enum(['deploy', 'status', 'rollback']), deployment: serverDeployment });
const history = z.strictObject({ current: serverDeployment, previous: serverDeployment.optional() });
const execute = promisify(execFile);
const root = process.env.PLATFOLIO_SERVER_PROJECTS_DIRECTORY ?? '/var/lib/platfolio/compose';
const safeEnv = { PATH: '/usr/bin:/bin', HOME: process.env.HOME, DOCKER_CONFIG: process.env.DOCKER_CONFIG, COMPOSE_DISABLE_ENV_FILE: '1' };
const read = async () => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 256 * 1024) throw new Error('Compose request exceeds limit');
    chunks.push(chunk);
  }
  return command.parse(JSON.parse(Buffer.concat(chunks).toString()));
};
const lines = (text: string) => text.trim().split(/\r?\n/).filter(Boolean);

function samePin(left: ServerDeployment | undefined, right: ServerDeployment) {
  return left?.project === right.project && left.planDigest === right.planDigest &&
    JSON.stringify([...left.images].sort()) === JSON.stringify([...right.images].sort());
}
async function docker(args: string[]) {
  const result = await execute('docker', args, { timeout: 100_000, maxBuffer: 256 * 1024, env: safeEnv });
  return result.stdout;
}
async function compose(projectDir: string, selected: ServerDeployment) {
  const path = join(projectDir, 'releases', selected.planDigest.slice(7), 'compose.yaml');
  const bytes = await readFile(path);
  if (bytes.length > 1024 * 1024 || 'sha256:' + createHash('sha256').update(bytes).digest('hex') !== selected.planDigest) {
    throw new Error('The installed Compose definition differs from the reviewed release');
  }
  const args = ['compose', '--project-name', selected.project, '--project-directory', projectDir, '--env-file', '/dev/null', '-f', path];
  const images = [...new Set(lines(await docker([...args, 'config', '--images'])))].sort();
  if (JSON.stringify(images) !== JSON.stringify([...new Set(selected.images)].sort())) throw new Error('The Compose definition references different images');
  return args;
}
async function health(args: string[], selected: ServerDeployment) {
  const services = lines(await docker([...args, 'config', '--services']));
  const containers = lines(await docker([...args, 'ps', '--all', '--quiet']));
  if (!containers.length) return 'stopped' as const;
  if (!containers.every(value => /^[a-f0-9]{12,64}$/.test(value))) throw new Error('Invalid Docker container readback');
  const states = lines(await docker(['inspect', '--format',
    '{{json .Config}}\t{{json .State}}', ...containers]));
  const healthy = new Set<string>();
  for (const entry of states) {
    const [config, state] = entry.split('\t');
    const container = z.object({ Image: z.string(), Labels: z.record(z.string(), z.string()) }).parse(JSON.parse(config!));
    const status = z.object({ Status: z.string(), Health: z.object({ Status: z.string() }).optional() }).parse(JSON.parse(state!));
    if (!selected.images.includes(container.Image) || container.Labels['com.docker.compose.project'] !== selected.project ||
        status.Status !== 'running' || status.Health && status.Health.Status !== 'healthy') return 'degraded' as const;
    const service = container.Labels['com.docker.compose.service'];
    if (service) healthy.add(service);
  }
  return services.length > 0 && services.every(service => healthy.has(service)) ? 'healthy' as const : 'degraded' as const;
}
async function withLock(directory: string, input: z.infer<typeof command>) {
  const entry = fileURLToPath(import.meta.url);
  return new Promise<void>((resolve, reject) => {
    const child = spawn('flock', ['-w', '25', join(directory, '.operation-lock'), process.execPath, entry, '--locked'],
      { stdio: ['pipe', 'inherit', 'ignore'], env: process.env, signal: AbortSignal.timeout(235_000) });
    const failed = () => reject(new Error('Could not complete the locked deployment'));
    child.once('error', failed);
    child.stdin.once('error', failed);
    child.once('close', code => code === 0 ? resolve() : failed());
    child.stdin.end(JSON.stringify(input));
  });
}
async function run() {
  const input = await read();
  if (!isAbsolute(root)) throw new Error('The Compose projects directory must be absolute');
  const selected = input.deployment;
  const directory = join(root, selected.project);
  // The operator must provision the project root and reviewed release definitions.
  if (!(await stat(directory)).isDirectory()) throw new Error('The operator has not installed this Compose project');
  await mkdir(join(directory, 'state'), { mode: 0o700, recursive: true });
  if (process.argv[2] !== '--locked') {
    await withLock(directory, input);
    return;
  }
  const statePath = join(directory, 'state/current.json');
  const previous = await readFile(statePath, 'utf8')
    .then(text => history.parse(JSON.parse(text)))
    .catch(error => { if (error.code === 'ENOENT') return undefined; throw error; });
  if (input.command === 'status' && !samePin(previous?.current, selected)) throw new Error('The selected release is not the active pin');
  if (input.command === 'rollback' && !samePin(previous?.previous, selected) && !samePin(previous?.current, selected)) {
    throw new Error('The selected rollback release is not recorded');
  }
  const args = await compose(directory, selected);
  if (input.command === 'status') return output(selected, await health(args, selected));
  if (samePin(previous?.current, selected) && await health(args, selected) === 'healthy') return output(selected, 'healthy');
  try {
    await docker([...args, 'up', '--detach', '--no-build', '--pull', 'always', '--wait', '--wait-timeout', '75']);
    if (await health(args, selected) !== 'healthy') throw new Error('The selected release did not become healthy');
  } catch (error) {
    if (previous && !samePin(previous.current, selected)) {
      const fallback = await compose(directory, previous.current);
      await docker([...fallback, 'up', '--detach', '--no-build', '--pull', 'missing', '--wait', '--wait-timeout', '75']);
      if (await health(fallback, previous.current) !== 'healthy') throw new Error('The previous deployment could not recover');
    }
    throw error;
  }
  const path = statePath + '.' + randomUUID();
  try {
    const prior = samePin(previous?.current, selected) ? previous?.previous : previous?.current;
    await writeFile(path, JSON.stringify({ current: selected, ...(prior ? { previous: prior } : {}) }), { flag: 'wx', mode: 0o600 });
    await rename(path, statePath);
  } finally {
    await rm(path, { force: true });
  }
  output(selected, 'healthy');
}
function output(selected: ServerDeployment, state: 'healthy' | 'degraded' | 'stopped') {
  process.stdout.write(JSON.stringify({ ...selected, state }) + '\n');
}
if (process.argv.includes('--version')) process.stdout.write('platfolio-compose-agent protocol 1\n');
else await run().catch(() => {
  process.stderr.write('The server could not verify the requested Compose operation.\n');
  process.exitCode = 1;
});
