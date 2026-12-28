import { createHash } from 'node:crypto';
import { stringify } from 'yaml';
import { BundledPostgresSchema, type EnvironmentPlan } from '@platfolio/contracts';
import { readinessPathSchema } from '../../contracts/src/app-environment.ts';
import { parseComposeYaml } from './compose-yaml.ts';
import { literalComposeDefault } from './compose-resources.ts';
import { inventoryValueLooksSensitive } from './inventory.ts';
import { composeDependencies } from './deployment-dependencies.ts';
import { appDependencies } from '../../contracts/src/deployment-dependency.ts';
import { managedPostgresOutputs } from '../../contracts/src/infra.ts';

type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {};
type RecipeInput = { service: string; name: string; kind: 'variable' | 'secret' | 'service_binding'; required: boolean };
type RecipeImage = { service: string; repository: string; digest: string };
type Metadata = { name: string; version: string; title: string; summary: string };


function portableReadiness(path: string | undefined, port: number | undefined) {
  if (!path || path === '/') return;
  if (!port || !readinessPathSchema.safeParse(path).success) {
    throw new Error('Use a portable HTTP readiness path without query parameters.');
  }
  return path;
}

export function installRecipeDigest(compose: string, inputs: readonly RecipeInput[]) {
  return 'sha256:' + createHash('sha256').update(JSON.stringify([compose, inputs.map(({ service, name, kind, required }) =>
    [service, name, kind, required])])).digest('hex');
}

function originalEnvironment(source: unknown) {
  const value = record(source).environment;
  if (!Array.isArray(value)) return record(value);
  return Object.fromEntries(value.flatMap((item) => {
    if (typeof item !== 'string') return [];
    const equals = item.indexOf('=');
    return equals < 1 ? [] : [[item.slice(0, equals), item.slice(equals + 1)]];
  }));
}

function portableDefault(name: string, original: unknown, applied: string | undefined) {
  if (applied === undefined || inventoryValueLooksSensitive(name, applied)) return;
  if (typeof original !== 'string' && typeof original !== 'boolean' && typeof original !== 'number') return;
  const source = String(original);
  if (source !== applied && literalComposeDefault(source) !== applied) return;
  // Hostnames and URLs can refer to the publisher's installation. Only carry simple runtime constants.
  if (/^(?:[\d.]+|[A-Za-z][A-Za-z0-9_-]{0,31})$/.test(applied)) return applied;
}

function portableStartup({ entrypoint, command }: RecordValue) {
  if (entrypoint === undefined && command === undefined) return;
  const path = Array.isArray(entrypoint) && entrypoint.length === 1 ? entrypoint[0] : undefined;
  if (typeof path !== 'string' || path.length > 160 || !/^\/(?:[\w-]+\/)*[\w.-]+$/.test(path) ||
      path.endsWith('/.') || path.endsWith('/..') || !Array.isArray(command) || !command.length || command.length > 8 ||
      !command.every((arg): arg is string => typeof arg === 'string' && /^(?:--)?[a-z][a-z0-9-]{0,30}$/.test(arg))) {
    throw new Error('Use an explicit executable and simple command arguments for portable startup.');
  }
  return { entrypoint: [path], command };
}

function portableDependencies(source: string, plan: EnvironmentPlan) {
  const declared = composeDependencies(source);
  const outputNames = new Map<string, string>(Object.entries(managedPostgresOutputs)
    .map(([name, key]) => [key, name.replaceAll('_', '-')]));
  const managed = plan.databases.flatMap(({ name, kind }) => {
    if (kind !== 'postgres' || declared.some(({ id }) => id === name)) return [];
    const inputs = plan.services.flatMap(({ name: service, references }) => (references ?? []).flatMap(reference => {
      const output = outputNames.get(reference.output ?? 'DATABASE_URL');
      return reference.database === name && output ? [{ service, input: reference.variable, output }] : [];
    }));
    return inputs.length ? [{ id: name, capability: 'postgresql@1', modes: ['managed'], inputs }] : [];
  });
  return appDependencies.parse([...declared, ...managed]);
}

/** Generate a buyer-facing document from verified resources and source defaults. */
export function portableInstallRecipe(source: string, plan: EnvironmentPlan, images: readonly RecipeImage[], meta: Metadata) {
  const dependencies = portableDependencies(source, plan);
  const managed = dependencies.filter(({ capability, modes }) => capability === 'postgresql@1' && modes.includes('managed'));
  const mappedDatabaseInputs = managed.flatMap(({ id, inputs }) => inputs.map(input => ({ ...input, database: id })));
  if (images.length !== plan.services.length || plan.buckets.length ||
      plan.databases.some(({ name, kind }) => kind !== 'postgres' || !managed.some(({ id }) => id === name)) ||
      plan.services.some(service => (service.references ?? []).some(reference => !mappedDatabaseInputs.some(mapping =>
        mapping.service === service.name && mapping.input === reference.variable && mapping.database === reference.database &&
        managedPostgresOutputs[mapping.output.replaceAll('-', '_') as keyof typeof managedPostgresOutputs] === (reference.output ?? 'DATABASE_URL'))))) {
    throw new Error('This deployment has a resource that needs a portable mapping before publication.');
  }
  const original = record(record(parseComposeYaml(source)).services);
  const services: Record<string, object> = {};
  const volumes: Record<string, object> = {};
  const inputs: RecipeInput[] = [];
  for (const service of plan.services) {
    const image = images.find(({ service: name, digest }) => name === service.name && digest === service.digest);
    if (!image) throw new Error('Match each deployment service to its exact release image.');
    const env: Record<string, string> = {};
    const declared = originalEnvironment(original[service.name]);
    function addInput(name: string, kind: RecipeInput['kind'], required = true) {
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(name)) throw new Error('Use a portable environment input name.');
      if (inputs.some((input) => input.service === service.name && input.name === name)) return;
      inputs.push({ service: service.name, name, kind, required });
      env[name] = '${' + name + '}';
    }
    for (const { service: consumer, input } of dependencies.flatMap(dependency => dependency.inputs)) {
      if (consumer === service.name) addInput(input, 'service_binding');
    }
    for (const { name, required } of service.secrets) addInput(name, 'secret', required);
    for (const { name, literal } of service.env) {
      if (Object.hasOwn(env, name)) continue;
      const value = portableDefault(name, declared[name], literal);
      if (value !== undefined) env[name] = value;
      else addInput(name, inventoryValueLooksSensitive(name) ? 'secret' : 'variable');
    }
    const mounts = (plan.volumes ?? []).filter(({ service: name }) => name === service.name);
    for (const { name } of mounts) volumes[name] = {};
    const publicService = plan.domains.some(({ service: name }) => name === service.name);
    const startup = service.command ? portableStartup(record(original[service.name])) : undefined;
    if (service.command && (!startup || [...startup.entrypoint, ...startup.command].join(' ') !== service.command) ||
        service.preDeployCommand || service.sharedIdentity) {
      throw new Error('Review the startup, migration or shared identity requirement before publishing this recipe.');
    }
    const healthPath = portableReadiness(service.healthPath, service.port);
    if (service.bundledPostgres) env.DATABASE_URL = '${DATABASE_URL}';
    services[service.name] = {
      image: image.repository + '@' + image.digest,
      ...startup,
      ...(service.port ? { expose: [service.port] } : {}),
      ...(mounts.length ? { volumes: mounts.map(({ name, mountPath }) => name + ':' + mountPath) } : {}),
      environment: env,
      deploy: { replicas: service.replicas, resources: { limits: { cpus: service.limits.cpu, memory: service.limits.memoryMB + 'm' } } },
      ...(service.bundledPostgres ? { depends_on: [service.bundledPostgres.service] } : {}),
      'x-platfolio': { public: publicService, ...(healthPath ? { healthPath } : {}),
        ...(service.bundledPostgres ? { bundledPostgres: service.bundledPostgres } : {}) },
    };
  }
  const compose = stringify({ services, ...(Object.keys(volumes).length ? { volumes } : {}),
    'x-platfolio': { metadata: { ...meta, kind: plan.domains.length ? 'web' : 'worker', mode: 'hosted' },
      ...(dependencies.length ? { dependencies } : {}) } });
  return { compose, inputs, digest: installRecipeDigest(compose, inputs) };
}

/** Accept only the fields emitted by the portable compiler before storing public bytes. */
export function approvedInstallBundle(recipe: { digest: string; compose: string; inputs: RecipeInput[] }, images: readonly RecipeImage[],
  offer: 'free' | 'maintenance' = 'free') {
  const matches = (value: unknown, keys: readonly string[]) => value !== null && typeof value === 'object' &&
    !Array.isArray(value) && Object.keys(value).every((key) => keys.includes(key));
  if (installRecipeDigest(recipe.compose, recipe.inputs) !== recipe.digest) throw new Error('The recipe digest changed.');
  const parsed = parseComposeYaml(recipe.compose);
  if (!matches(parsed, ['services', 'volumes', 'x-platfolio'])) throw new Error('Use a generated portable Compose recipe.');
  const root = record(parsed);
  const services = record(root.services);
  if (Object.keys(services).length !== images.length || new Set(images.map(({ service }) => service)).size !== images.length) {
    throw new Error('Use exactly one image per service.');
  }
  const top = record(root['x-platfolio']);
  if (!matches(top, ['metadata', 'dependencies']) || !matches(top.metadata, ['name', 'title', 'version', 'summary', 'kind', 'mode'])) {
    throw new Error('Use portable platform metadata.');
  }
  const mounts = record(root.volumes);
  if (Object.entries(mounts).some(([name, value]) => !/^[a-z0-9][a-z0-9_-]*$/.test(name) || !matches(value, []))) {
    throw new Error('Use named portable volumes.');
  }
  const inputs = new Map(recipe.inputs.map((input) => [JSON.stringify([input.service, input.name]), input]));
  const dependencyInputs = new Set(composeDependencies(recipe.compose).flatMap(({ inputs }) =>
    inputs.map(({ service, input }) => JSON.stringify([service, input]))));
  if (inputs.size !== recipe.inputs.length || [...inputs].some(([key, { required, kind }]) =>
    (!required && kind !== 'secret') || (kind === 'service_binding') !== dependencyInputs.has(key)) ||
    [...dependencyInputs].some(key => !inputs.has(key))) {
    throw new Error('Verify the portable input inventory.');
  }
  const mapped: Record<string, string> = Object.create(null);
  for (const { service, repository, digest } of images) {
    const item = record(services[service]);
    portableStartup(item);
    const environment = record(item.environment);
    const deploy = record(item.deploy);
    const resources = record(deploy.resources);
    const limits = record(resources.limits);
    const hosting = record(item['x-platfolio']);
    const bundle = hosting.bundledPostgres === undefined ? undefined : BundledPostgresSchema.parse(hosting.bundledPostgres);
    if (bundle) {
      const database = record(services[bundle.service]);
      const sourceEnv = record(database.environment);
      const secret = recipe.inputs.find((entry) => entry.service === bundle.service && entry.name === 'POSTGRES_PASSWORD');
      if (bundle.service === service || record(database['x-platfolio']).public !== false ||
          !Array.isArray(item.depends_on) || item.depends_on.length !== 1 || item.depends_on[0] !== bundle.service ||
          sourceEnv.POSTGRES_PASSWORD !== '${POSTGRES_PASSWORD}' || secret?.kind !== 'secret' || !secret.required ||
          (sourceEnv.POSTGRES_USER ?? 'postgres') !== bundle.username ||
          (sourceEnv.POSTGRES_DB ?? bundle.username) !== bundle.database ||
          environment.DATABASE_URL !== '${DATABASE_URL}' || inputs.has(JSON.stringify([service, 'DATABASE_URL']))) {
        throw new Error('Use an exact bundled PostgreSQL service with its own Vault password.');
      }
    } else if (item.depends_on !== undefined) throw new Error('Use a reviewed dependency in the generated recipe.');
    if (!matches(item, ['image', 'entrypoint', 'command', 'expose', 'volumes', 'environment', 'deploy', 'depends_on', 'x-platfolio']) ||
        item.image !== repository + '@' + digest || !matches(item.environment, Object.keys(environment)) ||
        !matches(item['x-platfolio'], ['public', 'healthPath', 'bundledPostgres']) || typeof hosting.public !== 'boolean' ||
        !matches(item.deploy, ['replicas', 'resources']) || !Number.isSafeInteger(deploy.replicas) ||
        !matches(deploy.resources, ['limits']) || !matches(resources.limits, ['cpus', 'memory']) ||
        typeof limits.cpus !== 'number' || typeof limits.memory !== 'string' || !/^\d+m$/.test(limits.memory) ||
        item.volumes !== undefined && (!Array.isArray(item.volumes) || item.volumes.some((entry) => {
          if (typeof entry !== 'string') return true;
          const [name, path, extra] = entry.split(':');
          return !name || !Object.hasOwn(mounts, name) || !path?.startsWith('/') || path.split('/').includes('..') || extra !== undefined;
        }))) throw new Error('The service differs from the portable recipe.');
    if (hosting.healthPath !== undefined && (!readinessPathSchema.safeParse(hosting.healthPath).success || !Array.isArray(item.expose) || item.expose.length !== 1)) {
      throw new Error('Use a verified portable readiness path on the service port.');
    }
    for (const [name, value] of Object.entries(environment)) {
      const key = JSON.stringify([service, name]);
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(name) || typeof value !== 'string') throw new Error('Use named runtime inputs.');
      if (bundle && name === 'DATABASE_URL') continue;
      if (value === '${' + name + '}') {
        if (!inputs.delete(key)) throw new Error('The recipe input was not reviewed.');
      } else if (inputs.has(key) || inventoryValueLooksSensitive(name, value) ||
          !/^(?:[\d.]+|[A-Za-z][A-Za-z0-9_-]{0,31})$/.test(value)) throw new Error('Use a named input for private configuration.');
    }
    mapped[service] = item.image as string;
  }
  if (inputs.size) throw new Error('The recipe input inventory contains unused entries.');
  const inventory = stringify(recipe.inputs.filter(({ kind }) => kind !== 'service_binding').map(({ name, kind, service, required }) => ({ name, service,
    ...(kind === 'secret' ? { kind: 'secret', required } : { kind: 'value' }) })));
  return { compose: recipe.compose, inventory, offer,
    deployment: { configuration: stringify({ platform: top }), services: mapped } };
}
