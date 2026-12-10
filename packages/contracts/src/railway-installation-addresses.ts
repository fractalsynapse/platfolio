import { createHash } from 'node:crypto';
import type { InstallationEnvironment } from './installation-provider.ts';
import { customerInstallationNames } from './customer-installation-services.ts';
import { readInstallationServices } from './railway-installation-inventory.ts';
import type { RailwayAccess } from './railway-template.ts';
import { renameRailwayServiceDomain } from './railway-service.ts';

export const workspacePublicServices = { site: 'site', api: 'api', identity: 'identity', registry: 'worker' } as const;

export function workspaceRailwayHostnames(team: string, workspace: string, environment: InstallationEnvironment) {
  if (![team, workspace].every((name) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))) return;
  const prefix = `platfolio-${team}-`;
  const physical = customerInstallationNames(environment);
  const suffixes = Object.entries(workspacePublicServices).map(([service, role]) =>
    [physical[role], (service === 'site' ? '' : '-' + service) + '-' + environment] as const);
  const maximum = 63 - prefix.length - Math.max(...suffixes.map(([, suffix]) => suffix.length));
  if (maximum < 9) return;
  const digest = createHash('sha256').update(workspace).digest('hex').slice(0, 6);
  const slug = workspace.length <= maximum ? workspace : workspace.slice(0, maximum - 7).replace(/-+$/, '') + '-' + digest;
  return Object.fromEntries(suffixes.map(([service, suffix]) => [service, prefix + slug + suffix + '.up.railway.app']));
}

export async function checkWorkspaceRailwayHostname(access: RailwayAccess, hostname: string) {
  const result = await access.transport.graphql<{ serviceDomainAvailable: { available: boolean } }>({
    ...access, operation: 'serviceDomainAvailable',
    query: 'query ($domain: String!) { serviceDomainAvailable(domain: $domain) { available } }',
    variables: { domain: hostname },
  });
  if (result.serviceDomainAvailable?.available !== true) throw new Error('Railway cannot reserve ' + hostname + '. Choose a different workspace name.');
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
