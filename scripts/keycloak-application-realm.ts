import { readBoundedBody } from '../packages/api-contract/src/avatars.ts';

export type RealmManager = { issuer: string; clientId: string; clientSecret: string };
export class SharedIdentityWorkerError extends Error {}

export function applicationRealm(raw: string, controlPlaneIssuer: string) {
  const url = URL.parse(raw);
  if (!url || url.href !== raw || url.hostname.includes('*') || url.username || url.password || url.search || url.hash ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === '127.0.0.1'))) return;
  const realm = /^\/realms\/([A-Za-z0-9_-]{1,100})$/.exec(url.pathname)?.[1];
  if (!realm || realm.toLowerCase() === 'master' || raw === controlPlaneIssuer) return;
  const protocol = raw + '/protocol/openid-connect';
  return { issuer: raw, origin: url.origin, jwks: protocol + '/certs', token: protocol + '/token', authorization: protocol + '/auth',
    clients: new URL('/admin/realms/' + realm + '/clients', url).href };
}

export async function identityResponse(response: Response, maxBytes = 65_536) {
  if (!response.ok) { await response.body?.cancel(); return; }
  const body = await readBoundedBody(response.body, maxBytes);
  if (!body) return;
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)) as unknown;
}

export async function verifyRealmDiscovery(realm: NonNullable<ReturnType<typeof applicationRealm>>, request: typeof fetch) {
  const metadata = await identityResponse(await request(realm.issuer + '/.well-known/openid-configuration', {
    redirect: 'error', signal: AbortSignal.timeout(8_000),
  }));
  return !!metadata && typeof metadata === 'object' && 'issuer' in metadata && metadata.issuer === realm.issuer &&
    'jwks_uri' in metadata && metadata.jwks_uri === realm.jwks && 'token_endpoint' in metadata && metadata.token_endpoint === realm.token &&
    'authorization_endpoint' in metadata && metadata.authorization_endpoint === realm.authorization;
}

export async function realmRegistrationAvailable(realm: NonNullable<ReturnType<typeof applicationRealm>>, request: typeof fetch) {
  const metadata = await identityResponse(await request(realm.issuer + '/.well-known/openid-configuration', {
    redirect: 'error', headers: { 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(5_000),
  }));
  if (!metadata || typeof metadata !== 'object') return false;
  const doc = metadata as Record<string, unknown>;
  const supports = (key: string, value: string) => Array.isArray(doc[key]) && doc[key].includes(value);
  return doc.issuer === realm.issuer && doc.authorization_endpoint === realm.authorization && doc.jwks_uri === realm.jwks &&
    doc.token_endpoint === realm.token && doc.authorization_response_iss_parameter_supported === true &&
    supports('prompt_values_supported', 'create') && supports('scopes_supported', 'email') && supports('code_challenge_methods_supported', 'S256');
}

export async function realmClientManager(manager: RealmManager, controlPlaneIssuer: string, request: typeof fetch) {
  const realm = applicationRealm(manager.issuer, controlPlaneIssuer);
  if (!realm || !await verifyRealmDiscovery(realm, request)) {
    throw new SharedIdentityWorkerError('Application issuer discovery did not match its configured realm');
  }
  const token = await identityResponse(await request(realm.token, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8_000),
    headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials',
      client_id: manager.clientId, client_secret: manager.clientSecret }).toString(),
  }));
  const access = token && typeof token === 'object' && 'access_token' in token && token.access_token;
  if (typeof access !== 'string' || !access || !/^[A-Za-z0-9._~-]+$/.test(access)) {
    throw new SharedIdentityWorkerError('Keycloak did not issue a client management grant');
  }
  const claims = () => {
    const parts = access.split('.');
    if (parts.length !== 3) return;
    try { return JSON.parse(Buffer.from(parts[1]!, 'base64url').toString()) as { iss?: string; azp?: string; resource_access?: Record<string, { roles?: string[] }> }; }
    catch { return; }
  };
  const admin = async (url: string, method = 'GET', body?: object) => {
    if (url !== realm.clients && !url.startsWith(realm.clients + '?') && !url.startsWith(realm.clients + '/')) {
      throw new SharedIdentityWorkerError('Use the verified application realm Clients endpoint');
    }
    return request(url, { method, redirect: 'error', signal: AbortSignal.timeout(8_000),
      headers: { authorization: 'Bearer ' + access, ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  };
  return { ...realm, admin, claims };
}

export async function verifyRealmManager(manager: RealmManager, controlPlaneIssuer: string, request: typeof fetch) {
  const session = await realmClientManager(manager, controlPlaneIssuer, request);
  return verifyRealmManagerGrant(session, manager);
}

export async function verifyRealmManagerGrant(session: Awaited<ReturnType<typeof realmClientManager>>, manager: RealmManager) {
  const claims = session.claims();
  const roles = claims?.resource_access?.['realm-management']?.roles;
  if (claims?.iss !== manager.issuer || claims.azp !== manager.clientId || !Array.isArray(roles) || !roles.includes('manage-clients') ||
      roles.some((role) => !['manage-clients', 'view-clients', 'query-clients'].includes(role))) return false;
  const read = session.clients + '?search=false&clientId=' + encodeURIComponent(manager.clientId);
  const clients = await identityResponse(await session.admin(read));
  return Array.isArray(clients) && clients.some((client) => client?.clientId === manager.clientId && client.enabled === true &&
    client.serviceAccountsEnabled === true && client.publicClient === false && client.standardFlowEnabled === false &&
    client.directAccessGrantsEnabled === false && client.implicitFlowEnabled === false && client.fullScopeAllowed === false);
}
