#!/usr/bin/env node
import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { link, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { z } from 'zod';
import { serverDeployment, type ServerDeployment } from './contract.ts';
import { serverPayload, type ServerPayload } from '../../../packages/contracts/src/app-provider-integrations.ts';

const command = z.strictObject({
  command: z.enum(['deploy', 'status', 'rollback', 'preview', 'rollback-check', 'redeploy']),
  deployment: serverDeployment, payload: serverPayload.optional(),
});
const history = z.strictObject({ current: serverDeployment, previous: serverDeployment.optional(), operationId: z.uuid().optional() });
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
async function docker(args: string[], secrets?: ServerPayload['secrets']) {
  const result = await execute('docker', args, { timeout: 100_000, maxBuffer: 256 * 1024, env: { ...safeEnv, ...secrets } });
  return result.stdout;
}
function pinnedBytes(bytes: Buffer, selected: ServerDeployment) {
  if (bytes.length > 1024 * 1024 || 'sha256:' + createHash('sha256').update(bytes).digest('hex') !== selected.planDigest) {
    throw new Error('The Compose definition differs from the reviewed release');
  }
}
async function compose(projectDir: string, selected: ServerDeployment, secrets?: ServerPayload['secrets']) {
  const path = join(projectDir, 'releases', selected.planDigest.slice(7), 'compose.yaml');
  pinnedBytes(await readFile(path), selected);
  const args = ['compose', '--project-name', selected.project, '--project-directory', projectDir, '--env-file', '/dev/null', '-f', path];
  const images = [...new Set(lines(await docker([...args, 'config', '--images'], secrets)))].sort();
  if (JSON.stringify(images) !== JSON.stringify([...new Set(selected.images)].sort())) throw new Error('The Compose definition references different images');
  return args;
}
async function health(args: string[], selected: ServerDeployment, secrets?: ServerPayload['secrets']) {
  const config = z.object({ services: z.record(z.string(), z.object({ image: z.string() })) })
    .parse(JSON.parse(await docker([...args, 'config', '--format', 'json'], secrets)));
  const containers = lines(await docker([...args, 'ps', '--all', '--quiet'], secrets));
  if (!containers.length) return { state: 'stopped' as const, services: [] };
  if (!containers.every(value => /^[a-f0-9]{12,64}$/.test(value))) throw new Error('Invalid Docker container readback');
  const states = lines(await docker(['inspect', '--format', '{{.Id}}	{{json .Config}}	{{json .State}}', ...containers]));
  const observed = new Map<string, { name: string; image: string; containerId: string }>();
  for (const entry of states) {
    const [containerId, configuration, state] = entry.split('	');
    const container = z.object({ Image: z.string(), Labels: z.record(z.string(), z.string()) }).parse(JSON.parse(configuration!));
    const status = z.object({ Status: z.string(), Health: z.object({ Status: z.string() }).optional() }).parse(JSON.parse(state!));
    const name = container.Labels['com.docker.compose.service'];
    if (!containerId || !name || !Object.hasOwn(config.services, name) || config.services[name]?.image !== container.Image ||
        !selected.images.includes(container.Image) || container.Labels['com.docker.compose.project'] !== selected.project ||
        observed.has(name) || status.Status !== 'running' || status.Health && status.Health.Status !== 'healthy') {
      return { state: 'degraded' as const, services: [] };
    }
    observed.set(name, { name, image: container.Image, containerId });
  }
  return observed.size > 0 && observed.size === Object.keys(config.services).length
    ? { state: 'healthy' as const, services: [...observed.values()] } : { state: 'degraded' as const, services: [] };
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
  if (input.command === 'status' && !samePin(previous?.current, selected)) {
    return output(selected, { state: 'stopped', services: [] });
  }
  if ((input.command === 'rollback' || input.command === 'rollback-check') &&
      !samePin(previous?.previous, selected) && !samePin(previous?.current, selected)) {
    throw new Error('The selected rollback release is not recorded');
  }
  const operation = input.payload?.operation;
  const repeated = operation && previous?.operationId === operation.id && samePin(previous.current, selected);
  const mutating = input.command === 'deploy' || input.command === 'redeploy' || input.command === 'rollback';
  if (operation && !repeated && (mutating || input.command === 'rollback-check') &&
      previous?.current.planDigest !== operation.previous) throw new Error('The current Server pin changed after review');
  const secrets = input.payload?.secrets;
  if (input.payload) {
    const bytes = Buffer.from(JSON.stringify(input.payload.compose));
    pinnedBytes(bytes, selected);
    const directoryForRelease = join(directory, 'releases', selected.planDigest.slice(7));
    if (input.command === 'preview') {
      // Docker's capability probe does not read app secrets or install the release.
      await docker(['compose', 'version', '--short']);
      return output(selected, { state: 'stopped', services: [] });
    }
    if (input.command === 'deploy') {
      await mkdir(directoryForRelease, { recursive: true, mode: 0o700 });
      const destination = join(directoryForRelease, 'compose.yaml');
      const temporary = join(directoryForRelease, randomUUID());
      try {
        await writeFile(temporary, bytes, { mode: 0o600, flag: 'wx' });
        await link(temporary, destination).catch(error => { if (error.code !== 'EEXIST') throw error; });
      } finally {
        await rm(temporary, { force: true });
      }
    }
  }
  const args = await compose(directory, selected, secrets);
  if (input.command === 'status' || input.command === 'rollback-check') {
    return output(selected, await health(args, selected, secrets));
  }
  const existing = samePin(previous?.current, selected) && await health(args, selected, secrets);
  if ((input.command !== 'redeploy' || repeated) && existing && existing.state === 'healthy') return output(selected, existing);
  let verified: Awaited<ReturnType<typeof health>>;
  try {
    await docker([...args, 'up', '--detach', '--no-build', '--pull', 'always', '--wait', '--wait-timeout', '75',
      ...(input.payload ? ['--remove-orphans'] : []), ...(input.command === 'redeploy' ? ['--force-recreate'] : [])], secrets);
    verified = await health(args, selected, secrets);
    if (verified.state !== 'healthy') throw new Error('The selected release did not become healthy');
  } catch (error) {
    if (previous && !samePin(previous.current, selected)) {
      const fallback = await compose(directory, previous.current, secrets);
      await docker([...fallback, 'up', '--detach', '--no-build', '--pull', 'missing', '--wait', '--wait-timeout', '75',
        ...(input.payload ? ['--remove-orphans'] : [])], secrets);
      if ((await health(fallback, previous.current, secrets)).state !== 'healthy') throw new Error('The previous deployment could not recover');
    }
    throw error;
  }
  const path = statePath + '.' + randomUUID();
  try {
    const prior = samePin(previous?.current, selected) ? previous?.previous : previous?.current;
    await writeFile(path, JSON.stringify({ current: selected, ...(prior ? { previous: prior } : {}), ...(operation ? { operationId: operation.id } : {}) }), { flag: 'wx', mode: 0o600 });
    await rename(path, statePath);
  } finally {
    await rm(path, { force: true });
  }
  output(selected, verified);
}
function output(selected: ServerDeployment, observation: Awaited<ReturnType<typeof health>>) {
  process.stdout.write(JSON.stringify({ ...selected, ...observation }) + '\n');
}
if (process.argv.includes('--version')) process.stdout.write('platfolio-compose-agent protocol 1\n');
else await run().catch(() => {
  process.stderr.write('The server could not verify the requested Compose operation.\n');
  process.exitCode = 1;
});
