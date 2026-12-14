import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { components } from '@platfolio/api-contract/product-types';
import { inspectComposeSource, parseComposeDeploymentConfiguration } from '@platfolio/manifest';
import { composeRuntimeSource, type AppDraft } from '../../contracts/src/app-draft.ts';
import { AppHostingMappingsSchema, readinessPathSchema, type AppHostingMappings } from '../../contracts/src/app-environment.ts';
import { managedPostgresOutputs } from '../../contracts/src/infra.ts';
import { safeConfigurationValue } from './configuration-inputs.ts';

type Mapping = AppHostingMappings['services'][number];
type Origins = NonNullable<components['schemas']['EnvironmentHostingMappings']['settingOrigins']>;
type Inspection = ReturnType<typeof inspectComposeSource>;
type Settings = ReturnType<typeof parseComposeDeploymentConfiguration>;
type Input = Mapping['inputs'][number];

const serviceKey = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(63);
const nameKey = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/);
const values = z.record(nameKey, z.string().max(4096));
const outputNames = Object.entries(managedPostgresOutputs) as [Extract<Input, { source: 'resource' }>['output'], string][];
const outputs = new Map(outputNames.map(([key, value]) => [value, key]));
const hostingFields = z.strictObject({
  public: z.boolean().optional(),
  healthPath: readinessPathSchema.optional(),
  managed: z.enum(['postgres', 'redis']).optional(),
  references: z.strictObject({ variable: nameKey, database: serviceKey, output: z.string().optional() }).array().max(100).optional(),
  secrets: z.strictObject({ name: nameKey, source: z.literal('customer-held') }).array().max(100).optional(),
  environmentValues: z.partialRecord(z.enum(['staging', 'production']), values).optional(),
});
const composeFields = z.strictObject({ environment: values.optional() });
const omissions = z.enum(['extra_hosts', 'memswap_limit', 'tmpfs', 'develop', 'working_dir']);
const platformFields = z.strictObject({
  metadata: z.strictObject({ name: serviceKey.optional(), version: z.string().max(80).optional(),
    title: z.string().max(120).optional(), summary: z.string().max(240).optional(), kind: z.enum(['web', 'worker']).optional(),
    mode: z.enum(['development', 'hosted']).optional() }).optional(),
  environments: z.partialRecord(z.enum(['production', 'staging', 'preview']),
    z.strictObject({ enabled: z.boolean().optional(), branch: z.string().max(128).optional() })).optional(),
  resources: z.strictObject({ database: z.strictObject({ name: serviceKey, kind: z.literal('postgres') }).optional() }).optional(),
});
const invalid = (path: string, message: string): never => {
  throw new Error('Hosting defaults · ' + path + ' · ' + message);
};

function parseService(settings: NonNullable<Settings['services']>[string], path: string) {
  const hosting = hostingFields.safeParse(settings.hosting ?? {});
  const compose = composeFields.safeParse(settings.compose ?? {});
  if (!hosting.success) invalid(path + '.hosting', 'Check supported settings, resource references and Vault input names.');
  if (!compose.success || settings.artifact !== undefined || settings.unset?.some((field) => !omissions.safeParse(field).success)) {
    invalid(path, 'Use supported app settings. Image pins and provider placements are reviewed in the workspace.');
  }
  return { hosting: hosting.data!, compose: compose.data! };
}

function resolve(settings: Settings, inspection: Inspection, environment: string) {
  const platform = platformFields.safeParse(settings.platform);
  if (!platform.success || settings.developmentOnlyServices !== undefined) {
    invalid('platform', 'Use supported app hosting settings and named resources.');
  }
  const known = new Set(inspection.services.map(({ name }) => name));
  const settingsNames = [...Object.keys(settings.services ?? {}), ...(settings.omitServices ?? [])];
  for (const name of settingsNames) {
    if (!known.has(name)) invalid('services.' + name, 'This service is missing from Compose.');
  }
  const postgres = platform.data?.resources?.database?.name;
  if (postgres && !known.has(postgres)) invalid('platform.resources.database', 'Choose a PostgreSQL service declared in Compose.');
  const omitted = new Set(settings.omitServices ?? []);
  const origins: Origins = [];
  const literals = new Map<string, Map<string, string>>();
  const services = inspection.services.map((service, index): Mapping => {
    const path = 'services.' + service.name;
    const setting = Object.hasOwn(settings.services ?? {}, service.name) ? settings.services![service.name]! : {};
    const { hosting, compose } = parseService(setting, path);
    const managed = hosting.managed ?? (postgres === service.name ? 'postgres' : undefined);
    const runtime = managed ? managed === 'postgres' ? 'managed_postgres' : 'managed_redis' : 'container';
    const exposure = hosting.public ? 'https' : 'private';
    const port = runtime === 'container' ? service.containerPorts[0] : undefined;
    const leaveOut = omitted.has(service.name);
    if (hosting.public && (!port || leaveOut)) invalid(path, 'Public services need a declared TCP container port.');
    if (hosting.healthPath && exposure !== 'https') invalid(path + '.hosting.healthPath', 'Set a readiness path on a public service.');
    const publicValues = { ...compose.environment, ...hosting.environmentValues?.[environment as 'production' | 'staging'] };
    const inputs: Input[] = [];
    for (const [name, value] of Object.entries(publicValues)) {
      if (!service.inputs.includes(name) || !safeConfigurationValue(name, value)) {
        invalid(path + '.environment.' + name, 'Use a declared public value. Store credential values in the workspace Vault.');
      }
      inputs.push({ input: name, source: 'variable', name });
    }
    for (const { name } of hosting.secrets ?? []) {
      if (!service.inputs.includes(name)) invalid(path + '.hosting.secrets', 'Use an input name declared in Compose.');
      inputs.push({ input: name, source: 'secret', name });
    }
    for (const reference of hosting.references ?? []) {
      const output = outputs.get(reference.output ?? 'DATABASE_URL');
      if (!output || !service.inputs.includes(reference.variable)) {
        invalid(path + '.hosting.references', 'Choose a declared input and an output of managed PostgreSQL.');
      }
      inputs.push({ input: reference.variable, source: 'resource', service: reference.database,
        output: output! });
    }
    if (new Set(inputs.map(({ input }) => input)).size !== inputs.length || inputs.length && (managed || leaveOut)) {
      invalid(path + '.hosting', 'Map each input once on a running container.');
    }
    literals.set(service.name, new Map(Object.entries(publicValues)));
    const source = (field: string, fromFile: boolean) => origins.push({ field: '/services/' + index + '/' + field,
      origin: fromFile ? 'hosting_defaults' : 'compose' });
    source('runtime', Boolean(managed));
    source('exposure', hosting.public !== undefined);
    if (port) source('containerPort', false);
    if (hosting.healthPath) source('healthPath', true);
    if (leaveOut) source('placement', true);
    if (setting.unset?.length) source('omitDevelopmentSettings', true);
    inputs.forEach((_, inputIndex) => source('inputs/' + inputIndex, true));
    service.volumes.forEach((_, volumeIndex) => source('volumes/' + volumeIndex, false));
    return { service: service.name, runtime, exposure, ...(port ? { containerPort: port } : {}),
      ...(hosting.healthPath ? { healthPath: hosting.healthPath } : {}),
      ...(leaveOut ? { placement: { kind: 'omit' } } : {}),
      ...(setting.unset?.length ? { omitDevelopmentSettings: setting.unset as z.infer<typeof omissions>[] } : {}),
      inputs, volumes: service.volumes.map((volume) => ({ volume, storage: 'new' })) };
  });
  for (const entry of services) {
    for (const input of entry.inputs) {
      if (input.source === 'resource' && !services.some(({ service, runtime, placement }) =>
        service === input.service && service !== entry.service && runtime === 'managed_postgres' && !placement)) {
        invalid('services.' + entry.service + '.hosting.references', 'Choose another enabled managed PostgreSQL service.');
      }
    }
  }
  return { services, origins, literals };
}

function resolveText(text: string, source: string, environment: string) {
  const root = parseComposeDeploymentConfiguration(text);
  const settings = Object.hasOwn(root.profiles ?? {}, environment) ? parseComposeDeploymentConfiguration(text, [environment]) : root;
  return resolve(settings, inspectComposeSource(source), environment);
}

export function validateMaintainerHosting(text: string, source: string) {
  try {
    const settings = parseComposeDeploymentConfiguration(text);
    for (const name of Object.keys(settings.profiles ?? {})) {
      if (name !== 'staging' && name !== 'production') invalid('profiles', 'Choose staging or production for app hosting defaults.');
    }
    const inspection = inspectComposeSource(source);
    // Validate every entry before saving its original bytes, including ones omitted by a profile.
    for (const entries of [settings.services, ...Object.values(settings.profiles ?? {}).map(({ services }) => services)]) {
      for (const [name, service] of Object.entries(entries ?? {})) {
        if (!inspection.services.some((item) => item.name === name)) invalid('services.' + name, 'This service is missing from Compose.');
        const { hosting, compose } = parseService(service, 'services.' + name);
        for (const row of [compose.environment, ...Object.values(hosting.environmentValues ?? {})]) {
          for (const [input, value] of Object.entries(row ?? {})) if (!safeConfigurationValue(input, value)) {
            invalid('services.' + name + '.environment.' + input, 'Use a public value or a named Vault input.');
          }
        }
      }
    }
    for (const environment of ['production', 'staging']) {
      const { services } = resolveText(text, source, environment);
      if (!AppHostingMappingsSchema.shape.services.safeParse(services).success) invalid('services', 'Check the hosted service settings.');
    }
  } catch (error) {
    return error instanceof Error && error.message.startsWith('Hosting defaults · ')
      ? error.message : 'Hosting defaults · Fix the YAML syntax or use the standard hosting configuration format.';
  }
}

export function maintainerHosting(app: AppDraft | undefined, environment: string) {
  const compose = app?.compose;
  return compose?.hostingDefaults ? resolveText(compose.hostingDefaults.text, composeRuntimeSource(compose), environment) : undefined;
}

function mergeItems<T>(previous: T[], saved: T[], next: T[], key: (entry: T) => string) {
  const original = new Map(previous.map((entry) => [key(entry), entry]));
  const overrides = new Map(saved.map((entry) => [key(entry), entry]));
  const result = new Map(next.map((entry) => [key(entry), entry]));
  for (const [id, before] of original) if (overrides.get(id) === undefined && before !== undefined) result.delete(id);
  for (const [id, value] of overrides) if (!isDeepStrictEqual(original.get(id), value)) result.set(id, value);
  return [...result.values()];
}

export function composeHostingBase(app: AppDraft | undefined, environment: string) {
  return maintainerHosting(app, environment) ?? (app?.compose
    ? resolve({ platform: {} }, inspectComposeSource(composeRuntimeSource(app.compose)), environment) : undefined);
}

export function rebaseHostingMappings(saved: AppHostingMappings, previous: ReturnType<typeof maintainerHosting>,
  next: NonNullable<ReturnType<typeof maintainerHosting>>, definitionDigest: string) {
  const before = new Map(previous?.services.map((service) => [service.service, service]));
  const overrides = new Map(saved.services.map((service) => [service.service, service]));
  const services = next.services.map((base) => {
    const current = overrides.get(base.service);
    const original = before.get(base.service);
    if (!current) return base;
    if (!original) return { ...base, ...current };
    const result = { ...base };
    for (const field of Object.keys({ ...original, ...current }) as (keyof Mapping)[]) {
      if (field === 'inputs' || field === 'volumes' || isDeepStrictEqual(original[field], current[field])) continue;
      if (current[field] === undefined) Reflect.deleteProperty(result, field);
      else Object.assign(result, { [field]: current[field] });
    }
    return { ...result, inputs: mergeItems(original.inputs, current.inputs, base.inputs, ({ input }) => input),
      volumes: mergeItems(original.volumes, current.volumes, base.volumes, ({ volume }) => volume) };
  });
  const removed = saved.services.filter((entry) => !next.services.some(({ service }) => service === entry.service) &&
    !isDeepStrictEqual(before.get(entry.service), entry));
  return { mappings: { ...saved, definitionDigest, services },
    removed: removed.map(({ service }) => service) };
}

export function hostingOrigins(mappings: AppHostingMappings, base: NonNullable<ReturnType<typeof maintainerHosting>>): Origins {
  return mappings.services.flatMap((mapping, i) => {
    const index = base.services.findIndex(({ service }) => service === mapping.service);
    const original = base.services[index];
    const prefix = '/services/' + i + '/';
    const basePrefix = '/services/' + index + '/';
    const source = (field: string, same: boolean): Origins[number]['origin'] =>
      same ? base.origins.find(({ field: key }) => key === basePrefix + field)?.origin ?? 'compose' : 'workspace';
    const rows: Origins = Object.keys(mapping).filter((field) => field !== 'service' && field !== 'inputs' && field !== 'volumes')
      .map((key) => ({ field: prefix + key, origin: source(key, isDeepStrictEqual(mapping[key as keyof Mapping], original?.[key as keyof Mapping])) }));
    mapping.inputs.forEach((entry, n) => {
      const at = original?.inputs.findIndex(({ input }) => input === entry.input) ?? -1;
      rows.push({ field: prefix + 'inputs/' + n, origin: source('inputs/' + at, isDeepStrictEqual(entry, original?.inputs[at])) });
    });
    mapping.volumes.forEach((entry, n) => {
      const at = original?.volumes.findIndex(({ volume }) => volume === entry.volume) ?? -1;
      rows.push({ field: prefix + 'volumes/' + n, origin: source('volumes/' + at, isDeepStrictEqual(entry, original?.volumes[at])) });
    });
    return rows;
  }).slice(0, 2000);
}
