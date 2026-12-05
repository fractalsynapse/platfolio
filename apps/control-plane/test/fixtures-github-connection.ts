import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { githubConnectionName } from '../../../packages/contracts/src/github-connection.ts';

export const githubFixtureCode = 'ef'.repeat(20);
export const githubFixtureAccount = 'platfolio-fixtures';
export const githubFixtureSlug = 'platfolio-spoke-fixture';
export const githubFixtureRepo = githubFixtureAccount + '/source-fixture';
export const githubFixtureCommit = 'a'.repeat(40);
export const githubFixtureCompose = 'services:\r\n  web:\r\n    build: .\r\n    ports: [8080:8080]\r\n# Selected GitHub file\r\n';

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
      const body = JSON.parse(String(init?.body)) as { permissions: Record<string, string> };
      if (body.permissions.contents === 'write') {
        assert.deepEqual(body, { repository_ids: [123], permissions: { contents: 'write', workflows: 'write' } });
      } else if (body.permissions.contents) assert.deepEqual(body, { repository_ids: [123], permissions: { contents: 'read' } });
      else assert.deepEqual(body, { permissions: { metadata: 'read' } });
      calls.tokens++;
      return Response.json({ token: 'fixture-repository-token', expires_at: '2099-01-01T00:00:00Z', repository_selection: 'selected' });
    }
    assert.equal(authorization, 'Bearer fixture-repository-token');
    if (url.pathname === '/installation/repositories') return Response.json({ total_count: 1, repositories: [{ id: 123, full_name: githubFixtureRepo }] });
    const contentPath = '/repos/' + githubFixtureRepo;
    if (url.pathname === contentPath) return Response.json({ id: 123, full_name: githubFixtureRepo,
      default_branch: 'main', archived: false, disabled: false });
    if (url.pathname.startsWith(contentPath + '/git/commits/')) {
      return url.pathname.endsWith('/' + githubFixtureCommit) ? Response.json({ sha: githubFixtureCommit })
        : Response.json({ message: 'Not Found' }, { status: 404 });
    }
    if (url.pathname === contentPath + '/contents/infra/compose.yaml') {
      assert.equal(url.searchParams.get('ref'), githubFixtureCommit);
      const bytes = Buffer.from(githubFixtureCompose);
      const sha = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
      return Response.json({ path: 'infra/compose.yaml', type: 'file', encoding: 'base64', sha,
        size: bytes.length, content: bytes.toString('base64') });
    }
    assert.equal(url.pathname, '/installation/token');
    assert.equal(init?.method, 'DELETE');
    calls.revoked++;
    return new Response(null, { status: 204 });
  };
  return { fetcher, calls, scope, pem };
}
