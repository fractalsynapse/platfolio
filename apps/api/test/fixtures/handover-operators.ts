import assert from 'node:assert/strict';
import { API_CLIENT_ID, REQUIRED_SCOPE } from '../../../identity/src/browser-auth-policy.ts';

export const handoverOperators = [
  { email: 'handover-recipient@fixture.test', label: 'Handover recipient', password: 'fixture-handover-recipient-002468' },
  { email: 'handover-other@fixture.test', label: 'Other team member', password: 'fixture-handover-other-001357' },
];

export async function seedHandoverOperators(origin: string, username: string, password: string) {
  assert.equal(new URL(origin).hostname, '127.0.0.1');
  const session = await fetch(origin + '/realms/master/protocol/openid-connect/token', {
    method: 'POST', body: new URLSearchParams({ client_id: 'admin-cli', grant_type: 'password', username, password }),
  });
  assert.equal(session.status, 200, 'Local identity administration was unavailable');
  const { access_token } = await session.json() as { access_token: string };
  const realm = origin + '/admin/realms/platfolio';
  const headers = { Authorization: 'Bearer ' + access_token, 'Content-Type': 'application/json' };
  const clients = await fetch(realm + '/clients?clientId=' + API_CLIENT_ID, { headers });
  assert.equal(clients.status, 200);
  const [api] = await clients.json() as { id: string; clientId: string }[];
  assert.equal(api?.clientId, API_CLIENT_ID);
  const role = await fetch(`${realm}/clients/${api.id}/roles/${REQUIRED_SCOPE}`, { headers });
  assert.equal(role.status, 200);
  const mapping = JSON.stringify([await role.json()]);
  return await Promise.all(handoverOperators.map(async (person) => {
    const created = await fetch(realm + '/users', {
      method: 'POST', headers,
      body: JSON.stringify({ username: person.email, email: person.email, emailVerified: true, enabled: true,
        firstName: person.label, lastName: 'Fixture', credentials: [{ type: 'password', value: person.password, temporary: false }] }),
    });
    assert.equal(created.status, 201, 'Could not prepare the local handover reviewer');
    const subject = new URL(created.headers.get('Location')!).pathname.split('/').at(-1);
    assert.ok(subject);
    const assigned = await fetch(`${realm}/users/${subject}/role-mappings/clients/${api.id}`, {
      method: 'POST', headers, body: mapping,
    });
    assert.equal(assigned.status, 204, 'Could not grant local operator sign-in');
    return { ...person, subject };
  }));
}
