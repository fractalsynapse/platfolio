import assert from 'node:assert/strict';

export async function seedKeycloakServiceAccount({ origin, username, password, realm, clientId, clientSecret, users = [] }: {
  origin: string; username: string; password: string; realm: string; clientId: string; clientSecret: string; users?: object[];
}, request: (url: string, init?: RequestInit) => Promise<Response> = fetch) {
  const session = await request(origin + '/realms/master/protocol/openid-connect/token', {
    method: 'POST', body: new URLSearchParams({ client_id: 'admin-cli', grant_type: 'password', username, password }),
  });
  assert.equal(session.status, 200, 'Authenticate the local Keycloak fixture administrator');
  const { access_token: token } = await session.json() as { access_token: string };
  const admin = (path: string, body?: object, method = body ? 'POST' : 'GET') => request(origin + '/admin/realms' + path, {
    method, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  async function requireStatus(call: Promise<Response>, expected: number, step: string) {
    const response = await call;
    assert.equal(response.status, expected, step);
    return response;
  }
  await requireStatus(admin('', {
    realm, enabled: true, sslRequired: 'none', users,
    clients: [{ clientId, enabled: true, secret: clientSecret, serviceAccountsEnabled: true, fullScopeAllowed: false,
      standardFlowEnabled: false, directAccessGrantsEnabled: false, publicClient: false, protocol: 'openid-connect' }],
  }), 201, 'Import the isolated application realm');
  const base = '/' + realm;
  async function clientUuid(name: string) {
    const response = await requireStatus(admin(base + '/clients?' + new URLSearchParams({ clientId: name })), 200, 'Read the fixture client');
    const rows = await response.json() as Array<{ id: string; clientId: string }>;
    const id = rows.find((row) => row.clientId === name)?.id;
    assert.ok(id);
    return id;
  }
  const [manager, roles] = await Promise.all([clientUuid(clientId), clientUuid('realm-management')]);
  const account = await (await requireStatus(admin(base + '/clients/' + manager + '/service-account-user'), 200, 'Read the client service account')).json() as { id: string };
  const role = await (await requireStatus(admin(base + '/clients/' + roles + '/roles/manage-clients'), 200, 'Read the client-management role')).json() as object;
  await requireStatus(admin(base + '/users/' + account.id + '/role-mappings/clients/' + roles, [role]), 204, 'Grant realm client management');
  await requireStatus(admin(base + '/clients/' + manager + '/scope-mappings/clients/' + roles, [role]), 204, 'Scope the client to realm client management');
  const scopes = await (await requireStatus(admin(base + '/client-scopes'), 200, 'Read the realm client scopes')).json() as Array<{ id: string; name: string }>;
  const audience = scopes.find(({ name }) => name === 'kc-admin-api');
  assert.ok(audience, 'The pinned Keycloak provides the Admin API audience scope');
  await requireStatus(admin(base + '/clients/' + manager + '/default-client-scopes/' + audience.id, undefined, 'PUT'), 204, 'Attach the Admin API audience');
  return admin;
}
