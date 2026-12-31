import type { LocalJob } from './diagnostics.ts';
import { lstat, readdir, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { fleetPostgresImage, fleetPostgresVolume } from '../../../../packages/contracts/src/fleet-postgres.ts';
import { fleetAppHostname } from '../fleet/app-recipe.ts';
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

function composeRecipe(recipe: Recipe, values: Record<string, string>) {
  const namedVolumes = new Set<string>();
  const services: Record<string, object> = {};
  const postgres = recipe.managedPostgres;
  const postgresInput = postgres && recipe.inputs.find(input => input.service === postgres.service && input.variable === 'POSTGRES_PASSWORD');
  const database = postgres && recipe.services.find(service => service.name === postgres.service);
  if (postgres && (!database || !postgresInput || postgresInput.required === false || database.image !== fleetPostgresImage ||
      database.privatePort || database.command || database.volumes.length !== 1 || Object.keys(database.environment).length !== 2 ||
      database.environment.POSTGRES_USER !== 'postgres' || database.environment.POSTGRES_DB !== 'postgres' ||
      database.volumes[0]?.name !== fleetPostgresVolume.name || database.volumes[0]?.target !== fleetPostgresVolume.target ||
      recipe.inputs.filter(input => input.service === postgres.service).length !== 1 ||
      recipe.services.some(service => service !== database && service.volumes.some(volume => volume.name === fleetPostgresVolume.name)) ||
      postgres.bindings.some(binding => binding.service === postgres.service || !recipe.services.some(service => service.name === binding.service)))) {
    throw new Error('The reviewed managed PostgreSQL service or its bindings are invalid');
  }
  const password = postgresInput && '${' + inputKey(postgresInput.ref) + ':?}';
  for (const service of recipe.services) {
    if (!safeName.test(service.name) || Object.hasOwn(services, service.name) || !/@sha256:[a-f0-9]{64}$/.test(service.image)) {
      throw new Error('The reviewed service name or image is invalid');
    }
    const variables = Object.fromEntries(Object.entries(service.environment).map(([name, value]) => [name, escaped(value)]));
    for (const input of recipe.inputs.filter(item => item.service === service.name)) {
      if (!/^input-[a-f0-9]{64}$/.test(input.ref) || !safeVariable.test(input.variable) || Object.hasOwn(variables, input.variable)) {
        throw new Error('The reviewed service input is invalid');
      }
      if (input.required !== false || Object.hasOwn(values, input.ref)) {
        variables[input.variable] = '${' + inputKey(input.ref) + ':?}';
      }
    }
    const connections = postgres?.bindings.filter(binding => binding.service === service.name) ?? [];
    if (postgres && password) {
      const outputs = {
        PGHOST: postgres.service, PGPORT: '5432', POSTGRES_DB: 'postgres', POSTGRES_USER: 'postgres',
        POSTGRES_PASSWORD: password, DATABASE_URL: 'postgresql://postgres:' + password + '@' + postgres.service + ':5432/postgres',
      };
      for (const { variable, output } of connections) {
        if (!safeVariable.test(variable) || Object.hasOwn(variables, variable) || !Object.hasOwn(outputs, output) ||
            recipe.inputs.some(input => input.service === service.name && input.variable === variable)) {
          throw new Error('The reviewed PostgreSQL output is invalid');
        }
        variables[variable] = outputs[output];
      }
    }
    for (const volume of service.volumes) {
      if (!safeName.test(volume.name) || !/^\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(volume.target) ||
          volume.target.split('/').some(part => part === '.' || part === '..')) throw new Error('The reviewed volume is invalid');
      namedVolumes.add(volume.name);
    }
    services[service.name] = { image: service.image, cpus: service.cpuMillis / 1000, mem_limit: service.memoryBytes,
      environment: variables, restart: 'unless-stopped',
      ...(service.command ? { entrypoint: ['/bin/sh', '-c'], command: [escaped(service.command)] } : {}),
      ...(service === database ? { healthcheck: { test: ['CMD', 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'postgres'],
        interval: '5s', timeout: '3s', retries: 20 } } : {}),
      ...(connections.length && postgres ? { depends_on: { [postgres.service]: { condition: 'service_healthy' } } } : {}),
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
    '{{json .Id}}\t{{json .Config.Image}}\t{{json .Config.Labels}}\t{{json .State.Status}}\t{{with index .State "Health"}}{{json .Status}}{{end}}', ...ids], { signal });
  const observed = new Map<string, { id: string; image: string }>();
  for (const row of rows.trim().split('\n')) {
    const [id, image, labels, status, health] = row.split('\t');
    const item = inspection.parse({ id: JSON.parse(id!), image: JSON.parse(image!), labels: JSON.parse(labels!), status: JSON.parse(status!),
      ...(health ? { health: JSON.parse(health) } : {}) });
    const service = item.labels['com.docker.compose.service'];
    if (!service || item.labels['com.docker.compose.project'] !== project || item.status !== 'running' ||
        service === record.recipe.managedPostgres?.service && item.health !== 'healthy' ||
        item.health && item.health !== 'healthy' || observed.has(service)) return;
    observed.set(service, { id: item.id, image: item.image });
  }
  if (record.recipe.services.some(service => observed.get(service.name)?.image !== service.image)) return;
  const database = record.recipe.managedPostgres && observed.get(record.recipe.managedPostgres.service);
  if (database) {
    const volumes = await runDocker(['inspect', '--type', 'container', '--format',
      '{{range .Mounts}}{{if eq .Type "volume"}}{{println .Name .Destination}}{{end}}{{end}}', database.id], { signal });
    if (!volumes.trim().split('\n').includes(project + '_' + fleetPostgresVolume.name + ' ' + fleetPostgresVolume.target)) return;
  }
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

/** A missing app directory alone cannot establish that a placement has no Docker resources. */
export async function emptyFleetAppPlacement(root: string, lease: Lease, signal: AbortSignal, runDocker: Docker = dockerRun) {
  if (lease.mode !== 'reconcile' || !placementPattern.test(lease.placementId)) return false;
  const missing = await lstat(join(root, lease.placementId)).then(() => false, (error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return true;
  });
  if (!missing) return false;
  const filter = ['--quiet', '--filter', 'label=com.docker.compose.project=platfolio-app-' + lease.placementId];
  for (const command of [['ps', '--all'], ['volume', 'ls'], ['network', 'ls']]) {
    if ((await runDocker([...command, ...filter], { signal })).trim()) return false;
  }
  signal.throwIfAborted();
  return true;
}

/** Only the signed successor may remove its exact predecessor's local project. */
export async function removeFleetApp(root: string, lease: Lease, signal: AbortSignal,
  withdrawIngress: (recipe: Recipe) => Promise<void>, runDocker: Docker = dockerRun) {
  if (!lease.removePredecessor || lease.subject.kind !== 'app_environment' || !placementPattern.test(lease.placementId)) {
    throw new Error('An exact Fleet app removal lease is required');
  }
  const directory = join(root, lease.placementId);
  const directoryInfo = await lstat(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!directoryInfo) {
    if (await emptyFleetAppPlacement(root, lease, signal, runDocker)) return;
    throw new Error('The Fleet app removal has no matching local placement');
  }
  if (!directoryInfo.isDirectory()) throw new Error('Invalid Fleet app placement directory');
  const activePath = join(directory, 'active.json');
  const removalPath = join(directory, 'removing.json');
  const retiring = await existing(removalPath);
  const active = await existing(activePath);
  const record = retiring ?? active;
  if (!record || retiring && active || record.operationId !== lease.removePredecessor ||
      record.digest !== lease.servicePlanDigest || runnerDocumentDigest(record.recipe) !== record.digest ||
      runnerDocumentDigest(record.recipe.scope) !== runnerDocumentDigest(lease.scope) ||
      record.recipe.appId !== lease.subject.appId || record.recipe.environment !== lease.subject.environment ||
      record.recipe.releaseId !== lease.subject.releaseId ||
      record.compose !== join(directory, record.digest.slice(7) + '.json')) {
    throw new Error('The local Fleet app no longer matches the reviewed removal');
  }
  const project = 'platfolio-app-' + lease.placementId;
  const allowedDisks = new Set(record.recipe.services.flatMap(({ volumes }) => volumes.map(({ name }) => project + '_' + name)));
  const list = async (command: string[]) => (await runDocker([...command, '--quiet', '--filter',
    'label=com.docker.compose.project=' + project], { signal })).trim().split(/\s+/).filter(Boolean);
  const [containers, volumes, networks] = await Promise.all([
    list(['ps', '--all', '--no-trunc']), list(['volume', 'ls']),
    (await runDocker(['network', 'ls', '--filter', 'label=com.docker.compose.project=' + project,
      '--format', '{{.Name}}'], { signal })).trim().split(/\s+/).filter(Boolean),
  ]);
  if (containers.some(id => !/^[a-f0-9]{64}$/.test(id)) || volumes.some(name => !allowedDisks.has(name)) ||
      networks.some(name => name !== project + '_default')) throw new Error('The Fleet app has resources outside the reviewed scope');
  const seen = new Set<string>();
  for (const container of containers) {
    const output = await runDocker(['inspect', '--type', 'container', '--format',
      '{{json .Config.Image}}\t{{json .Config.Labels}}\t{{json .Mounts}}', container], { signal });
    const [imageText, labelsText, mountsText] = output.trim().split('\t');
    const labels = z.record(z.string(), z.string()).parse(JSON.parse(labelsText!));
    const mounts = z.array(z.object({ Type: z.string(), Name: z.string().optional(), Destination: z.string() })).parse(JSON.parse(mountsText!));
    const service = record.recipe.services.find(row => row.name === labels['com.docker.compose.service']);
    if (labels['com.docker.compose.project'] !== project || !service || seen.has(service.name) ||
        JSON.parse(imageText!) !== service.image || mounts.some(mount => mount.Type !== 'volume' ||
          !service.volumes.some(volume => project + '_' + volume.name === mount.Name && volume.target === mount.Destination))) {
      throw new Error('A container in the Fleet removal scope no longer matches the reviewed service');
    }
    seen.add(service.name);
  }
  for (const volume of volumes) {
    const users = (await runDocker(['ps', '--all', '--no-trunc', '--quiet', '--filter', 'volume=' + volume], { signal })).trim().split(/\s+/).filter(Boolean);
    if (users.some(id => !containers.includes(id))) throw new Error('A reviewed disk is attached outside the Fleet removal scope');
  }
  for (const network of networks) {
    const attachments = await runDocker(['network', 'inspect', '--format', '{{json .Containers}}', network], { signal });
    if (Object.keys(JSON.parse(attachments) ?? {}).some(id => !containers.includes(id))) {
      throw new Error('A reviewed network is attached outside the Fleet removal scope');
    }
  }
  signal.throwIfAborted();
  if (!retiring) await rename(activePath, removalPath);
  await withdrawIngress(record.recipe);
  for (const [command, ids] of [
    [['container', 'stop', '--time', '10'], containers], [['container', 'rm'], containers],
    [['volume', 'rm'], volumes], [['network', 'rm'], networks],
  ] as const) {
    for (const id of ids) {
      signal.throwIfAborted();
      await runDocker([...command, id], { signal });
    }
  }
  for (const command of [['ps', '--all'], ['volume', 'ls'], ['network', 'ls']]) {
    if ((await list(command)).length) throw new Error('The Fleet app resources have not been removed');
  }
  signal.throwIfAborted();
  await rm(directory, { recursive: true });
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

async function waitForManagedApp(recipe: Recipe, ports: Record<string, number>, signal: AbortSignal) {
  const service = recipe.managedPostgres && recipe.services.find(candidate => candidate.privatePort);
  if (!service) return;
  const url = 'http://127.0.0.1:' + ports[service.name] + (service.healthPath ?? '/');
  const host = recipe.appIngressDomain && fleetAppHostname(recipe.scope, recipe.appId, recipe.environment, recipe.appIngressDomain);
  const readiness = AbortSignal.any([signal, AbortSignal.timeout(180_000)]);
  while (!readiness.aborted) {
    const response = await fetch(url, { redirect: 'manual', ...(host ? { headers: { host } } : {}),
      signal: AbortSignal.any([readiness, AbortSignal.timeout(5_000)]) }).catch(() => undefined);
    await response?.body?.cancel().catch(() => undefined);
    if (response?.ok) return;
    await delay(1000, undefined, { signal: readiness }).catch(() => undefined);
  }
  signal.throwIfAborted();
  throw new Error('The reviewed app did not pass readiness after PostgreSQL started');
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
      Object.entries(values).some(([ref, value]) => !value || !recipe.inputs.some(input => input.ref === ref)) ||
      recipe.inputs.some(input => input.required !== false && !Object.hasOwn(values, input.ref))) {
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
  if (previous?.recipe.managedPostgres && previous.recipe.managedPostgres.service !== recipe.managedPostgres?.service) {
    throw new Error('Keep the managed PostgreSQL service on its existing placement');
  }

  const release = join(directory, lease.servicePlanDigest.slice(7) + '.json');
  const set = { operationId: lease.operationId, recipe, digest: lease.servicePlanDigest, compose: release };
  const env = Object.fromEntries(Object.entries(values).map(([reference, value]) => [inputKey(reference), value]));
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
        if (!matching.length && input.required === false) continue;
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
  await jsonFile(release, composeRecipe(recipe, values));
  const up = (record: AppRecord) => ['up', '--detach', '--no-build', '--pull',
    record.recipe.privateRegistryServices?.length ? 'never' : 'missing', '--wait', '--wait-timeout', '180', '--remove-orphans'];
  let verified;
  try {
    signal.throwIfAborted();
    await compose(set, up(set), env);
    verified = await readback(root, lease.placementId, set, signal, runDocker);
    if (!verified) throw new Error('The approved app images and ingress did not verify after applying');
    signal.throwIfAborted();
    await waitForManagedApp(recipe, verified.ports, signal);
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
      await waitForManagedApp(previous.recipe, restored.ports, signal);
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
