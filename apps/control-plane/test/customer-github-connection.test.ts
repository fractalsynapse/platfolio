import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { customerGithubConnection, type GithubGrantRecord } from '../../../packages/deployments/src/hosting/customer-github-connection.ts';
import { githubConnectionFixture, githubFixtureAccount, githubFixtureCode, githubFixtureCommit, githubFixtureNextCommit, githubFixtureNextTag, githubFixtureTag, githubFixtureUpdateTag, githubFixtureCompose, githubFixtureRepo, githubFixtureSlug }
  from './fixtures-github-connection.ts';

test('the spoke binds the GitHub App to the authorized manifest and checks selected repositories', async () => {
  const siteOrigin = 'https://spoke.fixture.test';
  const state = 'a'.repeat(43);
  const input = { code: githubFixtureCode, state, siteOrigin, account: githubFixtureAccount, kind: 'organization' as const };
  const fixture = githubConnectionFixture(siteOrigin, () => state);
  let grant: GithubGrantRecord | undefined;
  let version = 0;
  const connection = customerGithubConnection({
    readGithubGrant: async () => ({ grant, version }),
    writeGithubGrant: async (next, cas) => {
      assert.equal(cas, version);
      grant = next;
      version++;
    },
  }, fixture.fetcher);
  assert.deepEqual(await connection.status(), { status: 'pending' });
  assert.equal(await connection.register({ ...input, state: 'b'.repeat(43) }), false);
  assert.equal(await connection.register({ ...input, account: 'another-account' }), false);
  assert.equal(await connection.register({ ...input, siteOrigin: 'https://another.fixture.test' }), false);
  assert.equal(version, 0);
  assert.deepEqual(await Promise.all([connection.register(input), connection.register(input)]), [true, false]);
  assert.equal(await connection.register(input), false);
  assert.ok(grant && 'privateKeyPem' in grant);
  assert.equal(grant.privateKeyPem, fixture.pem);
  assert.equal(version, 1);
  assert.deepEqual(await connection.status(), { status: 'pending', slug: githubFixtureSlug });
  fixture.scope.installation = 'all';
  assert.deepEqual(await connection.status(), { status: 'failed', slug: githubFixtureSlug });
  fixture.scope.installation = 'suspended';
  assert.deepEqual(await connection.status(), { status: 'expired', slug: githubFixtureSlug });
  assert.deepEqual(fixture.calls, { conversions: 4, tokens: 0, revoked: 0, removals: 0 });
  fixture.scope.installation = 'selected';
  assert.deepEqual(await connection.status(), { status: 'verified', slug: githubFixtureSlug, repositories: [githubFixtureRepo] });
  assert.deepEqual(fixture.calls, { conversions: 4, tokens: 1, revoked: 1, removals: 0 });

  const change = await connection.disconnectTarget();
  assert.ok(change);
  assert.deepEqual(change.repositories, [githubFixtureRepo]);
  const inputForDisconnect = { ...change, planId: randomUUID() };
  fixture.scope.updatedAt = '2026-12-05T12:00:00Z';
  assert.equal(await connection.disconnect(inputForDisconnect), 'stale');
  assert.equal(fixture.calls.removals, 0);
  fixture.scope.updatedAt = '2026-12-05T00:00:00Z';
  fixture.scope.removalDelayed = true;
  assert.equal(await connection.disconnect(inputForDisconnect), 'unavailable');
  assert.equal(version, 1);
  fixture.scope.installation = 'none';
  assert.equal(await connection.disconnect(inputForDisconnect), 'revoked');
  assert.equal(await connection.disconnect(inputForDisconnect), 'revoked');
  assert.equal(fixture.calls.removals, 1);
  assert.equal(version, 2);
  assert.deepEqual(grant, { disconnectedBy: inputForDisconnect.planId });
  assert.deepEqual(await connection.status(), { status: 'revoked' });
  assert.equal(await connection.register(input), true);
  assert.equal(await connection.disconnect(inputForDisconnect), 'stale');
  assert.equal(version, 3);
});

test('the spoke lists scoped tags and reads unchanged Compose at the exact tagged commit', async () => {
  const fixture = githubConnectionFixture('https://spoke.fixture.test', () => 'a'.repeat(43));
  const connection = customerGithubConnection({
    readGithubGrant: async () => ({ version: 1, grant: { appId: 27, slug: githubFixtureSlug,
      privateKeyPem: fixture.pem, account: githubFixtureAccount, kind: 'organization' } }),
    writeGithubGrant: async () => { throw new Error('Cannot change the grant during source inspection'); },
  }, fixture.fetcher);
  fixture.scope.installation = 'selected';
  assert.deepEqual(await connection.listTags({ repository: githubFixtureRepo, page: 1, limit: 30 }), {
    items: [githubFixtureUpdateTag, githubFixtureNextTag, githubFixtureTag], hasNext: false,
  });
  assert.equal(await connection.listTags({ repository: 'platfolio-fixtures/ungranted', page: 1, limit: 30 }), undefined);
  const tagged = await connection.readCompose({ repository: githubFixtureRepo, tag: githubFixtureNextTag, composePath: 'infra/compose.yaml' });
  assert.deepEqual(tagged, { repository: githubFixtureRepo, tag: githubFixtureNextTag, commit: githubFixtureNextCommit,
    composePath: 'infra/compose.yaml', text: githubFixtureCompose });
  const withDefaults = await connection.readCompose({ repository: githubFixtureRepo, tag: githubFixtureNextTag,
    composePath: 'infra/compose.yaml', hostingDefaultsPath: 'infra/.platfolio/hosting.yaml' });
  assert.deepEqual(withDefaults?.hostingDefaults, { state: 'missing', filename: 'infra/.platfolio/hosting.yaml' });
  assert.equal(withDefaults?.commit, githubFixtureNextCommit);
  const source = { repository: githubFixtureRepo, commit: githubFixtureCommit, composePath: 'infra/compose.yaml' };
  assert.deepEqual(await connection.readCompose(source), { ...source, text: githubFixtureCompose });
  assert.equal(await connection.readCompose({ ...source, repository: githubFixtureAccount + '/not-selected' }), undefined);
  assert.equal(await connection.readCompose({ ...source, commit: 'main' }), undefined);
  assert.equal(await connection.readCompose({ ...source, composePath: 'infra/../compose.yaml' }), undefined);
  assert.equal(await connection.readCompose({ ...source, commit: 'b'.repeat(40) }), undefined);
  assert.equal(fixture.calls.tokens, fixture.calls.revoked);
  fixture.scope.installation = 'all';
  assert.equal(await connection.readCompose(source), undefined);
});

test('the spoke refuses a GitHub App whose private visibility cannot be verified', async () => {
  const siteOrigin = 'https://spoke.fixture.test';
  const state = 'a'.repeat(43);
  const fixture = githubConnectionFixture(siteOrigin, () => state);
  let writes = 0;
  const connection = customerGithubConnection({
    readGithubGrant: async () => ({ version: 0, grant: undefined }),
    writeGithubGrant: async () => { writes++; },
  }, fixture.fetcher);
  const input = { code: githubFixtureCode, state, siteOrigin, account: githubFixtureAccount, kind: 'organization' as const };
  for (const status of [200, 403, 429, 503]) {
    fixture.visibility.anonymousStatus = status;
    assert.equal(await connection.register(input), false);
  }
  assert.equal(writes, 0);
});
