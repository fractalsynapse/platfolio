import assert from 'node:assert/strict';
import { test } from 'node:test';
import { customerGithubConnection, type GithubAppGrant } from '../../../scripts/customer-github-connection.ts';
import { githubConnectionFixture, githubFixtureAccount, githubFixtureCode, githubFixtureRepo, githubFixtureSlug }
  from './fixtures-github-connection.ts';

test('the spoke binds the GitHub App to the authorized manifest and checks selected repositories', async () => {
  const siteOrigin = 'https://spoke.fixture.test';
  const state = 'a'.repeat(43);
  const input = { code: githubFixtureCode, state, siteOrigin, account: githubFixtureAccount, kind: 'organization' as const };
  const fixture = githubConnectionFixture(siteOrigin, () => state);
  let grant: GithubAppGrant | undefined;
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
  assert.equal(grant?.privateKeyPem, fixture.pem);
  assert.equal(version, 1);
  assert.deepEqual(await connection.status(), { status: 'pending', slug: githubFixtureSlug });
  fixture.scope.installation = 'all';
  assert.deepEqual(await connection.status(), { status: 'failed', slug: githubFixtureSlug });
  fixture.scope.installation = 'suspended';
  assert.deepEqual(await connection.status(), { status: 'expired', slug: githubFixtureSlug });
  assert.deepEqual(fixture.calls, { conversions: 4, tokens: 0, revoked: 0 });
  fixture.scope.installation = 'selected';
  assert.deepEqual(await connection.status(), { status: 'verified', slug: githubFixtureSlug, repositories: [githubFixtureRepo] });
  assert.deepEqual(fixture.calls, { conversions: 4, tokens: 1, revoked: 1 });
});
