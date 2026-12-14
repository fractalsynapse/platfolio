import { createHash } from 'node:crypto';
import { z } from 'zod';
import { customerInstallationNames, spokeRegistryBackendName } from './customer-installation-services.ts';
import type { InstallationRemovalInventory, InstallationTarget, InstallationEnvironment } from './installation-provider.ts';
import type { RailwayAccess } from './railway-template.ts';
import { retireRailwayServiceVariable } from './railway-service.ts';

const text = z.string().min(1).max(600);
const named = z.object({ id: text, name: text });
const nodes = <T extends z.ZodType>(node: T) => z.object({
  edges: z.array(z.object({ node })), pageInfo: z.object({ hasNextPage: z.literal(false) }),
});
const projectInventory = z.object({ project: named.extend({
  workspaceId: text, description: text, environments: nodes(named), services: nodes(named),
  volumes: nodes(named), buckets: nodes(named),
}) });

export type InstallationService = {
  serviceId: string;
  serviceName: string;
  source: { image?: string } | null;
  activeDeployments: { status: string }[];
  latestDeployment?: { id: string; status: string };
  domains: { serviceDomains: { id?: string; domain: string; targetPort?: number; syncStatus?: string }[]; customDomains: { id: string; domain?: string; targetPort?: number }[] };
};

export const installationRegistryImage = /^(?:docker\.io\/library\/)?registry:3@sha256:[a-f0-9]{64}$/;

export function installationWorkloadsReady(expected: { name: string; image?: string | undefined; id?: string }[],
  observed: { name: string; image?: string | undefined; id: string; ready: boolean }[]) {
  return expected.every((workload) => {
    const matches = observed.filter(({ name }) => name === workload.name);
    const [running] = matches;
    return matches.length === 1 && running?.ready &&
      (workload.image === undefined || workload.image === running.image) &&
      (workload.id === undefined || workload.id === running.id);
  });
}

export function isSpokeSupportWorker(service: InstallationService, environment: InstallationEnvironment, apiImage: string | undefined) {
  if (service.serviceName !== `support-worker-${environment}` ||
      service.domains.serviceDomains.length || service.domains.customDomains.length) return false;
  const repository = apiImage?.match(/^(.+?)(?::[^/:@]+)?@sha256:[a-f0-9]{64}$/)?.[1];
  const workerRepository = service.source?.image?.match(/^(.+):support-sha-[a-f0-9]{40}@sha256:[a-f0-9]{64}$/)?.[1];
  return Boolean(repository && workerRepository === repository);
}

export async function readInstallationServices(access: RailwayAccess, projectId: string, environmentId: string): Promise<InstallationService[]> {
  type Instances = { edges: { node: InstallationService }[]; pageInfo: { hasNextPage: boolean } };
  const { environment: observed } = await access.transport.graphql<{ environment: { serviceInstances: Instances } }>({
    ...access, operation: 'installationServices',
    query: 'query ($projectId: String!, $environmentId: String!) { environment(projectId: $projectId, id: $environmentId) { serviceInstances(first: 100) { edges { node { serviceId serviceName source { image } latestDeployment { id status } activeDeployments { status } domains { serviceDomains { id domain targetPort syncStatus } customDomains { id domain targetPort } } } } pageInfo { hasNextPage } } } }',
    variables: { projectId, environmentId },
  });
  if (!Array.isArray(observed?.serviceInstances?.edges) || observed.serviceInstances.pageInfo?.hasNextPage !== false) {
    throw new Error('The full installation service inventory could not be verified');
  }
  return observed.serviceInstances.edges.map(({ node }) => node);
}

export async function retireInstallationSiteDatabaseReference(access: RailwayAccess, target: {
  projectId: string; environmentId: string; siteName: string; siteImage: string; siteId?: string;
}, beforeWrite?: () => Promise<void>) {
  const { projectId, environmentId, siteName, siteImage, siteId } = target;
  const sites = (await readInstallationServices(access, projectId, environmentId)).filter(({ serviceName }) => serviceName === siteName);
  const [site] = sites;
  if (sites.length !== 1 || !site?.serviceId || (siteId && site.serviceId !== siteId) ||
      site.source?.image !== siteImage || site.latestDeployment?.status !== 'SUCCESS') {
    throw new Error('Railway did not return the running site for this deployment');
  }
  await retireRailwayServiceVariable(access, { projectId, environmentId, serviceId: site.serviceId }, 'PLATFOLIO_DB_URL', beforeWrite);
}

export async function readInstallationRemovalInventory(access: RailwayAccess, target: InstallationTarget): Promise<InstallationRemovalInventory> {
  const result = projectInventory.safeParse(await access.transport.graphql({
    ...access, operation: 'installation removal inventory',
    query: 'query ($projectId: String!) { project(id: $projectId) { id name workspaceId description environments(first: 100) { edges { node { id name } } pageInfo { hasNextPage } } services(first: 100) { edges { node { id name } } pageInfo { hasNextPage } } volumes(first: 100) { edges { node { id name } } pageInfo { hasNextPage } } buckets(first: 100) { edges { node { id name } } pageInfo { hasNextPage } } } }',
    variables: { projectId: target.projectId },
  }));
  if (!result.success) throw new Error('The full installation removal inventory could not be verified');
  const { project } = result.data;
  if (project.id !== target.projectId || project.workspaceId !== target.workspaceId || project.name !== target.name ||
      project.description !== `Platfolio installation ${target.id}`) throw new Error('The original project could not be verified');
  const environments = project.environments.edges.map(({ node }) => node);
  if (environments.length !== target.requested.length || new Set(environments.map(({ id }) => id)).size !== environments.length ||
      target.requested.some((environment) => environments.filter(({ name }) => name === environment).length !== 1)) {
    throw new Error('The project contains an unexpected environment');
  }
  if (project.buckets.edges.length) throw new Error('The project contains object storage outside the installation layout');

  const inventory = await Promise.all(environments.sort((a, b) => a.id.localeCompare(b.id)).map(async (placement) => {
    const environment = placement.name as InstallationEnvironment;
    const names = customerInstallationNames(environment);
    const expected = Object.values(names);
    const services = await readInstallationServices(access, project.id, placement.id);
    const apiImage = services.find(({ serviceName }) => serviceName === names.api)?.source?.image;
    if (expected.some((name) => services.filter(({ serviceName }) => serviceName === name).length !== 1) ||
        services.some((service) => !service.serviceId || !/@sha256:[a-f0-9]{64}$/.test(service.source?.image ?? '') ||
          !expected.includes(service.serviceName) && !isSpokeSupportWorker(service, environment, apiImage) ||
          service.serviceName === spokeRegistryBackendName(environment) && !installationRegistryImage.test(service.source?.image ?? ''))) {
      throw new Error('The project contains an unexpected service or image');
    }
    return { placement, services: services.sort((a, b) => a.serviceId.localeCompare(b.serviceId)) };
  }));
  const placed = inventory.flatMap(({ services }) => services);
  const projectServices = project.services.edges.map(({ node }) => node);
  if (placed.length !== projectServices.length || new Set(projectServices.map(({ id }) => id)).size !== projectServices.length ||
      projectServices.some(({ id, name }) => placed.filter(({ serviceId, serviceName }) => serviceId === id && serviceName === name).length !== 1)) {
    throw new Error('The project contains an unmanaged service');
  }
  const volumes = project.volumes.edges.map(({ node }) => node).sort((a, b) => a.id.localeCompare(b.id));
  if (new Set(volumes.map(({ id }) => id)).size !== volumes.length) throw new Error('The full volume inventory could not be verified');
  const domains = placed.flatMap(({ domains }) => [...domains.serviceDomains.map(({ domain }) => domain),
    ...domains.customDomains.flatMap(({ domain }) => domain ? [domain] : [])]).sort();
  const scope = inventory.map(({ placement, services }) => [placement.id, placement.name,
    services.map(({ serviceId, serviceName, source, latestDeployment, domains }) => [serviceId, serviceName, source?.image, latestDeployment?.id,
      [...domains.serviceDomains].sort((a, b) => a.domain.localeCompare(b.domain)).map(({ domain, targetPort }) => [domain, targetPort]),
      [...domains.customDomains].sort((a, b) => a.id.localeCompare(b.id)).map(({ id, domain, targetPort }) => [id, domain, targetPort]),
    ]),
  ]);
  const binding = [target.id, target.projectId, target.workspaceId, target.name, [...target.requested].sort(), scope, volumes];
  const digest = 'sha256:' + createHash('sha256').update(JSON.stringify(binding)).digest('hex');
  return { digest, services: placed.map(({ serviceName }) => serviceName).sort(), volumes: volumes.map(({ name }) => name).sort(), domains };
}
