import { createHmac } from 'node:crypto';
import type { ExtensionDescriptor, RouteDefinition } from '@platfolio/kernel';
import { installationOwnerHash } from '../../identity/src/installation-owner-policy.ts';
import { send } from './respond.ts';

const clientId = 'platfolio-private-setup';
const verifiedMarker = 'platfolio.smtp-verified';
const exempt = new Set(['getPrivateSetup', 'getCurrentPerson', 'getWhoami', 'getHealth', 'getStatus', 'getVersion', 'getReady']);
type Owner = { requiredActions?: string[] };
type Realm = { resetPasswordAllowed?: boolean; attributes?: Record<string, string> };
export type PrivateSetupIdentity = { issuer: string; ownerSubject: string; clientSecret: string };
const blocked = { status: 503, body: { error: 'private-smtp-required', message: 'The private workspace owner must finish email setup.' } };

export function privateSetupIdentity(config?: PrivateSetupIdentity, request: typeof fetch = fetch) {
  let configured: { expires: number; value: boolean } | undefined;
  const issuer = config && new URL(config.issuer);
  const realmPath = issuer?.pathname.match(/^\/realms\/([a-zA-Z0-9_.-]+)$/)?.[1];
  if (config && !realmPath) throw new Error('Private email setup needs the local Keycloak realm URL');
  const adminPath = issuer && `${issuer.origin}/admin/realms/${realmPath}`;
  const fetchLocal: typeof fetch = (url, init) => request(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(4500) });

  async function admin() {
    const tokenResponse = await fetchLocal(`${config!.issuer}/protocol/openid-connect/token`, {
      method: 'POST', body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: config!.clientSecret }),
    });
    if (!tokenResponse.ok) throw new Error('Private Keycloak refused setup authentication');
    const { access_token } = await tokenResponse.json() as { access_token?: string };
    if (!access_token) throw new Error('Private Keycloak did not return a setup grant');
    return async (suffix: string) => {
      const response = await fetchLocal(adminPath! + suffix, { headers: { authorization: `Bearer ${access_token}` } });
      if (!response.ok) throw new Error('Private Keycloak rejected the setup operation');
      return response;
    };
  }

  const readRealm = async (call: Awaited<ReturnType<typeof admin>>) => (await call('')).json() as Promise<Realm>;
  const readOwner = async (call: Awaited<ReturnType<typeof admin>>) =>
    (await call(`/users/${encodeURIComponent(config!.ownerSubject)}`)).json() as Promise<Owner>;
  const verified = (realm: Realm) => realm.resetPasswordAllowed === true && realm.attributes?.[verifiedMarker] === 'true';

  async function admitted() {
    if (!config) return true;
    if (configured && configured.expires > Date.now()) return configured.value;
    const value = verified(await readRealm(await admin()));
    configured = { value, expires: Date.now() + 5000 };
    return value;
  }

  async function status() {
    if (!config) return { smtpRequired: false, smtpConfigured: false, temporaryPasswordActive: false };
    const call = await admin();
    const [realm, owner] = await Promise.all([readRealm(call), readOwner(call)]);
    const smtpConfigured = verified(realm);
    configured = { value: smtpConfigured, expires: Date.now() + 5000 };
    return { smtpRequired: true, smtpConfigured,
      temporaryPasswordActive: owner.requiredActions?.includes(installationOwnerHash.requiredAction) === true };
  }
  async function replaceInitialOwnerPassword(password: string) {
    if (!config) return;
    const body = JSON.stringify({ password });
    const proof = createHmac('sha256', config.clientSecret).update('platfolio-server-owner-password-v1\0').update(password).digest('base64url');
    const response = await fetchLocal(config.issuer + '/platfolio-account-email/installation-owner-password', {
      method: 'POST', headers: { Authorization: 'Bearer ' + proof, 'Content-Type': 'application/json' }, body,
    });
    if (response.status === 204) return 'changed';
    if (response.status === 409) return 'retired';
    if (response.status === 422) return 'invalid';
  }
  return { admitted, status, replaceInitialOwnerPassword, invalidate() { configured = undefined; } };
}

export function privateSetup(config?: PrivateSetupIdentity, request: typeof fetch = fetch) {
  const { admitted, status } = privateSetupIdentity(config, request);

  const extension: ExtensionDescriptor = {
    id: 'private-setup', requires: ['identity', 'store'],
    routes: [
      { method: 'GET', path: '/api/v1/setup', operationId: 'getPrivateSetup', async handle() {
        const response = await status().then((value) => send('getPrivateSetup', 200, value)).catch(() => blocked);
        return { ...response, headers: { 'cache-control': 'no-store' } };
      } },
    ],
  };
  function guard(route: RouteDefinition): RouteDefinition {
    if (!config || exempt.has(route.operationId)) return route;
    return { ...route, async handle(request, params, context) {
      const allowed = await admitted().catch(() => false);
      return allowed ? route.handle(request, params, context) : blocked;
    } };
  }
  return { extension, guard };
}
