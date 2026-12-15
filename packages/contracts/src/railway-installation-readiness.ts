import { customerInstallationNames, installationReadiness, spokeRegistryPort } from './customer-installation-services.ts';
import type { InstallationEnvironment } from './installation-provider.ts';
import { installationPublicChecks } from './installation-runtime.ts';
import { customHostname } from './railway-domains.ts';
import { workspaceSignInReady } from './railway-installation-addresses.ts';
import { isSpokeSupportWorker, readInstallationServices } from './railway-installation-inventory.ts';
import type { RailwayAccess } from './railway-template.ts';
import { installationDeploymentPlan, type InstallationDeploymentPlan, type InstallationReconciler } from './installation-deployment.ts';

type InstalledDatabase = { serviceId: string; image: string };

export function planRailwayInstallation(environment: InstallationEnvironment, revision: string, recipeDigest: string,
  services: readonly { name: string; source: { image: string } }[], installed?: {
    services: ReadonlyMap<string, string>; database: InstalledDatabase;
  }) {
  const { database } = customerInstallationNames(environment);
  const workloads = services.map(({ name, source }) => name === database && installed
    ? { name, image: installed.database.image, id: installed.database.serviceId }
    : { name, image: source.image, id: installed?.services.get(name) });
  return installationDeploymentPlan.parse({ environment, revision, recipeDigest, workloads });
}

export async function reconcileRailwayInstallation(reconciler: InstallationReconciler, access: RailwayAccess,
  target: { projectId: string; environmentId: string }, plan: InstallationDeploymentPlan,
  request: typeof fetch, sleep: (ms: number) => Promise<unknown>, options: {
    apply?: () => Promise<void>;
    update?: boolean;
    verifySignIn?: boolean;
    profileDigest?: string;
    releaseTag?: string;
  } = {}) {
  const { projectId, environmentId } = target;
  const { environment, workloads } = plan;
  const { apply, update, verifySignIn, profileDigest, releaseTag } = options;
  const names = customerInstallationNames(environment);
  const apiImage = workloads.find(({ name }) => name === names.api)?.image;
  return reconciler.run({ ...plan, projectId }, {
    ...(apply ? { apply } : {}),
    retry: { attempts: 84, wait: () => sleep(5000) },
    async read() {
      const entries = await readInstallationServices(access, projectId, environmentId);
      const supportWorker = update && entries.find((entry) => isSpokeSupportWorker(entry, environment, apiImage));
      if (entries.some((entry) => entry !== supportWorker && !workloads.some(({ name }) => entry.serviceName === name))) {
        throw new Error('Unexpected service in the installation environment');
      }
      return { projectId, state: entries, workloads: entries.map((row) => ({ name: row.serviceName, id: row.serviceId,
        image: row.source?.image, ready: row.activeDeployments.some(({ status }) => status === 'SUCCESS') })) };
    },
    async verify(entries, plan) {
      const privateServices = entries.filter(({ serviceName }) => !Object.keys(installationReadiness).some((role) => names[role as keyof typeof installationReadiness] === serviceName));
      await Promise.all(privateServices.map(async ({ serviceId, serviceName, domains }) => {
        const { tcpProxies } = await access.transport.graphql<{ tcpProxies: { id: string }[] }>({
          ...access, operation: 'installationTcpIngress',
          query: 'query ($environmentId: String!, $serviceId: String!) { tcpProxies(environmentId: $environmentId, serviceId: $serviceId) { id } }',
          variables: { environmentId, serviceId },
        });
        const publicRoutes = [...domains.serviceDomains, ...domains.customDomains];
        const registryOnly = domains.serviceDomains.length === 1 && domains.customDomains.length <= 1 &&
          domains.customDomains.every(({ targetPort }) => targetPort === spokeRegistryPort) &&
          domains.serviceDomains[0]?.targetPort === spokeRegistryPort;
        if (tcpProxies.length || (publicRoutes.length && (serviceName !== names.worker || !registryOnly))) {
          throw new Error('A private installation service has unexpected public ingress');
        }
      }));
      const find = (name: string) => entries.find(({ serviceName }) => serviceName === name);
      const providerOrigin = (entry: ReturnType<typeof find>) => {
        const domain = entry?.domains.serviceDomains[0]?.domain;
        return domain && /^[a-z0-9-]+\.up\.railway\.app$/.test(domain) ? 'https://' + domain : undefined;
      };
      const identityService = find(names.identity);
      const site = providerOrigin(find(names.site));
      const api = providerOrigin(find(names.api));
      const identity = providerOrigin(identityService);
      const registry = providerOrigin(find(names.worker));
      if (site && api && identity && registry) {
        const origins = { site, api, identity, registry };
        const identityAliases = identityService?.domains.customDomains.flatMap(({ domain }) =>
          domain && customHostname(domain) === domain ? ['https://' + domain] : []) ?? [];
        const checks = installationPublicChecks({ origins, revision: plan.revision, role: 'private', identityAliases,
          ...(profileDigest ? { profileDigest } : {}), ...(releaseTag ? { releaseTag } : {}) }, request, 5000);
        const verified = (await Promise.all(checks.map(({ read }) => read()))).every(Boolean);
        if (verified && (!verifySignIn || await workspaceSignInReady(site, identity, request))) return origins;
      }
    },
  });
}
