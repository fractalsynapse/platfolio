import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { signServiceBindingPeer, ServiceBindingPeerResultSchema, type ServiceBindingPeerIntent } from '../../../../packages/contracts/src/service-binding-peer.ts';
import { openServiceBindingCredential, type ServiceRelayKeyPair } from '../../../../packages/contracts/src/service-relay-crypto.ts';
import { customerServiceBindingProvider } from '../../../../packages/deployments/src/hosting/customer-service-binding-provider.ts';
import { customerSharedIdentity } from '../../../../packages/deployments/src/hosting/customer-shared-identity.ts';
import { customerIdentityProvider } from '../../../../packages/deployments/src/hosting/customer-identity-provider.ts';
import { customerOpenBao } from '../../../../packages/deployments/src/hosting/customer-openbao.ts';

export const fixtureCallback = 'https://app-fixture.up.railway.app/auth/callback';
export const providerOrigin = 'https://shared-fixture.up.railway.app';
export const issuer = providerOrigin + '/realms/shared';
const protocol = issuer + '/protocol/openid-connect';
const clients = providerOrigin + '/admin/realms/shared/clients';
export const adminSecret = 'fixture-keycloak-manager-secret-1234';
const clientSecret = 'fixture-keycloak-app-secret-1234';

export function fixtureBindingProvider(team: string) {
  const vault = new Map<string, { version: number; grant: unknown }>();
  const key = customerOpenBao('http://127.0.0.1:8200', 'fixture-provider', '/unused-fixture');
  type IdentityVault = ReturnType<typeof customerOpenBao>['identity'];
  let ready = true;
  let authorized = true;
  let roles = ['manage-clients'];
  const bao: IdentityVault = {
    async read<T>(kind: Parameters<IdentityVault['read']>[0], id: string, environment: string) {
      if (kind === 'state' && id.startsWith('realm-manager-') && !ready) return { version: 0, grant: undefined };
      const saved = vault.get(JSON.stringify([kind, id, environment]));
      return { version: saved?.version ?? 0, grant: saved?.grant as T | undefined };
    },
    async write(kind, id, environment, grant, version) {
      const key = JSON.stringify([kind, id, environment]);
      assert.equal(vault.get(key)?.version ?? 0, version);
      vault.set(key, { version: version + 1, grant });
    },
    async deleteClient(id, environment) { vault.delete(JSON.stringify(['clients', id, environment])); },
  };
  const registered = new Map<string, { id: string; enabled: boolean }>();
  const writes = { create: 0, issue: 0, revoke: 0 };
  const token = () => 'fixture.' + Buffer.from(JSON.stringify({ iss: issuer, azp: 'manager', resource_access: {
    'realm-management': { roles },
  } })).toString('base64url') + '.signature';
  const keycloak: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url === issuer + '/.well-known/openid-configuration') {
      return Response.json({ issuer, jwks_uri: protocol + '/certs', token_endpoint: protocol + '/token', authorization_endpoint: protocol + '/auth' });
    }
    if (url === protocol + '/token') {
      if (!authorized || new URLSearchParams(String(init?.body)).get('client_secret') !== adminSecret) return new Response(null, { status: 401 });
      return Response.json({ access_token: token() });
    }
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + token());
    if (url.startsWith(clients + '?search=false&clientId=')) {
      if (new URL(url).searchParams.get('clientId') === 'manager') return Response.json([{ clientId: 'manager', enabled: true,
        publicClient: false, serviceAccountsEnabled: true, fullScopeAllowed: false, standardFlowEnabled: false,
        directAccessGrantsEnabled: false, implicitFlowEnabled: false }]);
      const client = registered.get(new URL(url).searchParams.get('clientId')!);
      return Response.json(client ? [client] : []);
    }
    if (url === clients && init?.method === 'POST') {
      const details = JSON.parse(String(init.body)) as { clientId: string; enabled: boolean };
      assert.equal(registered.has(details.clientId), false);
      registered.set(details.clientId, { ...details, id: details.clientId });
      writes.create++;
      return new Response(null, { status: 201 });
    }
    const client = registered.get(url.slice(clients.length + 1).split('/')[0]!);
    if (client && url === clients + '/' + client.id + '/client-secret') {
      writes.issue++;
      return Response.json({ value: clientSecret });
    }
    if (client && url === clients + '/' + client.id && init?.method === 'PUT') {
      client.enabled = false;
      writes.revoke++;
      return new Response(null, { status: 204 });
    }
    assert.fail('Unexpected Keycloak request');
  };
  const reconcile = customerServiceBindingProvider(team, customerSharedIdentity(bao, keycloak), bao);
  const setup = customerIdentityProvider(team, { ...key, identity: bao, status: async () => 'ready' }, keycloak);
  return { reconcile, writes, setup, ready(value: boolean) { ready = value; }, authorize(value: boolean) { authorized = value; },
    grant(value: string[]) { roles = value; } };
}

export async function verifyBindingPeer({ localOrigin, api, requestId, approvalId, consumerInstallationId, signingKey, keys, provider,
  protectedProvider, restart, verifyRetirementBlocked }: {
  localOrigin: () => string; api: string; requestId: string; approvalId: string; consumerInstallationId: string; signingKey: string;
  keys: ServiceRelayKeyPair; provider: ReturnType<typeof fixtureBindingProvider>; protectedProvider: () => Promise<boolean>; restart?: () => Promise<void>;
  verifyRetirementBlocked?: () => Promise<void>;
}) {
  const { writes } = provider;
  const endpoint = '/api/v2/bridge/service-bindings/' + requestId + '/reconcile';
  const operationKey = randomUUID();
  const intent: ServiceBindingPeerIntent = { action: 'place', approvalId, consumerInstallationId, callback: fixtureCallback,
    expiresAt: new Date(Date.now() + 60_000).toISOString() };
  const sign = (intent: ServiceBindingPeerIntent, key = operationKey) => signServiceBindingPeer({ origin: api, requestId, operationKey: key, intent }, signingKey);
  const request = (body: ServiceBindingPeerIntent, proof = sign(body), key = operationKey) => fetch(localOrigin() + endpoint, { method: 'POST',
    headers: { authorization: 'Bearer ' + proof, 'content-type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify(body) });
  assert.equal(await protectedProvider(), false);
  assert.equal((await request(intent, 'some-user-token')).status, 401);
  assert.equal((await request({ ...intent, callback: 'https://other.fixture.test/auth/callback' }, sign(intent))).status, 401);
  assert.equal((await request(intent, sign(intent), randomUUID())).status, 401);
  assert.equal((await request({ ...intent, expiresAt: new Date(Date.now() - 1_000).toISOString() })).status, 401);
  assert.equal((await request({ ...intent, approvalId: randomUUID() })).status, 404);
  assert.equal((await request({ ...intent, callback: 'https://other.fixture.test/auth/callback' })).status, 404);
  assert.deepEqual(writes, { create: 0, issue: 0, revoke: 0 });
  provider.ready(false);
  assert.equal(ServiceBindingPeerResultSchema.parse(await (await request(intent)).json()).state, 'unconfigured');
  assert.equal(await protectedProvider(), false);
  provider.ready(true);
  const check = { ...intent, action: 'check' } as const;
  provider.authorize(false);
  assert.equal((await request(check)).status, 503);
  assert.equal(await protectedProvider(), false);
  assert.deepEqual(writes, { create: 0, issue: 0, revoke: 0 });
  provider.authorize(true);
  provider.grant(['manage-clients', 'manage-users']);
  assert.equal((await request(check)).status, 503);
  assert.deepEqual(writes, { create: 0, issue: 0, revoke: 0 });
  provider.grant(['manage-clients']);
  assert.equal(ServiceBindingPeerResultSchema.parse(await (await request(check)).json()).state, 'pending');
  const placed = await request(intent);
  assert.equal(placed.status, 200);
  const wire = await placed.text();
  assert.ok(!wire.includes(clientSecret) && !wire.includes(adminSecret));
  const read = ServiceBindingPeerResultSchema.parse(JSON.parse(wire));
  assert.equal(read.state, 'placed');
  assert.ok(read.credentialEnvelope);
  const expected = { requestId, approvalId, callback: fixtureCallback, configuration: { OIDC_CLIENT_ID: read.clientId,
    OIDC_ISSUER: issuer, OIDC_REDIRECT_URI: fixtureCallback, OIDC_JWKS_URI: protocol + '/certs', OIDC_CLIENT_SECRET: clientSecret } };
  assert.deepEqual(await openServiceBindingCredential(read.credentialEnvelope, keys), expected);
  await restart?.();
  assert.equal(await protectedProvider(), true);
  await verifyRetirementBlocked?.();
  const replay = ServiceBindingPeerResultSchema.parse(await (await request(intent)).json());
  assert.deepEqual(await openServiceBindingCredential(replay.credentialEnvelope!, keys), expected);
  assert.deepEqual(writes, { create: 1, issue: 1, revoke: 0 });
  const revoke = { ...intent, action: 'revoke' } as const;
  assert.equal((await request(revoke)).status, 409);
  const revokeKey = randomUUID();
  assert.equal(ServiceBindingPeerResultSchema.parse(await (await request(revoke, sign(revoke, revokeKey), revokeKey)).json()).state, 'revoked');
  assert.equal(ServiceBindingPeerResultSchema.parse(await (await request(revoke, sign(revoke, revokeKey), revokeKey)).json()).state, 'revoked');
  assert.equal((await request(intent)).status, 409);
  assert.deepEqual(writes, { create: 1, issue: 1, revoke: 1 });
  assert.equal(await protectedProvider(), false);
}
