import { readInstallationServices, type InstallationService } from './railway-installation-inventory.ts';
import { configureRailwayService, configureRailwayServiceLimits, deployRailwayService, readRailwayServiceVariableNames, writeRailwayServiceVariables } from './railway-service.ts';
import { deployRailwayTemplate, type RailwayAccess, type RailwayTemplateConfig } from './railway-template.ts';

export interface RailwayInstallationScope {
  projectId: string;
  environmentId: string;
  workspaceId: string;
}

export interface RailwayInstallationChange {
  name: string;
  id: string;
  image: string;
  variables?: Record<string, string>;
  /** Used only for declared variables missing on the installed service. */
  initial?: Record<string, string | undefined>;
  limits?: { cpu: number; memoryMB: number };
  settings?: { numReplicas: number; startCommand?: string; healthcheckPath?: string };
}

export type RailwayInstallationWrite =
  | { kind: 'place'; templateId: string; template: RailwayTemplateConfig; retained?: readonly { name: string; id: string }[] }
  | { kind: 'update'; services: readonly RailwayInstallationChange[] }
  | { kind: 'observe' }
  | { kind: 'limits'; services: readonly Pick<Required<RailwayInstallationChange>, 'name' | 'id' | 'limits'>[] };

type Hooks = {
  checkpointBeforePlacement?(): Promise<void>;
  beforeWrite?: () => Promise<void>;
  progress?(name: string, state: 'WORKING' | 'READY'): Promise<void>;
  afterService?(name: string): Promise<void>;
  sleep: (milliseconds: number) => Promise<unknown>;
};

export type RailwayInstallationWriter = typeof writeRailwayInstallation;

export async function writeRailwayInstallation(access: RailwayAccess, scope: RailwayInstallationScope,
  plan: RailwayInstallationWrite, hooks: Hooks) {
  if (plan.kind === 'observe') return;
  const { projectId, environmentId, workspaceId } = scope;
  const read = () => readInstallationServices(access, projectId, environmentId);
  const inventory = await read();
  if (plan.kind === 'place') {
    const retained = plan.retained ?? [];
    const templateNames = Object.values(plan.template.services ?? {}).map(({ name }) => name);
    if (!templateNames.length || new Set(templateNames).size !== templateNames.length ||
        inventory.length !== retained.length || retained.some(({ name, id }) => !inventory.some((row) =>
          row.serviceName === name && row.serviceId === id)) ||
        templateNames.some((name) => inventory.some(({ serviceName }) => serviceName === name))) {
      throw new Error('The environment already contains services outside the reviewed placement');
    }
    if (!retained.length) {
      const { environment } = await access.transport.graphql<{
        environment: { volumeInstances: { edges: unknown[]; pageInfo: { hasNextPage: boolean } } } | null;
      }>({
        ...access, operation: 'environment.volumeInstances',
        query: 'query ($projectId: String!, $environmentId: String!) { environment(projectId: $projectId, id: $environmentId) { volumeInstances(first: 1) { edges { node { id } } pageInfo { hasNextPage } } } }',
        variables: { projectId, environmentId },
      });
      const disks = environment?.volumeInstances;
      if (!Array.isArray(disks?.edges) || disks.edges.length || disks.pageInfo.hasNextPage !== false) {
        throw new Error('The target contains retained storage or Railway did not confirm that it is empty');
      }
    }
    await hooks.beforeWrite?.();
    await hooks.checkpointBeforePlacement?.();
    await deployRailwayTemplate(access, { projectId, environmentId, workspaceId, templateId: plan.templateId, serializedConfig: plan.template })
      .catch(() => { throw new Error('Railway did not confirm submission. Resume the saved installation to check provider state.'); });
    return;
  }

  const service = (change: Pick<RailwayInstallationChange, 'name' | 'id'>, entries: InstallationService[]) => {
    const matches = entries.filter(({ serviceName }) => serviceName === change.name);
    const [row] = matches;
    if (matches.length !== 1 || row?.serviceId !== change.id) throw new Error('The installation service changed after review');
    return row;
  };
  if (new Set(plan.services.map(({ id }) => id)).size !== plan.services.length) {
    throw new Error('The installation update contains a duplicate service');
  }
  if (plan.kind === 'limits') {
    for (const change of plan.services) {
      service(change, inventory);
      await hooks.beforeWrite?.();
      await configureRailwayServiceLimits(access, { environmentId, serviceId: change.id }, change.limits);
    }
    return;
  }
  const prepared = await Promise.all(plan.services.map(async (change) => {
    service(change, inventory);
    const target = { projectId, environmentId, serviceId: change.id };
    const entries = Object.entries(change.initial ?? {});
    const present = entries.length ? await readRailwayServiceVariableNames(access, target) : [];
    const missing = entries.filter(([key]) => !present.includes(key));
    const initial = Object.fromEntries(missing.map(([key, value]) => {
      if (!value) throw new Error('Supply the required installation setting ' + key);
      return [key, value];
    }));
    return { change, target, initial, variables: change.variables ?? {} };
  }));

  // Source variables must exist before another service receives a reference to them.
  for (const field of ['initial', 'variables'] as const) {
    for (const item of prepared) {
      const { change, target } = item;
      const variables = item[field];
      if (!Object.keys(variables).length) continue;
      service(change, await read());
      await hooks.beforeWrite?.();
      await writeRailwayServiceVariables(access, target, variables)
        .catch(() => { throw new Error('Railway did not accept the scoped configuration for ' + change.name); });
    }
  }
  for (const { change } of prepared) {
    const current = service(change, await read());
    await hooks.progress?.(change.name, 'WORKING');
    const placement = { environmentId, serviceId: change.id };
    if (change.limits) {
      await hooks.beforeWrite?.();
      await configureRailwayServiceLimits(access, placement, change.limits);
    }
    if (current.source?.image !== change.image || change.settings) {
      await hooks.beforeWrite?.();
      await configureRailwayService(access, placement, { ...change.settings, source: { image: change.image } });
    }
    await hooks.beforeWrite?.();
    await deployRailwayService(access, placement);
    await waitForInstallationDeployment(read, change.id, current.latestDeployment?.id, change.image, hooks.sleep);
    await hooks.afterService?.(change.name);
    await hooks.progress?.(change.name, 'READY');
  }
}

export async function waitForInstallationDeployment(read: () => Promise<InstallationService[]>, serviceId: string,
  previous: string | undefined, image: string, sleep: Hooks['sleep']) {
  for (let attempt = 0; attempt < 84; attempt++) {
    const service = (await read()).find((row) => row.serviceId === serviceId);
    const next = service?.latestDeployment;
    if (next && next.id !== previous && service?.source?.image === image) {
      if (next.status === 'SUCCESS') return;
      if (['FAILED', 'CRASHED', 'REMOVED'].includes(next.status)) break;
    }
    await sleep(5000);
  }
  throw new Error('The new deployment could not be verified');
}
