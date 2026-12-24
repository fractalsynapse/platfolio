import type { LocalJob } from './diagnostics.ts';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { runnerDocumentDigest, type RunnerSchemas as Model } from '../fleet/server-runner-wire.ts';
import { execute, docker } from './preflight.ts';
import { jsonFile, secureDirectory } from './config.ts';

type Recipe = Model['SharedServerFleetAppRecipe'];
type Lease = Model['ServerFabricAssignment'];
type PublishIngress = (recipe: Recipe, ports: Record<string, number>) => Promise<void>;
type AppRecord = { operationId: string; digest: string; recipe: Recipe; compose: string };
type Docker = (args: string[], options: { signal: AbortSignal; env?: Record<string, string> }) => Promise<string>;

const inspection = z.strictObject({ id: z.string().regex(/^[a-f0-9]{12,64}$/), image: z.string(),
  labels: z.record(z.string(), z.string()), status: z.string(), health: z.string().optional() });
const placementPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const safeName = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const safeVariable = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const escaped = (value: string) => value.replaceAll('$', '$$$$');
const inputKey = (reference: string) => 'FLEET_APP_INPUT_' + reference.slice(6).toUpperCase();

const dockerRun: Docker = async (args, { signal, env }) =>
  (await execute(docker, args, { signal, timeout: 240_000, maxBuffer: 524288,
    env: { PATH: '/usr/bin:/bin', HOME: process.env.HOME, DOCKER_CONFIG: process.env.DOCKER_CONFIG,
      COMPOSE_DISABLE_ENV_FILE: '1', ...env } })).stdout;

function composeRecipe(recipe: Recipe) {
  const namedVolumes = new Set<string>();
  const services: Record<string, object> = {};
  for (const service of recipe.services) {
    if (!safeName.test(service.name) || Object.hasOwn(services, service.name) || !/@sha256:[a-f0-9]{64}$/.test(service.image)) {
      throw new Error('The reviewed service name or image is invalid');
    }
    const variables = Object.fromEntries(Object.entries(service.environment).map(([name, value]) => [name, escaped(value)]));
    for (const input of recipe.inputs.filter(item => item.service === service.name)) {
      if (!/^input-[a-f0-9]{64}$/.test(input.ref) || !safeVariable.test(input.variable) || Object.hasOwn(variables, input.variable)) {
        throw new Error('The reviewed service input is invalid');
      }
      variables[input.variable] = '${' + inputKey(input.ref) + ':?}';
    }
    for (const volume of service.volumes) {
      if (!safeName.test(volume.name) || !/^\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(volume.target) ||
          volume.target.split('/').some(part => part === '.' || part === '..')) throw new Error('The reviewed volume is invalid');
      namedVolumes.add(volume.name);
    }
    services[service.name] = { image: service.image, cpus: service.cpuMillis / 1000, mem_limit: service.memoryBytes,
      environment: variables, restart: 'unless-stopped',
      ...(service.command ? { command: ['/bin/sh', '-c', escaped(service.command)] } : {}),
      ...(service.privatePort ? { ports: ['127.0.0.1::' + service.privatePort] } : {}),
      ...(service.volumes.length ? { volumes: service.volumes.map(({ name, target }) => ({ type: 'volume', source: name, target })) } : {}) };
  }
  if (!Object.keys(services).length || recipe.inputs.some(input => !Object.hasOwn(services, input.service))) {
    throw new Error('The reviewed services and inputs do not match');
  }
  return { services, ...(namedVolumes.size ? { volumes: Object.fromEntries([...namedVolumes].map(name => [name, {}])) } : {}) };
}

async function existing(file: string) {
  try { return JSON.parse(await readFile(file, 'utf8')) as AppRecord; } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

async function readback(root: string, placementId: string, record: AppRecord, signal: AbortSignal, runDocker: Docker) {
  if (!placementPattern.test(placementId) || record.digest !== runnerDocumentDigest(record.recipe) ||
      record.compose !== join(root, placementId, record.digest.slice(7) + '.json')) return;
  const project = 'platfolio-app-' + placementId;
  const ids = (await runDocker(['ps', '--all', '--quiet', '--no-trunc', '--filter',
    'label=com.docker.compose.project=' + project], { signal })).trim().split(/\s+/).filter(Boolean);
  if (ids.length !== record.recipe.services.length || ids.some(id => !/^[a-f0-9]{12,64}$/.test(id))) return;
  const rows = await runDocker(['inspect', '--type', 'container', '--format',
    '{{json .Id}}\t{{json .Config.Image}}\t{{json .Config.Labels}}\t{{json .State.Status}}\t{{if .State.Health}}{{json .State.Health.Status}}{{end}}', ...ids], { signal });
  const observed = new Map<string, { id: string; image: string }>();
  for (const row of rows.trim().split('\n')) {
    const [id, image, labels, status, health] = row.split('\t');
    const item = inspection.parse({ id: JSON.parse(id!), image: JSON.parse(image!), labels: JSON.parse(labels!), status: JSON.parse(status!),
      ...(health ? { health: JSON.parse(health) } : {}) });
    const service = item.labels['com.docker.compose.service'];
    if (!service || item.labels['com.docker.compose.project'] !== project || item.status !== 'running' ||
        item.health && item.health !== 'healthy' || observed.has(service)) return;
    observed.set(service, { id: item.id, image: item.image });
  }
  if (record.recipe.services.some(service => observed.get(service.name)?.image !== service.image)) return;
  const ports: Record<string, number> = {};
  for (const service of record.recipe.services) {
    if (!service.privatePort) continue;
    const id = observed.get(service.name)!.id;
    const binding = (await runDocker(['port', id, service.privatePort + '/tcp'], { signal })).trim();
    const port = Number(/^127\.0\.0\.1:(\d+)$/.exec(binding)?.[1]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return;
    ports[service.name] = port;
  }
  return { services: [...observed].map(([name, entry]) => ({ name, ...entry })), ports, servicePlanDigest: record.digest };
}

export async function reconcileFleetApp(root: string, lease: Lease, signal: AbortSignal) {
  if (lease.mode !== 'reconcile' || !placementPattern.test(lease.placementId)) return;
  const active = await existing(join(root, lease.placementId, 'active.json'));
  if (!active || active.operationId !== lease.operationId || active.digest !== lease.servicePlanDigest ||
      runnerDocumentDigest(active.recipe.scope) !== runnerDocumentDigest(lease.scope)) return;
  const verified = await readback(root, lease.placementId, active, signal, dockerRun);
  return verified && { ...verified, recipe: active.recipe };
}

export async function readActiveFleetApps(root: string) {
  const placements = await readdir(root).catch(error => {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return [];
  });
  return (await Promise.all(placements.filter(id => placementPattern.test(id)).map(async id => {
    try {
      const active = await existing(join(root, id, 'active.json'));
      const verified = active && await readback(root, id, active, AbortSignal.timeout(10_000), dockerRun);
      return active && verified ? { recipe: active.recipe, ports: verified.ports } : undefined;
    } catch {
      console.error('Could not read back the retained fleet app ' + id);
    }
  }))).filter(result => result !== undefined);
}

/** Apply one verified app recipe inside the serial, host-owned engine. Input values are never journaled. */
export async function executeFleetApp(root: string, lease: Lease, recipe: Recipe, values: Record<string, string>,
  signal: AbortSignal, publishIngress?: PublishIngress, runDocker: Docker = dockerRun,
  pullPrivate?: (service: Recipe['services'][number]) => Promise<void>) {
  const subject = lease.subject;
  if (!placementPattern.test(lease.placementId) || lease.mode !== 'execute' || subject.kind !== 'app_environment' ||
      recipe.kind !== 'app_environment' || recipe.scope.installationRole !== 'spoke' || runnerDocumentDigest(recipe.scope) !== runnerDocumentDigest(lease.scope) ||
      recipe.appId !== subject.appId || recipe.environment !== subject.environment || recipe.releaseId !== subject.releaseId ||
      runnerDocumentDigest(recipe) !== lease.servicePlanDigest ||
      Object.keys(values).length !== recipe.inputs.length || recipe.inputs.some(input => !Object.hasOwn(values, input.ref) || !values[input.ref])) {
    throw new Error('The fleet app recipe does not match its execution lease');
  }
  signal.throwIfAborted();
  const directory = join(root, lease.placementId);
  const project = 'platfolio-app-' + lease.placementId;
  await secureDirectory(directory);
  const activeFile = join(directory, 'active.json');
  const previous = await existing(activeFile);
  if (previous && (previous.recipe.appId !== recipe.appId || previous.recipe.environment !== recipe.environment ||
      runnerDocumentDigest(previous.recipe.scope) !== runnerDocumentDigest(recipe.scope))) throw new Error('The existing placement belongs to another app');

  const release = join(directory, lease.servicePlanDigest.slice(7) + '.json');
  const set = { operationId: lease.operationId, recipe, digest: lease.servicePlanDigest, compose: release };
  const env = Object.fromEntries(recipe.inputs.map(({ ref }) => [inputKey(ref), values[ref]!]));
  const compose = (record: AppRecord, args: string[], inputs?: Record<string, string>) =>
    runDocker(['compose', '--project-name', project, '--project-directory', directory,
      '--env-file', '/dev/null', '-f', record.compose, ...args], { signal, ...(inputs ? { env: inputs } : {}) });

  const previousInputs: Record<string, string> = {};
  if (previous?.recipe.inputs.length) {
    // Recover only the previous revision’s reviewed app variables. Do not read unrelated containers.
    for (const service of new Set(previous.recipe.inputs.map(input => input.service))) {
      const ids = (await runDocker(['ps', '--quiet', '--no-trunc', '--filter', 'label=com.docker.compose.project=' + project,
        '--filter', 'label=com.docker.compose.service=' + service], { signal })).trim();
      if (!/^[a-f0-9]{12,64}$/.test(ids)) throw new Error('The previous workload inputs could not be read safely');
      const deployed = previous.recipe.services.find(entry => entry.name === service);
      const raw = await runDocker(['inspect', '--type', 'container', '--format', '{{json .Config.Image}}\t{{json .Config.Env}}', ids], { signal });
      const [image, variables] = raw.trim().split('\t');
      if (JSON.parse(image!) !== deployed?.image) throw new Error('The previous workload no longer matches its recorded image');
      const entries = z.array(z.string()).parse(JSON.parse(variables!));
      for (const input of previous.recipe.inputs.filter(candidate => candidate.service === service)) {
        const prefix = input.variable + '=';
        const matching = entries.filter(entry => entry.startsWith(prefix));
        if (matching.length !== 1) throw new Error('A previous workload input could not be recovered');
        previousInputs[inputKey(input.ref)] = matching[0]!.slice(prefix.length);
      }
    }
  }
  if (previous && !await readback(root, lease.placementId, previous, signal, runDocker)) throw new Error('Reconcile the existing deployment before writing');
  const privateServices = new Set(recipe.privateRegistryServices);
  if (privateServices.size) {
    if (!pullPrivate || [...privateServices].some(name => !recipe.services.some(service => service.name === name))) {
      throw new Error('The placement has no verified private image pull authorization');
    }
    for (const service of recipe.services) {
      signal.throwIfAborted();
      if (privateServices.has(service.name)) await pullPrivate(service);
      else await runDocker(['image', 'pull', '--quiet', service.image], { signal });
    }
  }
  await jsonFile(release, composeRecipe(recipe));
  const up = (record: AppRecord) => ['up', '--detach', '--no-build', '--pull',
    record.recipe.privateRegistryServices?.length ? 'never' : 'missing', '--wait', '--wait-timeout', '180', '--remove-orphans'];
  let verified;
  try {
    signal.throwIfAborted();
    await compose(set, up(set), env);
    verified = await readback(root, lease.placementId, set, signal, runDocker);
    if (!verified) throw new Error('The approved app images and ingress did not verify after applying');
    signal.throwIfAborted();
    await publishIngress?.(recipe, verified.ports);
    signal.throwIfAborted();
    await jsonFile(activeFile, set);
    return verified;
  } catch (error) {
    if (previous && !signal.aborted) {
      await compose(previous, up(previous), previousInputs);
      const restored = await readback(root, lease.placementId, previous, signal, runDocker);
      if (!restored) throw new Error('The previous app deployment needs reconciliation');
      await publishIngress?.(previous.recipe, restored.ports);
    }
    throw error;
  }
}

/** Project only safe identifiers from approved local placement records. */
export async function listRetainedFleetJobs(root: string): Promise<LocalJob[]> {
  const placements = await readdir(root).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return [];
  });
  const ids = placements.filter(id => placementPattern.test(id)).sort().slice(0, 500);
  const jobs = [];
  for (const id of ids) {
    const record = await existing(join(root, id, 'active.json'));
    if (!record) continue;
    jobs.push({ id: record.operationId, installationId: record.recipe.scope.installationId, teamId: record.recipe.scope.teamId,
      placementId: id, state: 'retained' } as const);
  }
  return jobs;
}
