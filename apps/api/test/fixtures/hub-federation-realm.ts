import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { browserClientShape } from '../../../identity/src/keycloak-browser-client.ts';
import { hubSignInScope } from '../../../control-plane/src/hub-sign-in-service.ts';
import { verifyManagedRegistration } from './hub-federation-registration.ts';
import { fixtureSpokeOrigin } from './marketplace-launch.ts';

export async function seedFederationHub(origin: string, site: string, username: string, password: string, registrationKey: string, database: string) {
  const clientId = 'private-workspace-fixture';
  const name = 'hub-operator';
  const operatorPassword = randomBytes(24).toString('base64url');
  const session = await fetch(origin + '/realms/master/protocol/openid-connect/token', {
    method: 'POST', body: new URLSearchParams({ client_id: 'admin-cli', grant_type: 'password', username, password }),
  });
  assert.equal(session.status, 200);
  const { access_token } = await session.json() as { access_token: string };
  const realm = 'platfolio';
  const adminHeaders = { Authorization: 'Bearer ' + access_token, 'Content-Type': 'application/json' };
  const imported = await fetch(origin + '/admin/realms', {
    method: 'POST', headers: adminHeaders,
    body: JSON.stringify({
      realm, enabled: true, sslRequired: 'none',
      users: [{ username: name, email: 'owner@fixture.test', emailVerified: true, enabled: true, firstName: 'Hub', lastName: 'Operator',
        credentials: [{ type: 'password', value: operatorPassword, temporary: false }] }],
    }),
  });
  assert.equal(imported.status, 201);

  const issuer = origin + '/realms/' + realm;
  const resourcePath = '/platfolio-hub-sign-in';
  const endpoint = issuer + resourcePath;
  const realmClients = origin + '/admin/realms/' + realm + '/clients';
  const managedClient = async (managedClientId: string) => {
    const response = await fetch(realmClients + '?' + new URLSearchParams({ clientId: managedClientId }), { headers: adminHeaders });
    assert.equal(response.status, 200);
    const clients = await response.json() as { id: string; clientId: string; redirectUris: string[] }[];
    assert.equal(clients.length, 1, 'The managed registration must leave exactly one client');
    assert.equal(clients[0]?.clientId, managedClientId);
    assert.deepEqual(clients[0]?.redirectUris, [fixtureSpokeOrigin + '/callback']);
    return clients[0]!.id;
  };
  let responseStatus: number | undefined;
  const registrarTransport: typeof fetch = async (input, options) => {
    assert.equal(input, endpoint);
    const response = await fetch(endpoint, options);
    responseStatus = response.status;
    return response;
  };
  assert.equal((await fetch(endpoint, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ clientId: 'platfolio-spoke-' + '00000000-0000-4000-8000-000000000001-production', origin: fixtureSpokeOrigin }),
  })).status, 404, 'Callers without the hub grant cannot create clients');
  const managed = await verifyManagedRegistration(database, issuer, registrationKey, registrarTransport, managedClient);
  try {
    assert.equal(await managed.registrar.ensure(managed.scope, 'https://' + ['different-fixture', 'up', 'railway', 'app'].join('.')), false,
      'A different origin cannot take over the installed client');
    assert.equal(responseStatus, 409);
    assert.equal(await managedClient(managed.clientId), managed.registeredId, 'Retries and conflicts preserve the original client record');

    const loopback = await fetch(realmClients, {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({
        ...browserClientShape([site]), clientId,
        defaultClientScopes: ['basic', hubSignInScope], optionalClientScopes: [],
        attributes: { 'pkce.code.challenge.method': 'S256', 'exclude.issuer.from.auth.response': 'false' },
        protocolMappers: [{ name: 'Dedicated client audience', protocol: 'openid-connect', protocolMapper: 'oidc-audience-mapper',
          config: { 'included.custom.audience': clientId, 'access.token.claim': 'true', 'id.token.claim': 'false' } }],
      }),
    });
    assert.equal(loopback.status, 201);
    const { api, ownerId, ownerToken } = managed;
    return { issuer, clientId, name, password: operatorPassword, close: managed.close,
      managed: { id: managed.clientId, callback: fixtureSpokeOrigin + '/callback', api, ownerId, ownerToken } };
  } catch (error) {
    await managed.close();
    throw error;
  }
}
