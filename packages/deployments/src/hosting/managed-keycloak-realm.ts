import { randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { ServiceRealmMail } from '../../../workspaces/src/recovery-crypto.ts';
import { identityResponse } from './keycloak-application-realm.ts';

const ownerAttribute = 'platfolio.managed-realm';
const resourceId = z.uuid();
const clientRecord = z.object({ id: resourceId, clientId: z.string() });
const roleRecord = z.object({ id: resourceId, name: z.string(), clientRole: z.literal(true), containerId: resourceId });
const scopes = z.array(z.object({ id: resourceId, name: z.string() }));

export function managedRealmIntent(issuer: string) {
  const credential = (clientId: string) => ({ issuer, clientId, clientSecret: randomBytes(36).toString('base64url') });
  return { issuer, owner: randomUUID(), manager: credential('platfolio-client-manager'), recovery: credential('platfolio-account-recovery') };
}

export type ManagedRealmIntent = ReturnType<typeof managedRealmIntent>;

export async function provisionManagedKeycloakRealm(input: { origin: string; realm: string; user: string; password: string;
  intent: ManagedRealmIntent; branded?: true; mail?: ServiceRealmMail; beforeCreate(): Promise<void> }, request: typeof fetch) {
  const ask = (path: string, init?: RequestInit) => request(input.origin + path, {
    ...init, redirect: 'error', signal: AbortSignal.timeout(8_000),
  });
  const session = await identityResponse(await ask('/realms/master/protocol/openid-connect/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: 'admin-cli', grant_type: 'password', username: input.user, password: input.password }).toString(),
  }));
  const token = z.object({ access_token: z.string().regex(/^[A-Za-z0-9._~-]+$/) }).safeParse(session).data?.access_token;
  if (!token) throw new Error('Could not authenticate the identity deployment bootstrap account');

  const admin = (path: string, method = 'GET', data?: object) => ask('/admin' + path, {
    method, headers: { authorization: 'Bearer ' + token, ...(data ? { 'content-type': 'application/json' } : {}) },
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
  async function write(path: string, method: string, expected: number[], data?: object) {
    const response = await admin(path, method, data);
    await response.body?.cancel();
    if (!expected.includes(response.status)) throw new Error('Keycloak rejected managed realm provisioning');
  }
  const realm = '/realms/' + input.realm;
  const loginTheme = 'platfolio';
  if (input.branded) {
    // Keycloak's server information includes the complete provider inventory alongside themes.
    const server = z.object({ themes: z.object({ login: z.array(z.object({ name: z.string() })) }) })
      .safeParse(await identityResponse(await admin('/serverinfo'), 512 * 1024)).data;
    if (!server?.themes.login.some(({ name }) => name === loginTheme)) {
      throw new Error('The reviewed identity deployment does not serve the Platfolio theme');
    }
  }
  const smtpServer = input.mail && { host: input.mail.host, port: String(input.mail.port), from: input.mail.from,
    user: input.mail.user, password: input.mail.password, auth: 'true', authType: 'basic',
    ssl: String(input.mail.transport === 'tls'), starttls: String(input.mail.transport === 'starttls') };
  const existing = await admin(realm);
  if (existing.status === 404) {
    await existing.body?.cancel();
    await input.beforeCreate();
    await write('/realms', 'POST', [201, 409], { realm: input.realm, enabled: true, sslRequired: 'all',
      registrationAllowed: true, loginWithEmailAllowed: true, duplicateEmailsAllowed: false, verifyEmail: true,
      resetPasswordAllowed: true, attributes: { [ownerAttribute]: input.intent.owner },
      ...(input.branded ? { loginTheme } : {}), ...(smtpServer ? { smtpServer } : {}) });
  }
  const current = await identityResponse(existing.status === 404 ? await admin(realm) : existing);
  const owned = z.object({ realm: z.literal(input.realm), enabled: z.literal(true), attributes: z.object({
    [ownerAttribute]: z.literal(input.intent.owner),
  }) }).safeParse(current).success;
  if (!owned) throw new Error('The application realm is already owned outside this deployment');
  if (existing.status !== 404 && (smtpServer || input.branded)) {
    await write(realm, 'PUT', [204], { ...(smtpServer ? { smtpServer } : {}), ...(input.branded ? { loginTheme } : {}) });
  }
  if (input.branded && !z.object({ loginTheme: z.literal(loginTheme) })
    .safeParse(await identityResponse(await admin(realm))).success) {
    throw new Error('The managed application realm did not retain the Platfolio theme');
  }

  async function client(name: string) {
    const rows = z.array(clientRecord).parse(await identityResponse(await admin(realm + '/clients?' + new URLSearchParams({ clientId: name }))));
    return rows.find(value => value.clientId === name)?.id;
  }

  const roles = await client('realm-management');
  const audience = scopes.parse(await identityResponse(await admin(realm + '/client-scopes'))).find(scope => scope.name === 'kc-admin-api');
  if (!roles || !audience) throw new Error('The identity deployment does not expose the expected Admin API audience');
  for (const [grant, name] of [[input.intent.manager, 'manage-clients'], [input.intent.recovery, 'manage-users']] as const) {
    const existingClient = await client(grant.clientId);
    if (!existingClient) await write(realm + '/clients', 'POST', [201, 409], { clientId: grant.clientId, secret: grant.clientSecret,
      enabled: true, publicClient: false, standardFlowEnabled: false, directAccessGrantsEnabled: false, implicitFlowEnabled: false,
      serviceAccountsEnabled: true, fullScopeAllowed: false, protocol: 'openid-connect', attributes: { [ownerAttribute]: input.intent.owner } });
    const id = existingClient ?? await client(grant.clientId);
    const expectedClient = z.object({ clientId: z.literal(grant.clientId), attributes: z.object({
      [ownerAttribute]: z.literal(input.intent.owner),
    }) });
    if (!id || !expectedClient.safeParse(await identityResponse(await admin(realm + '/clients/' + id))).success) {
      throw new Error('An existing service account is outside this deployment’s managed realm');
    }
    const account = z.object({ id: resourceId }).parse(await identityResponse(await admin(realm + '/clients/' + id + '/service-account-user')));
    const role = roleRecord.parse(await identityResponse(await admin(realm + '/clients/' + roles + '/roles/' + name)));
    if (role.name !== name || role.containerId !== roles) throw new Error('Keycloak returned an unexpected realm role');
    await write(realm + '/users/' + account.id + '/role-mappings/clients/' + roles, 'POST', [204], [role]);
    await write(realm + '/clients/' + id + '/scope-mappings/clients/' + roles, 'POST', [204], [role]);
    await write(realm + '/clients/' + id + '/default-client-scopes/' + audience.id, 'PUT', [204]);
  }
}
