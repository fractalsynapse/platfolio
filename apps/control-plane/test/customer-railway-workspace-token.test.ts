import assert from 'node:assert/strict';
import { test } from 'node:test';
import { customerOpenBao, type RailwayGrantRecord } from '../../../packages/deployments/src/hosting/customer-openbao.ts';
import { customerRailwayWorkspaceTokens } from '../../../packages/deployments/src/hosting/customer-railway-workspace-token.ts';
import { customerRailwayOAuth } from '../../../packages/deployments/src/hosting/customer-railway-oauth.ts';
import { encryptRailwayWorkspaceToken, encryptRailwayWorkspaceTokenReview } from '../../../packages/workspaces/src/recovery-crypto.ts';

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
  let workspaceName = 'Fixture Railway';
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
    const id = token === wrong ? 'different-workspace' : workspaceId;
    if (query.includes('apiToken')) assert.match(query, /apiToken \{ workspaces \{ id \} \}/);
    if (query.includes('workspace(workspaceId:') && !query.includes('apiToken')) assert.equal(variables.workspaceId, id);
    return Response.json({ data: { workspace: { id, name: workspaceName }, apiToken: { workspaces: [{ id }] } } });
  };
  const access = customerRailwayOAuth({ callback: 'https://fixture.example.test/api/v1/railway/callback', workspaceId }, vault, request);
  async function envelope(token: string, key: string, target = workspaceId) {
    return { workspaceId: target, requestKey: key, encryptedHandoff: await encryptRailwayWorkspaceToken(publicKey, {
      teamId, workspaceId: target, requestKey: key,
    }, token) };
  }
  const review = customerRailwayWorkspaceTokens('', vault, request);
  const address = { installationId: 'fixture-installation', session: '4'.repeat(64) };
  const release = 'fixture-release';
  async function prepare(token: string, requestKey: string, action: 'connect' | 'replace') {
    const input = { ...address, action, requestKey };
    return review.prepare(teamId, release, { ...input,
      encryptedHandoff: await encryptRailwayWorkspaceTokenReview(publicKey, { teamId, ...input }, token) });
  }
  return { access, envelope, vault, revoked, review, address, release, prepare,
    setOutage: (value: boolean) => { outage = value; }, rename: (name: string) => { workspaceName = name; } };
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


test('discovery names the token’s workspace before writing and pins its ID through replacement', async () => {
  const { access, vault, review, address, release, prepare, rename } = fixture();
  assert.equal(await prepare(account, 'account-token-review', 'connect'), 'refused');
  const proposed = await prepare(first, 'first-token-review', 'connect');
  assert.equal(typeof proposed, 'object');
  if (typeof proposed !== 'object') assert.fail('Expected a review');
  assert.equal(proposed.workspaceName, 'Fixture Railway');
  assert.equal('workspaceId' in proposed, false);
  assert.equal((await vault.readGrant()).version, 0);
  const confirmation = { ...address, reviewId: proposed.id, digest: proposed.digest,
    decision: 'confirm' as const, requestKey: 'first-confirm-request' };
  assert.equal(await review.decide('changed-release', confirmation), 'stale');
  assert.equal(await review.decide(release, { ...confirmation, session: '5'.repeat(64) }), 'stale');
  assert.equal(await review.decide(release, confirmation), 'verified');
  assert.equal(await review.decide(release, confirmation), 'verified');
  assert.equal((await vault.readGrant()).version, 1);
  assert.deepEqual(await access.credential(), { token: first, workspaceId });
  assert.equal(await prepare(wrong, 'different-id-review', 'replace'), 'wrong_workspace');
  assert.deepEqual(await access.credential(), { token: first, workspaceId });
  rename('Renamed Railway');
  const replacement = await prepare(second, 'second-token-review', 'replace');
  if (typeof replacement !== 'object') assert.fail('Expected a replacement review');
  assert.equal(replacement.workspaceName, 'Renamed Railway');
  assert.equal(await review.decide(release, { ...confirmation, reviewId: replacement.id,
    digest: replacement.digest, requestKey: 'second-confirm-request' }), 'verified');
  assert.deepEqual(await access.credential(), { token: second, workspaceId });
  assert.equal((await review.current())?.details.workspaceName, 'Renamed Railway');
});

test('canceled, stale and concurrent reviews cannot promote an unconfirmed token', async () => {
  const { vault, review, address, release, prepare, rename } = fixture();
  const firstReview = await prepare(first, 'first-cancel-review', 'connect');
  if (typeof firstReview !== 'object') assert.fail('Expected a review');
  const cancel = { ...address, reviewId: firstReview.id, digest: firstReview.digest,
    decision: 'cancel' as const, requestKey: 'cancel-railway-review' };
  assert.equal(await review.decide(release, cancel), 'canceled');
  assert.equal(await review.decide(release, cancel), 'canceled');
  assert.equal(await review.decide(release, { ...cancel, decision: 'confirm' }), 'stale');
  const stale = await prepare(first, 'first-stale-review', 'connect');
  if (typeof stale !== 'object') assert.fail('Expected a review');
  rename('Changed during review');
  assert.equal(await review.decide(release, { ...cancel, reviewId: stale.id,
    digest: stale.digest, decision: 'confirm' }), 'stale');
  assert.equal((await vault.readGrant()).version, 0);
  const candidates = await Promise.all([prepare(first, 'concurrent-review-one', 'connect'),
    prepare(second, 'concurrent-review-two', 'connect')]);
  const decisions = await Promise.all(candidates.map((candidate, index) => {
    if (typeof candidate !== 'object') assert.fail('Expected a concurrent review');
    return review.decide(release, { ...address, reviewId: candidate.id, digest: candidate.digest,
      requestKey: 'concurrent-confirmation-' + index, decision: 'confirm' });
  }));
  assert.deepEqual(decisions.sort(), ['conflict', 'verified']);
  assert.equal((await vault.readGrant()).version, 1);
});
