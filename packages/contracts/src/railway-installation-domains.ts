import type { InstallationDomainCommand, InstallationDomainTarget, InstallationPublicService } from './installation-provider.ts';
import type { InstallationService } from './railway-installation-inventory.ts';
import { customerInstallationNames, spokeRegistryPort } from './customer-installation-services.ts';
import { customHostname, railwayServiceDomains, readRailwayCustomDomain } from './railway-domains.ts';
import type { RailwayAccess } from './railway-template.ts';
import { readInstallationServices } from './railway-installation-inventory.ts';
import { setWorkspaceRuntimeAddress, type verifyRuntimeAddress, type WorkspaceDeploymentWait } from './railway-workspace-address-change.ts';

export async function workspaceServiceDomains(access: RailwayAccess, target: InstallationDomainTarget, environmentId: string,
  placement: InstallationService[], command: InstallationDomainCommand, beforeWrite: () => Promise<void>,
  sleep: (ms: number) => Promise<unknown>, waitForServiceDeployment: WorkspaceDeploymentWait, verify?: typeof verifyRuntimeAddress) {
  const service: InstallationPublicService = command.service ?? 'site';
  const names = customerInstallationNames('production');
  const physical = service === 'registry' ? 'worker' : service;
  const matches = placement.filter(({ serviceName }) => serviceName === names[physical]);
  const binding = matches[0];
  const routes = binding?.domains.serviceDomains;
  const route = routes?.[0];
  if (!binding || matches.length !== 1 || routes?.length !== 1 || !route ||
      !/^[a-z0-9-]+\.up\.railway\.app$/.test(route.domain) ||
      (service === 'site' && `https://${route.domain}` !== target.siteOrigin) ||
      (service === 'registry' && route.targetPort !== spokeRegistryPort)) {
    throw new Error('The original public service could not be verified');
  }
  const domains = railwayServiceDomains(access, { projectId: target.projectId, environmentId, serviceId: binding.serviceId }, 'workspace');
  if (command.action !== 'list' && customHostname(command.hostname) !== command.hostname) throw new Error('The custom hostname is invalid');
  if (command.action === 'attach') {
    const port = route.targetPort;
    if (!port || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('The original service port is unknown');
    const attached = await domains.list();
    if (attached.some(({ domain }) => domain !== command.hostname)) throw new Error('This service already has a custom hostname');
    const result = await domains.attach(command.hostname, port, beforeWrite);
    if (result.outcome !== 'attached') throw new Error('Railway could not attach the reviewed hostname');
  }
  if (command.action === 'activate' || command.action === 'detach' && (command.restoreProviderOrigin || command.revokeIdentity)) {
    const attached = await domains.list();
    const current = attached.find(({ domain, id }) => domain === command.hostname && id === command.domainId);
    if (!current && attached.length) throw new Error('The hostname attachment changed after review');
    if (command.action === 'activate') {
      const evidence = current && readRailwayCustomDomain(current);
      if (evidence?.dnsStatus !== 'verified' || evidence.certificateStatus !== 'issued') {
        throw new Error('Railway has not verified ownership and HTTPS for this domain');
      }
    }
    const providerOrigin = `https://${route.domain}`;
    const customOrigin = `https://${command.hostname}`;
    const activating = command.action === 'activate';
    const inventory = Object.fromEntries(Object.entries(names).flatMap(([role, serviceName]) => {
      const matched = placement.filter((entry) => entry.serviceName === serviceName);
      return matched.length === 1 ? [[role, matched[0]!]] : [];
    }));
    await setWorkspaceRuntimeAddress({
      access, projectId: target.projectId, environmentId, service, placement: inventory,
      origin: activating ? customOrigin : providerOrigin, ingress: providerOrigin,
      previousOrigin: activating ? providerOrigin : customOrigin,
      ...(service === 'site' ? { siteDomainId: command.domainId } : {}),
      readCurrent: () => readInstallationServices(access, target.projectId, environmentId),
      beforeWrite, sleep, wait: waitForServiceDeployment, ...(verify ? { verify } : {}),
    });
  }
  if (command.action === 'detach') await domains.detach(command.hostname, beforeWrite, command.domainId);
  return (await domains.list()).map((domain) => {
    if (!domain.id || customHostname(domain.domain) !== domain.domain) throw new Error('Railway returned an invalid hostname');
    const scope = command.service ? { service, ingressOrigin: `https://${route.domain}` } : {};
    return { ...readRailwayCustomDomain(domain), id: domain.id, ...scope,
      ...(service !== 'site' && command.action === 'activate' && domain.id === command.domainId ? { canonical: true } : {}) };
  });
}
