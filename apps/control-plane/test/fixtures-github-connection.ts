import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { githubConnectionName } from '../../../packages/contracts/src/github-connection.ts';

export const githubFixtureCode = 'ef'.repeat(20);
export const githubFixtureAccount = 'platfolio-fixtures';
export const githubFixtureSlug = 'platfolio-spoke-fixture';
export const githubFixtureRepo = githubFixtureAccount + '/source-fixture';

export function githubConnectionFixture(siteOrigin: string, getState: () => string) {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const calls = { conversions: 0, tokens: 0, revoked: 0, removals: 0 };
  const scope = { installation: 'none' as 'none' | 'all' | 'selected' | 'suspended', owner: githubFixtureAccount, removalDelayed: false, updatedAt: '2026-12-05T00:00:00Z' };
  const account = () => ({ login: scope.owner, type: 'Organization' });
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    assert.equal(url.origin, 'https://api.github.com');
    assert.equal(init?.redirect, 'error');
    const authorization = new Headers(init?.headers).get('authorization');
    if (url.pathname === '/app-manifests/' + githubFixtureCode + '/conversions') {
      assert.equal(init?.method, 'POST');
      assert.equal(authorization, null);
      calls.conversions++;
      return Response.json({ id: 27, slug: githubFixtureSlug, client_id: 'fixture-client',
        client_secret: 'fixture-unused-secret', pem });
    }
    if (url.pathname.startsWith('/app')) assert.match(authorization ?? '', /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
    if (url.pathname === '/app') return Response.json({ id: 27, slug: githubFixtureSlug,
      name: githubConnectionName(siteOrigin, getState()), owner: account(), external_url: siteOrigin, public: false });
    if (url.pathname === '/app/installations') return Response.json(scope.installation === 'none' ? [] : [{
      id: 42, account: account(), app_id: 27, repository_selection: scope.installation === 'all' ? 'all' : 'selected',
      updated_at: scope.updatedAt, suspended_at: scope.installation === 'suspended' ? '2026-12-05T00:00:00Z' : null,
    }]);
    if (url.pathname === '/app/installations/42' && init?.method === 'DELETE') {
      calls.removals++;
      if (!scope.removalDelayed) scope.installation = 'none';
      return new Response(null, { status: 202 });
    }
    if (url.pathname === '/app/installations/42/access_tokens') {
      assert.deepEqual(JSON.parse(String(init?.body)), { permissions: { metadata: 'read' } });
      calls.tokens++;
      return Response.json({ token: 'fixture-repository-token', expires_at: '2099-01-01T00:00:00Z', repository_selection: 'selected' });
    }
    assert.equal(authorization, 'Bearer fixture-repository-token');
    if (url.pathname === '/installation/repositories') return Response.json({ total_count: 1, repositories: [{ full_name: githubFixtureRepo }] });
    assert.equal(url.pathname, '/installation/token');
    assert.equal(init?.method, 'DELETE');
    calls.revoked++;
    return new Response(null, { status: 204 });
  };
  return { fetcher, calls, scope, pem };
}
