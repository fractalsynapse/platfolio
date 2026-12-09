import { parseComposeYaml } from '@platfolio/manifest';
import type { AppHostingMappings } from '../../contracts/src/app-environment.ts';

type Mapping = AppHostingMappings['services'][number];
type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields => !!value && typeof value === 'object' && !Array.isArray(value);
const record = (value: unknown): Fields => isFields(value) ? value : {};
const field = (source: Fields, name: string) => Object.hasOwn(source, name) ? source[name] : undefined;
const jobFields = new Set(['image', 'command', 'environment', 'depends_on', 'mem_limit', 'memswap_limit']);

export function placementMappingIssue(mapping: Mapping, mapped: ReadonlyMap<string, Mapping>, acquired: boolean) {
  const { placement, omitDevelopmentSettings, runtime, exposure, containerPort, healthPath, sharedIdentity, inputs, volumes } = mapping;
  if (!placement && omitDevelopmentSettings === undefined) return;
  if (acquired) return 'Keep service placement and development settings from this acquired release.';
  if (omitDevelopmentSettings && (new Set(omitDevelopmentSettings).size !== omitDevelopmentSettings.length ||
      runtime !== 'container' && (runtime !== 'managed_postgres' || omitDevelopmentSettings.some((setting) => setting !== 'memswap_limit')))) {
    return 'Choose each local setting to omit once. Managed PostgreSQL can omit its local swap limit.';
  }
  if (!placement) return;
  if (runtime !== 'container' || exposure !== 'private' || containerPort || healthPath || sharedIdentity ||
      inputs.length || volumes.length || omitDevelopmentSettings !== undefined) {
    return 'An omitted service or pre-deploy job has no separate hosted inputs, access, or storage.';
  }
  if (placement.kind === 'pre_deploy') {
    const consumer = mapped.get(placement.consumerService);
    if (consumer?.runtime !== 'container' || consumer.placement) return 'Choose a running container for the pre-deploy job.';
  }
}

function renderJob(job: Fields, consumer: Fields, consumerMapping: Mapping, mappings: ReadonlyMap<string, Mapping>) {
  const args = job.command;
  if (Object.keys(job).some((name) => !jobFields.has(name)) || typeof job.image !== 'string' || job.image !== consumer.image ||
      !Array.isArray(args) || !args.length || args.some((arg) => typeof arg !== 'string' || !arg || /[\u0000\r\n$]/.test(arg))) return;
  const env = record(job.environment);
  const targetEnv = record(consumer.environment);
  if (job.environment !== undefined && !isFields(job.environment) || Object.entries(env).some(([name, value]) =>
    field(targetEnv, name) !== value || !consumerMapping.inputs.some(({ input }) => input === name))) return;
  const dependencies = job.depends_on;
  const databaseNames = Array.isArray(dependencies) ? dependencies : Object.keys(record(dependencies));
  if (databaseNames.some((name) => typeof name !== 'string' || mappings.get(name)?.runtime !== 'managed_postgres')) return;
  if (Object.values(record(dependencies)).some((value) => record(value).condition === 'service_completed_successfully')) return;
  // Railway runs a command string. Quote Compose argv entries without changing them into shell expressions.
  return (args as string[]).map((arg) => /^[A-Za-z0-9_./:@+=,-]+$/.test(arg) ? arg : "'" + arg.replaceAll("'", "'\\''") + "'").join(' ');
}

export function resolveComposePlacement(text: string, mappings: ReadonlyMap<string, Mapping>,
  dependencies: ReadonlyArray<{ service: string; dependency: string; required: boolean; condition: string }>) {
  const omitServices = [...mappings.values()].filter(({ placement }) => placement).map(({ service }) => service);
  const preDeploy = new Map<string, string>();
  const dependsOn = new Map<string, unknown>();
  const issues: Array<{ field: string; message: string }> = [];
  if (![...mappings.values()].some(({ placement, omitDevelopmentSettings }) => placement || omitDevelopmentSettings?.length)) {
    return { omitServices, preDeploy, dependsOn, issues };
  }
  const services = record(record(parseComposeYaml(text)).services);
  for (const { service, placement, omitDevelopmentSettings } of mappings.values()) {
    const scope = 'services.' + service;
    const source = record(field(services, service));
    const declared = source.depends_on;
    if (!placement && dependencies.some(({ service: consumer, dependency }) => consumer === service && omitServices.includes(dependency))) {
      dependsOn.set(service, Array.isArray(declared) ? declared.filter((name) => !omitServices.includes(name))
        : Object.fromEntries(Object.entries(record(declared)).filter(([name]) => !omitServices.includes(name))));
    }
    for (const setting of omitDevelopmentSettings ?? []) {
      const value = field(source, setting);
      const localAlias = Array.isArray(value) && value.length > 0 &&
        value.every((entry) => entry === 'host.docker.internal:host-gateway' || entry === 'host.docker.internal=host-gateway');
      if (value === undefined || setting === 'extra_hosts' && !localAlias) {
        issues.push({ field: scope + '.' + setting, message: 'Choose a declared local host gateway alias or swap limit.' });
      }
    }
    if (!placement) continue;
    const consumers = dependencies.filter(({ dependency, service: consumer }) => dependency === service && !omitServices.includes(consumer));
    if (placement.kind === 'omit') {
      if (consumers.some(({ condition, required }) => required && condition === 'service_completed_successfully')) {
        issues.push({ field: scope + '.placement', message: 'Required job completion needs a pre-deploy mapping.' });
      }
      continue;
    }
    const target = placement.consumerService;
    const consumer = mappings.get(target);
    const command = consumer && renderJob(source, record(field(services, target)), consumer, mappings);
    if (!command || preDeploy.has(target) || consumers.length !== 1 || consumers[0]?.service !== target ||
        consumers[0]?.condition !== 'service_completed_successfully' || !consumers[0].required) {
      issues.push({ field: scope + '.placement', message: 'Choose a required one-shot job with the consumer image, declared command, shared mapped inputs, and managed database dependencies.' });
      continue;
    }
    preDeploy.set(target, command);
  }
  return { omitServices, preDeploy, dependsOn, issues };
}
