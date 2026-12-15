import assert from 'node:assert/strict';
import { test } from 'node:test';
import { customerOpenBao, type RailwayGrantRecord } from '../../../packages/deployments/src/hosting/customer-openbao.ts';
import { customerRailwayOAuth } from '../../../packages/deployments/src/hosting/customer-railway-oauth.ts';
import { encryptRailwayWorkspaceToken } from '../../../packages/workspaces/src/recovery-crypto.ts';

const workspaceId = 'fixture-hosting-workspace';
const teamId = 'fixture-local-team';
const first = 'fixture-workspace-token-first';
const second = 'fixture-workspace-token-second';
const third = 'fixture-workspace-token-third';
const account = 'fixture-personal-account-token';
const wrong = 'fixture-wrong-workspace-token';

function fixture() {
  let grant: RailwayGrantRecord | undefined;
  let version = 0;
  let outage = false;
  const revoked = new Set<string>();
  const { publicKey, decryptHandoff } = customerOpenBao('http://127.0.0.1:8200', 'fixture-vault', '/unused');
  const vault = {
    decryptHandoff,
    async readGrant() { return { grant, version }; },
    async writeGrant(next: RailwayGrantRecord, expected: number) {
      assert.equal(expected, version, 'Vault requires compare-and-set');
      grant = next;
      version++;
    },
    async readRailwayClient() { return { version: 0, grant: undefined }; },
    async writeRailwayClient() { assert.fail('Workspace tokens do not register an OAuth client'); },
  };
  const request: typeof fetch = async (input, init) => {
    assert.equal(String(input), 'https://backboard.railway.com/graphql/v2');
    assert.equal(init?.redirect, 'error');
    if (outage) return new Response('temporarily unavailable', { status: 503 });
    const token = new Headers(init?.headers).get('authorization')?.slice(7) ?? '';
    const denied = () => Response.json({ errors: [{ message: 'Not Authorized' }] });
    if (revoked.has(token)) return denied();
    const { query, variables } = JSON.parse(String(init?.body));
    if (query.includes('me { id }')) {
      return token === account ? Response.json({ data: { me: { id: 'fixture-personal-account' } } }) : denied();
    }
    assert.match(query, /apiToken \{ workspaces \{ id \} \}/);
    if (variables) assert.equal(variables.workspaceId, workspaceId);
    const id = token === wrong ? 'different-workspace' : workspaceId;
    return Response.json({ data: { workspace: { id }, apiToken: { workspaces: [{ id }] } } });
  };
  const access = customerRailwayOAuth({ callback: 'https://fixture.example.test/api/v1/railway/callback', workspaceId }, vault, request);
  async function envelope(token: string, key: string, target = workspaceId) {
    return { workspaceId: target, requestKey: key, encryptedHandoff: await encryptRailwayWorkspaceToken(publicKey, {
      teamId, workspaceId: target, requestKey: key,
    }, token) };
  }
  return { access, envelope, vault, revoked, setOutage: (value: boolean) => { outage = value; } };
}

test('workspace token handoff is scoped, rejects account tokens, and survives failed replacement', async () => {
  const { access, envelope, vault, setOutage } = fixture();
  const original = await envelope(first, 'first-token-request');
  assert.equal(await access.setWorkspaceToken('different-team', original), 'refused');
  assert.equal(await access.setWorkspaceToken(teamId, { ...original, requestKey: 'different-request' }), 'refused');
  assert.equal(await access.setWorkspaceToken(teamId, await envelope(wrong, 'wrong-workspace-request')), 'refused');
  assert.equal(await access.setWorkspaceToken(teamId, await envelope(account, 'personal-account-request')), 'refused');
  assert.equal((await vault.readGrant()).version, 0);
  assert.equal(await access.setWorkspaceToken(teamId, original), 'verified');
  assert.equal(await access.setWorkspaceToken(teamId, original), 'verified');
  assert.equal(await access.setWorkspaceToken(teamId, await envelope(second, original.requestKey)), 'conflict');
  assert.deepEqual(await access.credential(), { token: first, workspaceId });
  assert.equal(await access.connection(), 'connected');
  await assert.rejects(access.begin(), /Replace the workspace token/);
  setOutage(true);
  assert.equal(await access.setWorkspaceToken(teamId, await envelope(second, 'service-outage-replacement')), 'unavailable');
  assert.equal((await vault.readGrant()).version, 1);
  setOutage(false);
  assert.equal((await access.connectionDetails())?.details.method, 'workspace_token');
  assert.deepEqual(await access.credential(), { token: first, workspaceId });
});

test('replacement and disconnect preserve custody and verify provider revocation', async () => {
  const { access, envelope, vault, revoked } = fixture();
  assert.equal(await access.setWorkspaceToken(teamId, await envelope(first, 'first-token-request')), 'verified');
  const swaps = await Promise.all([second, third].map(async (token) =>
    access.setWorkspaceToken(teamId, await envelope(token, token + '-request'))));
  assert.deepEqual(swaps.sort(), ['conflict', 'verified']);
  const { token: active } = await access.credential();
  assert.ok(active === second || active === third);
  const before = await access.connectionDetails();
  assert.equal(before && 'access' in before && before.details.rotation, 'action_needed');
  assert.equal(await access.disconnect(2, workspaceId, 'fixture-review'), 'revoke_in_railway');
  revoked.add(first);
  revoked.add(active);
  assert.equal(await access.disconnect(2, workspaceId, 'fixture-review'), 'revoked');
  assert.equal(await access.connection(), 'revoked');
  assert.deepEqual((await vault.readGrant()).grant, { disconnectedBy: 'fixture-review' });
});
