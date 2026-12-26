import type { ApplyResult, InfraPlan, ServicePlan } from '../../contracts/src/infra.ts';
import type { InstallationDeploymentProviderFactory, InstallationReconciler } from '../../contracts/src/installation-deployment.ts';
import { CONTRACT_VERSION } from '../../contracts/src/infra.ts';
import { customHostname, railwayServiceDomains, readRailwayCustomDomain } from '../../contracts/src/railway-domains.ts';
import { readInstallationServices, type InstallationService } from '../../contracts/src/railway-installation-inventory.ts';
import { writeRailwayInstallation, type RailwayInstallationWriter, type RailwayInstallationScope,
  type RailwayInstallationWrite } from '../../contracts/src/railway-installation-write.ts';
import { listRailwayProjects, updateRailwayProjectDescription } from '../../contracts/src/railway-project.ts';
import { physicalServiceName } from '../../contracts/src/railway-provider.ts';
import { readRailwayTemplate, railwayPostgresTemplate, type RailwayAccess } from '../../contracts/src/railway-template.ts';
import { railwayTemplateService, templateResourceId, templateVariables, templateReference } from '../../contracts/src/railway-template-service.ts';

type BoundHub = RailwayInstallationScope & { environment: 'staging' | 'production'; projectName: string };
type Environment = InfraPlan['environments'][number];
type Seed = (input: { service: string; name: string }) => string | undefined;
type Reference = { sourceService: string; targetService: string; name: string };
type Options = {
  initialSecret: Seed;
  secretReferences: readonly Reference[];
  templateCode?: string | undefined;
  databaseTemplate(): Promise<Record<string, unknown> & { source: { image: string } }>;
  sleep: (milliseconds: number) => Promise<unknown>;
  reportDomains: (domains: ApplyResult['domains']) => void;
  verifyPublic?: () => Promise<void>;
};

export function railwayHubDeploymentProvider(access: RailwayAccess, scope: BoundHub, options: Options,
  railwayWriter = writeRailwayInstallation): InstallationDeploymentProviderFactory {
  return (reconciler) => ({
    id: 'railway', contract: CONTRACT_VERSION,
    async deployHub(plan, revision) {
      const observed = await deployHubInstallation({ reconciler, railwayWriter }, access, scope, plan, revision, options);
      return observed.map(({ serviceName: name, serviceId: id, source }) => ({ name, id, image: source?.image }));
    },
  });
}

function projectService(placement: Environment, spec: ServicePlan, options: Options) {
  const name = physicalServiceName(spec.name, placement.name);
  const qualify = (logical: string) => physicalServiceName(logical, placement.name);
  const references = [
    ...(spec.references ?? []).map((entry) => [entry.variable, templateReference(qualify(entry.database), entry.output ?? 'DATABASE_URL')]),
    ...options.secretReferences.filter(({ targetService }) => targetService === spec.name)
      .map((entry) => [entry.name, templateReference(qualify(entry.sourceService), entry.name)]),
  ];
  const initial = Object.fromEntries(spec.secrets.filter(({ name }) => !references.some(([variable]) => variable === name))
    .map(({ name }) => [name, options.initialSecret({ service: spec.name, name })]));
  const variables = Object.fromEntries([
    ...spec.env.flatMap(({ name, literal }) => literal === undefined ? [] : [[name, literal]]), ...references,
  ]) as Record<string, string>;
  const mounts = (placement.volumes ?? []).filter(({ service }) => service === spec.name);
  if (mounts.length > 1 || mounts.some(({ existingVolumeId, sizeMB }) => existingVolumeId || sizeMB) ||
      spec.preDeployCommand || spec.bundledPostgres || spec.replicas !== 1) {
    throw new Error('The hub template requires one replica and supports one new disk per service.');
  }
  const image = spec.image + '@' + spec.digest;
  return { name, image, variables, initial, limits: spec.limits, mount: mounts[0]?.mountPath,
    settings: { numReplicas: spec.replicas, ...(spec.command ? { startCommand: spec.command } : {}),
      ...(spec.healthPath ? { healthcheckPath: spec.healthPath } : {}) } };
}

async function hubTemplate(access: RailwayAccess, placement: Environment, services: ReturnType<typeof projectService>[], options: Options, existing?: InstallationService[]) {
  const templateCode = options.templateCode ?? railwayPostgresTemplate;
  const template = await readRailwayTemplate(access, templateCode);
  if (!template?.id) throw new Error('Railway did not return a template for this installation');
  const databaseName = physicalServiceName(placement.databases[0]!.name, placement.name);
  const selectedDatabase = existing?.length ? undefined : await options.databaseTemplate();
  const database = selectedDatabase ? [[templateResourceId(databaseName), { ...selectedDatabase, name: databaseName }]] as const : [];
  const databaseDigest = selectedDatabase?.source.image.match(/@(sha256:[a-f0-9]{64})$/)?.[1];
  if (selectedDatabase && !databaseDigest) throw new Error('The managed PostgreSQL template must be pinned');

  const workloads = services.map(({ name, image, variables, initial, mount, settings }) => {
    for (const [key, value] of Object.entries(initial)) {
      if (!value) throw new Error('Supply the required installation setting ' + key);
    }
    const spec = railwayTemplateService(name, image, templateVariables({ ...initial, ...variables } as Record<string, string>),
      { start: settings.startCommand, health: settings.healthcheckPath, volume: mount });
    return [templateResourceId(name), spec] as const;
  });
  return { kind: 'place' as const, templateId: template.id, databaseDigest,
    template: { services: Object.fromEntries([...database, ...workloads]) },
    ...(existing ? { retained: existing.map(({ serviceName: name, serviceId: id }) => ({ name, id })) } : {}),
  };
}

async function hubProject(access: RailwayAccess, scope: BoundHub) {
  const project = (await listRailwayProjects(access, scope.workspaceId)).find(({ id }) => id === scope.projectId);
  const environments = project?.environments.edges.map(({ node }) => node) ?? [];
  const target = environments.filter(({ id, name }) => id === scope.environmentId || name === scope.environment);
  if (project?.workspaceId !== scope.workspaceId || project.name !== scope.projectName ||
      target.length !== 1 || target[0]?.id !== scope.environmentId || target[0]?.name !== scope.environment) {
    throw new Error('The approved Railway hub target changed');
  }
  return project;
}

async function writeHubCheckpoint(access: RailwayAccess, scope: BoundHub, state: string) {
  const project = await hubProject(access, scope);
  const prefix = 'platfolio:installation-' + scope.environment + '=';
  const entries = (project.description ?? '').split(' ').filter((entry) => entry && !entry.startsWith(prefix));
  const description = [...entries, prefix + state].join(' ');
  await updateRailwayProjectDescription(access, scope.projectId, description);
}

async function hubDomains(access: RailwayAccess, scope: BoundHub, placement: Environment, inventory: InstallationService[]) {
  const records: ApplyResult['domains'] = [];
  for (const { service, host, port } of placement.domains) {
    if (customHostname(host) !== host) throw new Error('Use a custom hostname for the hub');
    const name = physicalServiceName(service, placement.name);
    const row = inventory.find(({ serviceName }) => serviceName === name);
    if (!row) throw new Error('Railway did not place the public service ' + name);
    const domains = railwayServiceDomains(access, { projectId: scope.projectId, environmentId: scope.environmentId, serviceId: row.serviceId }, 'app');
    const result = await domains.attach(host, port, async () => { await hubProject(access, scope); });
    if (result.outcome !== 'attached') throw new Error('Railway could not attach ' + host);
    records.push({ ...readRailwayCustomDomain(result.domain), targetService: name });
  }
  return records;
}

export async function deployHubInstallation(plugin: { reconciler: InstallationReconciler; railwayWriter: RailwayInstallationWriter }, access: RailwayAccess,
  scope: BoundHub, plan: InfraPlan, revision: string, options: Options) {
  const [placement] = plan.environments;
  if (plan.environments.length !== 1 || placement?.name !== scope.environment || placement.databases.length !== 1 ||
      placement.databases[0]?.kind !== 'postgres' || placement.buckets.length) {
    throw new Error('Select one hub environment with its own managed PostgreSQL service');
  }
  const project = await hubProject(access, scope);
  const read = () => readInstallationServices(access, scope.projectId, scope.environmentId);
  const inventory = await read();
  const database = physicalServiceName(placement.databases[0].name, scope.environment);
  const services = placement.services.map((spec) => projectService(placement, spec, options));
  const expected = new Set([...services.map(({ name }) => name), database]);
  const covered = (rows: InstallationService[]) => [...expected].every((name) => rows.filter(({ serviceName }) => serviceName === name).length === 1);
  const ready = (row: InstallationService) => row.latestDeployment?.status === 'SUCCESS' &&
    row.activeDeployments.some(({ status }) => status === 'SUCCESS');
  const checkpoint = (project.description ?? '').split(' ').find((entry) => entry.startsWith('platfolio:installation-' + scope.environment + '='))
    ?.split('=')[1];
  const [status, pendingDigest, pendingDatabase, pendingMode] = checkpoint?.split('-') ?? [];
  const placing = status === 'placing';
  if (placing && pendingDigest !== plan.planHash) throw new Error('Resume the original hub template placement first');
  let databaseDigest = pendingDatabase && pendingDatabase !== 'none' ? 'sha256:' + pendingDatabase : undefined;
  let adding = placing && pendingMode === 'add';
  const current = new Map(inventory.map((row) => [row.serviceName, row]));
  const verifying = 'verifying-' + plan.planHash;
  const unchanged = checkpoint === 'applied-' + plan.planHash && covered(inventory) &&
    services.every(({ name, image }) => current.get(name)?.source?.image === image);
  const observeOnly = unchanged || checkpoint === verifying;
  const update = (rows: InstallationService[]): RailwayInstallationWrite => ({
    kind: 'update',
    services: services.map((service) => ({ ...service, id: rows.find(({ serviceName }) => serviceName === service.name)!.serviceId })),
  });
  let write: RailwayInstallationWrite = { kind: 'observe' };
  if (!observeOnly && !placing && (!inventory.length || !covered(inventory))) {
    const core = [database, ...['api', 'site', 'identity', 'openbao'].map((name) => physicalServiceName(name, scope.environment))];
    if (inventory.length && core.some((name) => !current.has(name))) {
      throw new Error('The installed hub is missing a foundational service. Check its saved database and storage before retrying.');
    }
    const proposed = await hubTemplate(access, placement, services.filter(({ name }) => !current.has(name)), options, inventory);
    databaseDigest = proposed.databaseDigest;
    adding = inventory.length > 0;
    write = proposed;
  } else if (!observeOnly && !placing) write = update(inventory);
  databaseDigest ??= current.get(database)?.source?.image?.match(/@(sha256:[a-f0-9]{64})$/)?.[1];
  const placingCheckpoint = ['placing', plan.planHash, databaseDigest?.slice(7) ?? 'none', ...(adding ? ['add'] : [])].join('-');
  const hooks = { sleep: options.sleep, beforeWrite: async () => { await hubProject(access, scope); } };
  const verified = await plugin.reconciler.run({ projectId: scope.projectId, environment: scope.environment, revision,
    recipeDigest: plan.planHash,
    workloads: [...services.map(({ name, image }) => ({ name, image, id: current.get(name)?.serviceId })),
      { name: database, id: current.get(database)?.serviceId, digest: databaseDigest }],
  }, {
    async apply() {
      if (!observeOnly) {
        await plugin.railwayWriter(access, scope, write, {
          ...hooks,
          checkpointBeforePlacement: () => writeHubCheckpoint(access, scope, placingCheckpoint),
        });
        const needsPlacementRead = placing || write.kind === 'place';
        if (needsPlacementRead) {
          let state = await read();
          for (let attempt = 0; attempt < 84 && !covered(state); attempt++) {
            await options.sleep(5000);
            state = await read();
          }
          if (!covered(state)) throw new Error('Railway has not confirmed the saved hub template placement');
          if (adding || services.some(({ name, image }) => !state.some((row) => row.serviceName === name && row.source?.image === image))) {
            await plugin.railwayWriter(access, scope, update(state), hooks);
          } else {
            await plugin.railwayWriter(access, scope, { kind: 'limits', services: services.map(({ name, limits }) => ({
              name, limits, id: state.find(({ serviceName }) => serviceName === name)!.serviceId,
            })) }, hooks);
          }
        }
        // Railway has accepted the plan. Save it before fallible DNS and public checks.
        await writeHubCheckpoint(access, scope, verifying);
      }
      options.reportDomains(await hubDomains(access, scope, placement, await read()));
    },
    retry: { attempts: 84, wait: () => options.sleep(5000) },
    async read() {
      const state = await read();
      return { projectId: scope.projectId, state, workloads: state.map((row) => ({ name: row.serviceName,
        image: row.source?.image, id: row.serviceId, ready: ready(row) })) };
    },
    async verify(state) {
      await options.verifyPublic?.();
      return state;
    },
  });
  if (!unchanged) await writeHubCheckpoint(access, scope, 'applied-' + plan.planHash);
  return verified;
}
