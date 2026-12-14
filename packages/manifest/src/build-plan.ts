import { createHash } from 'node:crypto';
import { DEFAULT_STAGING_PREFIX } from './environments.ts';
import { CONTRACT_VERSION, InfraPlanSchema, type InfraPlan } from '@platfolio/contracts';
import { effectiveDomains, enabledEnvironments, serviceEnvironments } from './environments.ts';
import { applyInventory, type InventoryEntry } from './inventory.ts';
import type { Manifest } from './schema.ts';

/**
 * Translating a platform manifest into the plan a provider applies (issue #84).
 *
 * Until now nothing did this: the renderer emitted files and the tests hand-built plans in scripts, which
 * is exactly why "provisioned and deleted a database live" was true while "hosted a platform" was not. This
 * is the seam every live claim has been resting on.
 *
 * Two rules it enforces rather than assumes:
 * - a **placeholder digest is refused**. Templates ship `sha256:1111…` as documentation, and the plan schema
 *   accepts that shape happily, so only an explicit check stops a manifest's example image from becoming a
 *   tenant's broken deploy. Pinning is the release job's job.
 * - **secret values never appear**. Names and sources only; literals come from `env` alone, so the wiring a
 *   provider cannot read is never a value it has to hold.
 */
export interface InstanceConfig {
  instanceId: string;
  teamId: string;
  /** A provider selected by the caller, or an unbound placement for inspection. */
  provider?: string;
  /**
   * Real image coordinates substituted for the template's documented ones, keyed by service name. This is
   * what a release pipeline produces after building and pinning; without it a manifest cannot be deployed,
   * and that is the intended failure rather than a convenience.
   */
  images?: Record<string, { image: string; digest: string }>;
  /** Bootstrap may omit domains or request provider-generated hosts. Both are part of desired state. */
  domains?: 'omit' | 'generated' | 'generated-public';
  /** Limit an operator apply to one declared environment. */
  environment?: string;
  environments?: readonly string[];
  inventory?: readonly InventoryEntry[];
  /** Exact existing mounts selected for one environment. */
  existingVolumes?: readonly { name: string; service: string; resourceId: string }[];
  /** The public service whose hosting review reserves the managed identity inputs. */
  sharedIdentityService?: string;
}

// Template documentation values, e.g. sha256:1111... or sha2222...: a single repeated character is not what a
// registry returns. A real digest that happens to repeat one character 64 times is astronomically unlikely,
// and being strict here is the cheap side of the trade -- the alternative is deploying a placeholder.
const PLACEHOLDER = /^sha256:([0-9a-f])\1{63}$/;

export function compilePlacement(manifest: Manifest, config: Omit<InstanceConfig, 'provider'>): Omit<InfraPlan, 'provider'> {
  const platform = manifest.metadata.name;
  const enabled = enabledEnvironments(manifest);
  if (config.environment !== undefined && config.environments !== undefined) throw new Error('Specify either one environment or an environment list');
  const selected = enabled.filter((name) => config.environments
    ? config.environments.includes(name)
    : config.environment === undefined || name === config.environment);
  if (config.environments && (selected.length === 0 || selected.length !== config.environments.length)) {
    throw new Error('Selected environments must be unique and enabled by the platform');
  }
  if (config.environment !== undefined && selected.length === 0) {
    throw new Error(`Environment "${config.environment}" is not enabled`);
  }
  const database = manifest.spec.resources?.database;
  const databaseKind = database?.kind;
  if (databaseKind === 'mongo') throw new Error('MongoDB is unavailable as a managed database in the hosting contract');
  const storage = manifest.spec.resources?.storage;
  const declaredVolumes = manifest.spec.resources?.volumes ?? [];
  const bindings = config.existingVolumes ?? [];
  if (bindings.length && (config.environment === undefined || selected.length !== 1 ||
    new Set(bindings.map(({ resourceId }) => resourceId)).size !== bindings.length ||
    new Set(bindings.map(({ name, service }) => service + '/' + name)).size !== bindings.length ||
    bindings.some((binding) => !declaredVolumes.some((volume) => volume.name === binding.name && volume.service === binding.service)))) {
    throw new Error('Each selected volume must name a different declared mount in the chosen environment');
  }
  const stagingPrefix = manifest.spec.dns?.stagingPrefix ?? DEFAULT_STAGING_PREFIX;
  const verificationName = `${platform}-verify`;

  const environments = selected.map((envName) => {
    const environmentManifest = config.inventory
      ? applyInventory(manifest, config.inventory.filter((entry) => !entry.environments || entry.environments.includes(envName)))
      : manifest;
    const services = Object.entries(environmentManifest.spec.services)
      .filter(([, svc]) => serviceEnvironments(svc, enabled).includes(envName))
      .map(([name, svc]) => {
        const image = config.images?.[name];
        const digest = image?.digest ?? svc.digest;
        if (PLACEHOLDER.test(digest)) {
          throw new Error(`service "${name}" has a placeholder digest (${digest.slice(0, 18)}…); pin it via the release pipeline before building a plan (issue #84)`);
        }
        if (svc.port === undefined && (svc.public || svc.healthPath || svc.domains.length)) {
          throw new Error(`An HTTPS route or HTTP health check needs a container port for service "${name}"`);
        }
        const limits = svc.limits ?? { cpu: 1, memoryMB: 512 };
        return {
          name,
          image: image?.image ?? svc.image,
          digest,
          ...(svc.start ? { command: svc.start } : {}),
          ...(svc.preDeploy ? { preDeployCommand: svc.preDeploy } : {}),
          ...(svc.bundledPostgres ? { bundledPostgres: svc.bundledPostgres } : {}),
          ...(config.sharedIdentityService === name ? { sharedIdentity: true as const } : {}),
          ...(svc.port !== undefined ? { port: svc.port, healthPath: svc.healthPath ?? '/' } : {}),
          // Staging is a duplicate that sleeps by default (D23): one replica, never the production count.
          replicas: envName === 'production' ? svc.replicas : 1,
          limits,
          // Base values first, then this environment's overrides (D56). Applied here, in the one place that
          // knows which environment it is building, so no consumer has to re-derive an effective value.
          env: Object.entries({ ...svc.env, ...(svc.environmentValues?.[envName] ?? {}) })
            .map(([key, value]) => ({ name: key, literal: value })),
          secrets: svc.secrets.map((s) => ({ name: s.name, source: s.source })),
          references: svc.references ?? [],
        };
      });

    const postgresServices = new Set(services.flatMap(({ bundledPostgres }) => bundledPostgres ? [bundledPostgres.service] : []));
    for (const service of services) {
      if (!postgresServices.has(service.name)) continue;
      service.port ??= 5432;
      delete service.healthPath;
    }
    const placedNames = new Set(services.map((s) => s.name));
    if (bindings.some(({ service }) => !placedNames.has(service))) throw new Error('Selected volume service must be placed in the chosen environment');
    const domains = config.domains === 'omit' ? [] : services.flatMap((s) => {
      const svc = manifest.spec.services[s.name]!;
      const port = s.port;
      if (port === undefined) return [];
      if (config.domains === 'generated' || (config.domains === 'generated-public' && svc.public)) {
        return [{ host: `${s.name}.generated.invalid`, service: s.name, port, verificationName: `${s.name}-verify` }];
      }
      if (!svc.public) return [];
      // Declared per-environment hosts (D68) win; absent them this is the old derivation exactly -- production
      // hosts verbatim, every other environment through `stagingHost()`. `effectiveDomains` is the one home for
      // that precedence, shared with `validateManifest`, so the plan and the validator never disagree.
      return effectiveDomains(svc, envName, stagingPrefix).map((host) => ({
        host,
        service: s.name,
        port,
        verificationName,
      }));
    });

    return {
      name: envName,
      services,
      domains,
      // Declared in EVERY environment that places the service, because each environment gets its own database
      // and the provider provisions it there (D57). This used to be justified the other way round -- "the
      // provider provisions one and the duplicate receives it" -- and what the duplicate received was
      // production's connection string, which is why staging could not reach a database it appeared to have.
      databases: database && databaseKind && placedNames.size ? [{ name: database.name, kind: databaseKind }] : [],
      buckets: storage && placedNames.size ? [{ name: storage.name, ...(storage.region ? { region: storage.region } : {}) }] : [],
      volumes: declaredVolumes
        .filter((v) => placedNames.has(v.service))
        .map((volume) => {
          const { name, service, mountPath, sizeGB, retention } = volume;
          const selected = bindings.find((binding) => binding.name === name && binding.service === service);
          return { name, service, mountPath, ...(selected ? { existingVolumeId: selected.resourceId } : {}),
            ...(sizeGB ? { sizeMB: sizeGB * 1024 } : {}), ...(retention ? { retention } : {}) };
        }),
    };
  });

  return {
    instanceId: config.instanceId,
    teamId: config.teamId,
    // D59: the version a plan carries is the derived one, not a number this builder maintains.
    contract: CONTRACT_VERSION,
    // Hash of the rendered desired state, so a re-apply of an unchanged manifest is idempotent.
    planHash: createHash('sha256').update(JSON.stringify({ platform, version: manifest.metadata.version, environments })).digest('hex'),
    manifestRef: { template: platform, version: manifest.metadata.version },
    environments,
  };
}

export function buildPlan(manifest: Manifest, { provider, ...config }: InstanceConfig): InfraPlan {
  return InfraPlanSchema.parse({ ...compilePlacement(manifest, config), provider: provider ?? 'unbound' });
}
