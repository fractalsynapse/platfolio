import { createHash } from 'node:crypto';
import { stringify } from 'yaml';
import type { EnvironmentPlan } from '@platfolio/contracts';
import { parseComposeYaml } from './compose-yaml.ts';
import { literalComposeDefault } from './compose-resources.ts';
import { inventoryValueLooksSensitive } from './inventory.ts';

type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {};
type RecipeInput = { service: string; name: string; kind: 'variable' | 'secret' | 'service_binding'; required: boolean };
type RecipeImage = { service: string; repository: string; digest: string };
type Metadata = { name: string; version: string; title: string; summary: string };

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

/** Generate a buyer-facing document from verified resources and source defaults. */
export function portableInstallRecipe(source: string, plan: EnvironmentPlan, images: readonly RecipeImage[], meta: Metadata) {
  if (images.length !== plan.services.length || plan.buckets.length || plan.databases.some(({ kind }) => kind !== 'postgres')) {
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
    function addInput(name: string, kind: RecipeInput['kind']) {
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(name)) throw new Error('Use a portable environment input name.');
      if (inputs.some((input) => input.service === service.name && input.name === name)) return;
      inputs.push({ service: service.name, name, kind, required: true });
      env[name] = '${' + name + '}';
    }
    for (const { name } of service.secrets) addInput(name, 'secret');
    for (const { variable } of service.references ?? []) addInput(variable, 'service_binding');
    for (const { name, literal } of service.env) {
      if (Object.hasOwn(env, name)) continue;
      const value = portableDefault(name, declared[name], literal);
      if (value !== undefined) env[name] = value;
      else addInput(name, inventoryValueLooksSensitive(name) ? 'secret' : 'variable');
    }
    const mounts = (plan.volumes ?? []).filter(({ service: name }) => name === service.name);
    for (const { name } of mounts) volumes[name] = {};
    const publicService = plan.domains.some(({ service: name }) => name === service.name);
    if (service.command || service.preDeployCommand || service.sharedIdentity) {
      throw new Error('Review the startup, migration or shared identity requirement before publishing this recipe.');
    }
    services[service.name] = {
      image: image.repository + '@' + image.digest,
      ...(service.port ? { expose: [service.port] } : {}),
      ...(mounts.length ? { volumes: mounts.map(({ name, mountPath }) => name + ':' + mountPath) } : {}),
      environment: env,
      deploy: { replicas: service.replicas, resources: { limits: { cpus: service.limits.cpu, memory: service.limits.memoryMB + 'm' } } },
      'x-platfolio': { public: publicService },
    };
  }
  const compose = stringify({ services, ...(Object.keys(volumes).length ? { volumes } : {}),
    'x-platfolio': { metadata: { ...meta, kind: plan.domains.length ? 'web' : 'worker', mode: 'hosted' } } });
  return { compose, inputs, digest: installRecipeDigest(compose, inputs) };
}
