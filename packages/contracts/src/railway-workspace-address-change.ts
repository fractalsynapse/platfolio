import { get } from 'node:https';
import type { InstallationPublicService } from './installation-provider.ts';
import { RAILWAY_AUTHORIZATION_CALLBACK } from './customer-hosting-commands.ts';
import type { InstallationService } from './railway-installation-inventory.ts';
import type { RailwayAccess } from './railway-template.ts';
import { deployRailwayService, writeRailwayServiceVariables } from './railway-service.ts';

export type WorkspaceDeploymentWait = (access: RailwayAccess, projectId: string,
  scope: { environmentId: string; serviceId: string }, previous: string | undefined,
  image: string, sleep: (milliseconds: number) => Promise<unknown>) => Promise<void>;

type OriginService = InstallationPublicService;
type WorkspaceRole = 'api' | 'site' | 'identity' | 'worker';

function runtimeSettings(service: OriginService, origin: string, ingress: string, previousOrigin: string, siteDomainId: string | undefined): Partial<Record<WorkspaceRole, Record<string, string>>> {
  switch (service) {
    case 'site': {
      const fallback = origin === ingress ? '' : ingress;
      const origins = { PLATFOLIO_SITE_ORIGIN: origin, PLATFOLIO_ADDITIONAL_SITE_ORIGIN: fallback };
      return {
        site: { ...origins, PLATFOLIO_PRIMARY_SITE_DOMAIN_ID: fallback ? siteDomainId ?? '' : '', PLATFOLIO_ADDITIONAL_SITE_DOMAIN_ID: '' },
        identity: origins,
        // Only the canonical site is a browser origin for the API. The site serves its recovery alias itself.
        api: { PLATFOLIO_SITE_ORIGIN: origin, PLATFOLIO_ALLOWED_ORIGINS: origin },
      };
    }
    case 'api': return {
      api: { PLATFOLIO_API_ORIGIN: origin },
      site: { PLATFOLIO_URL: origin },
      worker: { PLATFOLIO_RAILWAY_OAUTH_CALLBACK: origin + RAILWAY_AUTHORIZATION_CALLBACK },
    };
    case 'identity': {
      const issuer = origin + '/realms/platfolio';
      return {
        identity: { KC_HOSTNAME: origin },
        api: { PLATFOLIO_IDENTITY_ISSUER: issuer, PLATFOLIO_PREVIOUS_IDENTITY_ISSUER: previousOrigin + '/realms/platfolio',
          PLATFOLIO_IDENTITY_JWKS_URI: issuer + '/protocol/openid-connect/certs' },
        site: { PLATFOLIO_IDENTITY_ISSUER: issuer },
      };
    }
    case 'registry': return { worker: { PLATFOLIO_SPOKE_REGISTRY_ORIGIN: origin } };
  }
}

type WorkspaceProbe = { status?: number; registry?: boolean; location?: string; workspaceSignIn?: string; body: unknown };

async function probeAt(ingressOrigin: string, origin: string, path: string, siteDomainId?: string): Promise<WorkspaceProbe> {
  const ingress = new URL(ingressOrigin);
  const hostname = new URL(origin).hostname;
  if (!/^https:\/\/[a-z0-9-]+\.up\.railway\.app$/.test(ingressOrigin)) throw new Error('The Railway ingress is invalid');
  return new Promise((resolve, reject) => {
    get(new URL(path, ingress), { servername: hostname, headers: { Host: hostname, ...(siteDomainId ? { 'X-Platfolio-Workspace-Domain': siteDomainId } : {}) }, signal: AbortSignal.timeout(5000), agent: false },
      (response) => {
        let body = '';
        response.setEncoding('utf8').on('data', (chunk: string) => {
          body += chunk;
          if (body.length > 16_384) response.destroy(new Error('Unexpected workspace response'));
        }).once('error', reject).once('end', () => {
          let parsed: unknown;
          try { parsed = JSON.parse(body); } catch { parsed = undefined; }
          const { location } = response.headers;
          const signIn = response.headers['x-platfolio-workspace-domain-sign-in'];
          resolve({ ...(response.statusCode ? { status: response.statusCode } : {}), body: parsed,
            ...(typeof location === 'string' ? { location } : {}), ...(typeof signIn === 'string' ? { workspaceSignIn: signIn } : {}),
            registry: response.headers['docker-distribution-api-version'] === 'registry/2.0' &&
              response.headers['www-authenticate']?.startsWith('Basic ') === true });
        });
      }).once('error', reject);
  });
}

export async function verifyRuntimeAddress(service: OriginService, ingress: string, origin: string, siteDomainId?: string,
  identityChange?: { expectedIssuerOrigin?: string; support?: boolean }) {
  try {
    switch (service) {
      case 'site': {
        const redirect = await probeAt(ingress, origin, '/sign-in');
        const authorization = redirect.location && URL.parse(redirect.location);
        if (redirect.status !== 303 || !authorization ||
            authorization.protocol !== 'https:' ||
            (identityChange?.expectedIssuerOrigin && authorization.origin !== identityChange.expectedIssuerOrigin) ||
            authorization.pathname !== '/realms/platfolio/protocol/openid-connect/auth' ||
            authorization.searchParams.get('client_id') !== 'platfolio-web' ||
            authorization.searchParams.get('redirect_uri') !== origin + '/callback') return false;
        if (!siteDomainId || origin === ingress) return true;
        const evidence = await probeAt(ingress, origin, '/version.json', siteDomainId);
        return evidence.status === 200 && ['pending', 'verified'].includes(evidence.workspaceSignIn ?? '');
      }
      case 'identity': {
        const issuer = origin + '/realms/platfolio';
        const discovery = await probeAt(ingress, origin, '/realms/platfolio/.well-known/openid-configuration');
        const metadata = discovery.body as { issuer?: unknown; jwks_uri?: unknown } | undefined;
        const path = '/realms/platfolio/protocol/openid-connect/certs';
        if (discovery.status !== 200 || metadata?.issuer !== issuer || metadata.jwks_uri !== origin + path) return false;
        const keys = await probeAt(ingress, origin, path);
        const jwks = keys.body as { keys?: unknown[] } | undefined;
        return keys.status === 200 && Array.isArray(jwks?.keys) && jwks.keys.length > 0;
      }
      case 'api': {
        const ready = await probeAt(ingress, origin, '/readyz');
        const body = ready.body as { checks?: { name: string; status: string }[] } | undefined;
        const passed = (check: string) => body?.checks?.some(({ name, status }) => name === check && status === 'ok') === true;
        return ready.status === 200 && passed('database') && (!identityChange?.support || passed('identity-address-change'));
      }
      case 'registry': {
        const challenge = await probeAt(ingress, origin, '/v2/');
        return challenge.status === 401 && challenge.registry === true;
      }
    }
  } catch { return false; }
}

export async function setWorkspaceRuntimeAddress(input: {
  access: RailwayAccess; projectId: string; environmentId: string; service: OriginService;
  placement: Partial<Record<WorkspaceRole, InstallationService>>; origin: string; ingress: string; previousOrigin: string; siteDomainId?: string;
  readCurrent: () => Promise<InstallationService[]>; beforeWrite: () => Promise<void>;
  sleep: (milliseconds: number) => Promise<unknown>; wait: WorkspaceDeploymentWait;
  verify?: typeof verifyRuntimeAddress;
}) {
  const { access, projectId, environmentId, service, origin, ingress, previousOrigin, siteDomainId, placement, readCurrent, beforeWrite, sleep, wait, verify = verifyRuntimeAddress } = input;
  const roles = Object.keys(runtimeSettings(service, origin, ingress, previousOrigin, siteDomainId)) as WorkspaceRole[];
  const placements = roles.map((role) => {
    const entry = placement[role];
    if (!entry?.latestDeployment?.id || !/@sha256:[a-f0-9]{64}$/.test(entry.source?.image ?? '')) {
      throw new Error('The installed service and its pinned image could not be verified');
    }
    return { role, entry };
  });
  const providerAddress = (role: 'site' | 'api') => {
    const domains = placement[role]?.domains.serviceDomains;
    return domains?.length === 1 ? 'https://' + domains[0]!.domain : undefined;
  };
  const api = service === 'identity' ? providerAddress('api') : undefined;
  const site = service === 'identity' ? providerAddress('site') : undefined;
  if (service === 'identity' && (!api || !site || !await verify('api', api, api, undefined, { support: true }))) {
    throw new Error('Update the private workspace before changing its sign-in address');
  }
  const verifyAddress = async (address: string) => await verify(service, ingress, address, siteDomainId) &&
    (!api || await verify('api', api, api, undefined, { support: true })) &&
    (!site || await verify('site', site, site, undefined, { expectedIssuerOrigin: address }));
  const apply = async (address: string, previous: string) => {
    const settings = runtimeSettings(service, address, ingress, previous, siteDomainId);
    for (const { role, entry: previous } of placements) {
      const current = (await readCurrent()).find(({ serviceId }) => serviceId === previous.serviceId);
      if (!current?.latestDeployment?.id || current.source?.image !== previous.source?.image) {
        throw new Error('The approved service image changed');
      }
      const scope = { environmentId, serviceId: current.serviceId };
      await beforeWrite();
      await writeRailwayServiceVariables(access, { projectId, ...scope }, settings[role]!);
      await beforeWrite();
      await deployRailwayService(access, scope);
      await wait(access, projectId, scope, current.latestDeployment.id, current.source!.image!, sleep);
    }
  };
  try {
    await apply(origin, previousOrigin);
    if (!await verifyAddress(origin)) throw new Error('The service did not verify its new address');
  } catch (error) {
    if (origin !== previousOrigin) {
      await apply(previousOrigin, origin);
      if (!await verifyAddress(previousOrigin)) throw new Error('The previous service address could not be verified');
    }
    throw error;
  }
}
