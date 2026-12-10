import { namedRailwayHostnames } from './railway-hostname.ts';
import type { InstallationEnvironment } from './installation-provider.ts';
import { customerInstallationNames } from './customer-installation-services.ts';
import { readInstallationServices } from './railway-installation-inventory.ts';
import type { RailwayAccess } from './railway-template.ts';
import { renameRailwayServiceDomain } from './railway-service.ts';
export { checkRailwayServiceHostname as checkWorkspaceRailwayHostname } from './railway-service.ts';

export const workspacePublicServices = { site: 'site', api: 'api', identity: 'identity', registry: 'worker' } as const;

export function workspaceRailwayHostnames(team: string, workspace: string, environment: InstallationEnvironment) {
  const publicNames = Object.entries(workspacePublicServices);
  const hosts = namedRailwayHostnames(team, workspace, environment, publicNames.map(([name]) => name), 'site');
  const physical = customerInstallationNames(environment);
  return hosts && Object.fromEntries(publicNames.map(([name, role]) => [physical[role], hosts[name]!]));
}

export async function verifyWorkspaceRailwayHostnames(access: RailwayAccess, projectId: string, environmentId: string,
  expected: Record<string, string>, beforeWrite: () => Promise<void>, sleep: (milliseconds: number) => Promise<unknown>) {
  const updated = new Set<string>();
  for (let attempt = 0; attempt < 84; attempt++) {
    const entries = await readInstallationServices(access, projectId, environmentId);
    let verified = 0;
    for (const [name, hostname] of Object.entries(expected)) {
      const services = entries.filter(({ serviceName }) => serviceName === name);
      if (!services.length) continue;
      if (services.length !== 1) throw new Error('Railway returned duplicate workspace services');
      const service = services[0]!;
      const domains = service.domains.serviceDomains;
      if (domains.length > 1) throw new Error('Railway returned multiple starting addresses for ' + name);
      const domain = domains[0];
      if (!domain?.id || !/^[a-z0-9-]+\.up\.railway\.app$/.test(domain.domain)) continue;
      if (domain.domain === hostname && (!domain.syncStatus || domain.syncStatus === 'ACTIVE')) {
        verified++;
        continue;
      }
      if (updated.has(domain.id) || domain.domain === hostname || domain.syncStatus && domain.syncStatus !== 'ACTIVE') continue;
      await beforeWrite();
      await renameRailwayServiceDomain(access, {
        environmentId, serviceId: service.serviceId, serviceDomainId: domain.id, domain: hostname,
        ...(domain.targetPort ? { targetPort: domain.targetPort } : {}),
      });
      updated.add(domain.id);
    }
    if (verified === Object.keys(expected).length) return;
    await sleep(5000);
  }
  throw new Error('Railway did not confirm the reviewed workspace addresses');
}

/** Read the real browser entry before advertising a newly installed site as ready. */
export async function workspaceSignInReady(site: string, identity: string, request: typeof fetch) {
  try {
    const options = { redirect: 'manual', signal: AbortSignal.timeout(5_000) } as const;
    const signIn = await request(site + '/sign-in', options);
    await signIn.body?.cancel();
    const location = signIn.headers.get('location');
    const authorization = location && URL.parse(location);
    if (![302, 303].includes(signIn.status) || !authorization || authorization.origin !== identity ||
        authorization.pathname !== '/realms/platfolio/protocol/openid-connect/auth' ||
        authorization.searchParams.get('redirect_uri') !== site + '/callback' ||
        authorization.searchParams.get('client_id') !== 'platfolio-web') return false;
    const login = await request(authorization.href, options);
    await login.body?.cancel();
    return login.ok;
  } catch {
    return false;
  }
}
