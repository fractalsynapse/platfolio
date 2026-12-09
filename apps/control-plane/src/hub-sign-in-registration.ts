import { createHmac, timingSafeEqual } from 'node:crypto';
import type { HubSignInTrust } from '@platfolio/contracts';
import type { InstallationJournal } from '../../../packages/contracts/src/installation-journal.ts';
import type { InstallationEnvironment } from '../../../packages/contracts/src/installation-provider.ts';
import type { BootConfig } from './index.ts';

export const signInRegistrationPath = '/api/v1/marketplace/installation-sign-in-client';

export function configuredHubSignInRegistration(config: Pick<BootConfig, 'hubSignInKey' | 'issuer' | 'installation'>, request: typeof fetch = fetch) {
  if (!config.hubSignInKey || !config.installation) return undefined;
  return managedSignInRegistration(config.hubSignInKey, config.issuer, new URL(config.installation.configuration.callback).origin, request);
}

type Placement = Pick<InstallationJournal, 'id' | 'teamId' | 'personId'> & { environment: InstallationEnvironment };
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const journalId = /^[A-Za-z0-9_/-]{1,128}$/;
const grantPattern = /^([A-Za-z0-9_-]{1,512})\.([A-Za-z0-9_-]{43})$/;
const railwayOrigin = /^https:\/\/[a-z0-9-]+\.up\.railway\.app$/;

const clientFor = ({ id, environment }: Placement) => 'platfolio-spoke-' + id + '-' + environment;

function placementOf(encoded: string): Placement | undefined {
  try {
    const fields: unknown = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!Array.isArray(fields) || fields.length !== 4) return;
    const [id, teamId, personId, environment] = fields;
    if (typeof id !== 'string' || !uuid.test(id) || typeof teamId !== 'string' || !journalId.test(teamId) ||
        typeof personId !== 'string' || !journalId.test(personId) || (environment !== 'staging' && environment !== 'production')) return;
    return { id, teamId, personId, environment };
  } catch { return; }
}

function exactHttps(value: unknown, path: RegExp): value is string {
  try {
    if (typeof value !== 'string') return false;
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash &&
      path.test(url.pathname) && value === (url.pathname === '/' ? url.origin : url.href);
  } catch { return false; }
}

export function spokeSignInRegistration(value: string, request: typeof fetch) {
  let config: { hub?: unknown; issuer?: unknown; grant?: unknown } | null;
  try { config = JSON.parse(value); }
  catch { throw new Error('Invalid managed hub sign-in registration'); }
  const grant = config?.grant;
  const match = typeof grant === 'string' && grantPattern.exec(grant);
  const placement = match && placementOf(match[1]!);
  if (!placement || !exactHttps(config?.hub, /^\/$/) || !exactHttps(config?.issuer, /^\/realms\/[A-Za-z0-9_.-]+$/)) {
    throw new Error('Invalid managed hub sign-in registration');
  }
  const endpoint = config.hub + signInRegistrationPath;
  const trust: HubSignInTrust = { issuer: config.issuer, clientId: clientFor(placement) };
  return {
    trust,
    async register(): Promise<boolean> {
      try {
        return (await request(endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
          headers: { authorization: 'Bearer ' + grant } })).status === 204;
      } catch { return false; }
    },
  };
}

export function managedSignInRegistration(key: string, issuer: string, hub: string, request: typeof fetch) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(key) || !exactHttps(issuer, /^\/realms\/platfolio$/) || !exactHttps(hub, /^\/$/)) {
    throw new Error('Managed hub sign-in requires a generated registration key and exact HTTPS origins');
  }
  const endpoint = issuer + '/platfolio-hub-sign-in';
  const sign = (purpose: string, value = '') => createHmac('sha256', key).update(purpose + ':' + value).digest('base64url');
  const identityGrant = sign('hub-keycloak-client-registration-v1');
  return {
    enrollment({ id, teamId, personId }: Pick<InstallationJournal, 'id' | 'teamId' | 'personId'>, environment: InstallationEnvironment) {
      const encoded = Buffer.from(JSON.stringify([id, teamId, personId, environment])).toString('base64url');
      return JSON.stringify({ hub, issuer, grant: encoded + '.' + sign('hub-spoke-registration-v1', encoded) });
    },
    verify(grant: string | undefined): Placement | undefined {
      const match = grant && grantPattern.exec(grant);
      if (!match || !timingSafeEqual(Buffer.from(match[2]!), Buffer.from(sign('hub-spoke-registration-v1', match[1]!)))) return;
      return placementOf(match[1]!);
    },
    async ensure(placement: Placement, origin: string): Promise<boolean> {
      if (!railwayOrigin.test(origin)) return false;
      try {
        return (await request(endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(7_000),
          headers: { authorization: 'Bearer ' + identityGrant, 'content-type': 'application/json' },
          body: JSON.stringify({ clientId: clientFor(placement), origin }) })).status === 204;
      } catch { return false; }
    },
  };
}
