import { customerInstallationNames, installationReadiness, privateInstallationRole, spokeRegistryPort } from './customer-installation-services.ts';
import type { InstallationEnvironment } from './installation-provider.ts';
import { installationPublicChecks } from './installation-runtime.ts';
import { customHostname } from './railway-domains.ts';
import { workspaceSignInReady } from './railway-installation-addresses.ts';
import { installationWorkloadsReady, isSpokeSupportWorker, readInstallationServices } from './railway-installation-inventory.ts';
import type { RailwayAccess } from './railway-template.ts';

export async function readyInstallationOrigin(access: RailwayAccess, projectId: string, environmentId: string, environment: InstallationEnvironment,
  expected: readonly { name: string; source: { image: string } }[], request: typeof fetch, sleep: (ms: number) => Promise<unknown>,
  revision: string, retainedDatabase?: { serviceId: string; image: string }, verifySignIn = false) {
  const names = customerInstallationNames(environment);
  const workloads = expected.map(({ name, source }) => name === names.database && retainedDatabase
    ? { name, image: retainedDatabase.image, id: retainedDatabase.serviceId } : { name, image: source?.image });
  const apiImage = expected.find(({ name }) => name === names.api)?.source?.image;
  for (let attempt = 0; attempt < 84; attempt++) {
    const entries = await readInstallationServices(access, projectId, environmentId);
    const supportWorker = retainedDatabase && entries.find((entry) => isSpokeSupportWorker(entry, environment, apiImage));
    if (entries.some((entry) => entry !== supportWorker && !expected.some(({ name }) => entry.serviceName === name))) {
      throw new Error('Unexpected service in the installation environment');
    }
    if (installationWorkloadsReady(workloads, entries.map((row) => ({ name: row.serviceName, id: row.serviceId,
      image: row.source?.image, ready: row.activeDeployments.some(({ status }) => status === 'SUCCESS') })))) {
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
        const checks = installationPublicChecks({ origins, revision, role: privateInstallationRole.value, identityAliases }, request, 5000);
        const verified = (await Promise.all(checks.map(({ read }) => read()))).every(Boolean);
        if (verified && (!verifySignIn || await workspaceSignInReady(site, identity, request))) return origins;
      }
    }
    await sleep(5000);
  }
  throw new Error('The new environment did not become ready');
}
