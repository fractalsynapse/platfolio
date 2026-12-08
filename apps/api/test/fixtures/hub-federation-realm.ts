import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { browserClientShape } from '../../../../scripts/keycloak-browser-client.ts';
import { managedSignInRegistration } from '../../../control-plane/src/hub-sign-in-registration.ts';
import { hubSignInScope } from '../../../control-plane/src/hub-sign-in-service.ts';

export async function seedFederationHub(origin: string, site: string, username: string, password: string, registrationKey: string) {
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
  const logicalIssuer = 'https://identity.fixture.test/realms/' + realm;
  const placement = { id: randomUUID(), teamId: 'fixture-team', personId: 'fixture-operator', environment: 'production' as const };
  const managedClientId = 'platfolio-spoke-' + placement.id + '-' + placement.environment;
  const managedOrigin = 'https://' + ['fixture-' + placement.id, 'up', 'railway', 'app'].join('.');
  const resourcePath = '/platfolio-hub-sign-in';
  const endpoint = issuer + resourcePath;
  const realmClients = origin + '/admin/realms/' + realm + '/clients';
  const managedClient = async () => {
    const response = await fetch(realmClients + '?' + new URLSearchParams({ clientId: managedClientId }), { headers: adminHeaders });
    assert.equal(response.status, 200);
    const clients = await response.json() as { id: string; clientId: string; redirectUris: string[] }[];
    assert.equal(clients.length, 1, 'The managed registration must leave exactly one client');
    assert.equal(clients[0]?.clientId, managedClientId);
    assert.deepEqual(clients[0]?.redirectUris, [managedOrigin + '/callback']);
    return clients[0]!.id;
  };
  let responseStatus: number | undefined;
  // Keep the production registrar's HTTPS checks and send only the test transport to loopback.
  const registrar = managedSignInRegistration(registrationKey, logicalIssuer, 'https://hub.fixture.test', async (input, options) => {
    assert.equal(input, logicalIssuer + resourcePath);
    const response = await fetch(endpoint, options);
    responseStatus = response.status;
    return response;
  });
  assert.equal((await fetch(endpoint, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ clientId: managedClientId, origin: managedOrigin }),
  })).status, 404, 'Callers without the hub grant cannot create clients');
  assert.equal(await registrar.ensure(placement, managedOrigin), true, 'Managed registration returned HTTP ' + responseStatus);
  const clientRecord = await managedClient();
  assert.equal(await registrar.ensure(placement, managedOrigin), true, 'Managed registration retry returned HTTP ' + responseStatus);
  assert.equal(await registrar.ensure(placement, 'https://' + ['different-fixture', 'up', 'railway', 'app'].join('.')), false,
    'A different origin cannot take over the installed client');
  assert.equal(responseStatus, 409);
  assert.equal(await managedClient(), clientRecord, 'Retries and conflicts preserve the original client record');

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
  return { issuer, clientId, name, password: operatorPassword, managed: { id: managedClientId, callback: managedOrigin + '/callback' } };
}
