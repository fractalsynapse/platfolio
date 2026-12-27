import { createHash } from 'node:crypto';
import type { InfraPlan } from '../../../../packages/contracts/src/infra.ts';
import { managedPostgresOutputs } from '../../../../packages/contracts/src/infra.ts';
import { fleetPostgresImage, fleetPostgresVolume } from '../../../../packages/contracts/src/fleet-postgres.ts';
import { runnerDocumentDigest, type RunnerSchemas as Model } from './server-runner-wire.ts';

type Recipe = Model['SharedServerFleetAppRecipe'];
type Scope = Model['ServerRunnerIssuerScope'];

const identifier = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const variable = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const pinned = /^[a-z0-9][a-zA-Z0-9._:/-]*@sha256:[a-f0-9]{64}$/;
const mount = /^\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/;
const ref = (service: string, input: string) =>
  'input-' + createHash('sha256').update(JSON.stringify([service, input])).digest('hex');
const postgresOutputs = new Set<string>(Object.values(managedPostgresOutputs));
function postgresOutput(value: string): value is NonNullable<Recipe['managedPostgres']>['bindings'][number]['output'] {
  return postgresOutputs.has(value);
}

/** Compile one reviewed environment to the narrower Server Compose execution profile. */
export function fleetAppRecipe(scope: Scope, releaseId: string, plan: InfraPlan) {
  if (scope.installationRole !== 'spoke' || scope.teamId !== plan.teamId || plan.provider !== 'server' ||
      plan.environments.length !== 1) return;
  const environment = plan.environments[0]!;
  const [database] = environment.databases;
  const domain = environment.domains[0];
  if (environment.databases.length > 1 || environment.buckets.length || environment.domains.length > 1 ||
      database && (database.kind !== 'postgres' || !identifier.test(database.name) ||
        environment.services.some(service => service.name === database.name) ||
        environment.volumes?.some(volume => volume.name === fleetPostgresVolume.name || volume.service === database.name)) ||
      !environment.services.length || environment.services.length + environment.databases.length > 100 ||
      environment.volumes?.some(volume => !identifier.test(volume.name) || !mount.test(volume.mountPath) ||
        volume.mountPath.split('/').some(segment => segment === '.' || segment === '..') || volume.sizeMB !== undefined || volume.existingVolumeId)) return;
  const names = new Set<string>();
  const services: Recipe['services'] = [];
  const inputs: Recipe['inputs'] = [];
  const bindings: NonNullable<Recipe['managedPostgres']>['bindings'] = [];
  for (const service of environment.services) {
    const image = service.image.includes('@') ? service.image : service.image + '@' + service.digest;
    if (!identifier.test(service.name) || names.has(service.name) || !pinned.test(image) || !image.endsWith('@' + service.digest) ||
        !Number.isInteger(service.limits.cpu * 1000) || service.limits.cpu <= 0 || service.limits.cpu > 64 ||
        !Number.isInteger(service.limits.memoryMB) || service.limits.memoryMB <= 0 || service.replicas !== 1 ||
        service.preDeployCommand || service.bundledPostgres || service.sharedIdentity ||
        service.env.some(({ name, literal }) => !variable.test(name) || literal === undefined || literal.length > 16384) ||
        service.secrets.some(secret => !['customer-held', 'preserve'].includes(secret.source) || !variable.test(secret.name)) ||
        service.command && service.command.length > 4096) return;
    names.add(service.name);
    const values = Object.fromEntries(service.env.map(({ name, literal }) => [name, literal!]));
    const external = domain?.service === service.name;
    if (external && (!Number.isInteger(domain.port) || domain.port < 1 || domain.port > 65535 ||
      service.healthPath && (!/^\/[^?#]*$/.test(service.healthPath) || service.healthPath.length > 512))) return;
    services.push({ name: service.name, image, cpuMillis: service.limits.cpu * 1000,
      memoryBytes: service.limits.memoryMB * 1048576, environment: values,
      ...(service.command ? { command: service.command } : {}),
      ...(external ? { privatePort: domain.port, healthPath: service.healthPath ?? '/' } : {}),
      volumes: (environment.volumes ?? []).filter(volume => volume.service === service.name)
        .map(({ name, mountPath }) => ({ name, target: mountPath })) });
    for (const secret of service.secrets) {
      if (Object.hasOwn(values, secret.name) || inputs.some(input => input.service === service.name && input.variable === secret.name)) return;
      inputs.push({ ref: ref(service.name, secret.name), service: service.name, variable: secret.name,
        ...(secret.required === false ? { required: false } : {}) });
    }
    for (const reference of service.references ?? []) {
      const output = reference.output ?? 'DATABASE_URL';
      if (reference.database !== database?.name || !postgresOutput(output) || !variable.test(reference.variable) ||
          Object.hasOwn(values, reference.variable) || service.secrets.some(secret => secret.name === reference.variable) ||
          bindings.some(binding => binding.service === service.name && binding.variable === reference.variable)) return;
      bindings.push({ service: service.name, variable: reference.variable, output });
    }
  }
  if (inputs.length + (database ? 1 : 0) > 100 || domain && !names.has(domain.service) || bindings.length > 100) return;
  if (database) {
    if (!bindings.length) return;
    services.push({ name: database.name, image: fleetPostgresImage, cpuMillis: 500, memoryBytes: 512 * 1048576,
      environment: { POSTGRES_USER: 'postgres', POSTGRES_DB: 'postgres' }, volumes: [fleetPostgresVolume] });
    inputs.push({ ref: ref(database.name, 'POSTGRES_PASSWORD'), service: database.name, variable: 'POSTGRES_PASSWORD' });
  }
  return { kind: 'app_environment', scope, releaseId, appId: plan.instanceId,
    environment: environment.name, services, inputs, ...(database ? { managedPostgres: { service: database.name, bindings } } : {}) } satisfies Recipe;
}

export function fleetAppHostname(scope: Scope, appId: string, environment: string, domain: string) {
  return 'app-' + runnerDocumentDigest([scope.installationId, scope.teamId, appId, environment]).slice(7, 35) + '.' + domain;
}
