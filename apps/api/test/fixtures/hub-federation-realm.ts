import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { browserClientShape } from '../../../../scripts/keycloak-browser-client.ts';

export async function seedFederationHub(origin: string, site: string, username: string, password: string) {
  const clientId = 'private-workspace-fixture';
  const name = 'hub-operator';
  const operatorPassword = randomBytes(24).toString('base64url');
  const session = await fetch(origin + '/realms/master/protocol/openid-connect/token', {
    method: 'POST', body: new URLSearchParams({ client_id: 'admin-cli', grant_type: 'password', username, password }),
  });
  assert.equal(session.status, 200);
  const { access_token } = await session.json() as { access_token: string };
  const scope = 'platfolio.hub-sign-in';
  const realm = 'federation-fixture';
  const imported = await fetch(origin + '/admin/realms', {
    method: 'POST', headers: { Authorization: 'Bearer ' + access_token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      realm, enabled: true, sslRequired: 'none',
      clientScopes: [{ name: scope, protocol: 'openid-connect', attributes: { 'include.in.token.scope': 'true' } }],
      clients: [{
        ...browserClientShape([site]), clientId,
        defaultClientScopes: [scope], optionalClientScopes: [],
        attributes: { 'pkce.code.challenge.method': 'S256', 'exclude.issuer.from.auth.response': 'false' },
        protocolMappers: [
          { name: 'Subject', protocol: 'openid-connect', protocolMapper: 'oidc-sub-mapper', config: { 'access.token.claim': 'true' } },
          { name: 'Dedicated client audience', protocol: 'openid-connect', protocolMapper: 'oidc-audience-mapper',
            config: { 'included.custom.audience': clientId, 'access.token.claim': 'true', 'id.token.claim': 'false' } },
        ],
      }],
      users: [{ username: name, email: 'owner@fixture.test', emailVerified: true, enabled: true, firstName: 'Hub', lastName: 'Operator',
        credentials: [{ type: 'password', value: operatorPassword, temporary: false }] }],
    }),
  });
  assert.equal(imported.status, 201);
  return { issuer: origin + '/realms/' + realm, clientId, name, password: operatorPassword };
}
