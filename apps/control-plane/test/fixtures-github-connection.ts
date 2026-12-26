import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { githubConnectionName } from '../../../packages/contracts/src/github-connection.ts';

export const githubFixtureCode = 'ef'.repeat(20);
export const githubFixtureAccount = 'platfolio-fixtures';
export const githubFixtureSlug = 'platfolio-spoke-fixture';
export const githubFixtureRepo = githubFixtureAccount + '/source-fixture';
export const githubFixtureCreatedRepo = githubFixtureAccount + '/organization-starter';
export const githubFixtureCommit = 'a'.repeat(40);
export const githubFixtureNextCommit = 'c'.repeat(40);
export const githubFixtureUpdateCommit = 'd'.repeat(40);
export const githubFixtureTag = '0.1.0';
export const githubFixtureNextTag = '0.1.1';
export const githubFixtureUpdateTag = '0.1.2';
const tagged = new Map([[githubFixtureTag, githubFixtureCommit], [githubFixtureNextTag, githubFixtureNextCommit],
  [githubFixtureUpdateTag, githubFixtureUpdateCommit]]);
export const githubFixtureCompose = ['services:', '  web:', '    build: .', '    ports: [8080:8080]',
  '    volumes: [assets:/srv/assets]', 'volumes:', '  assets:', '# Selected GitHub file', ''].join('\r\n');
const workflow = [
  'name: Build', 'run-name: Platfolio build ${{ inputs.build_id }}', 'on:', '  workflow_dispatch:', '    inputs:',
  '      build_id: { type: string, required: true }', '      source_commit: { type: string, required: true }', 'jobs: {}',
].join('\n');

export function githubConnectionFixture(siteOrigin: string, getState: () => string) {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const calls = { conversions: 0, tokens: 0, revoked: 0, removals: 0 };
  const builds = new Map<number, { title: string; commit: string }>();
  const buildBehavior = { dropDispatchResponse: false, head: githubFixtureCommit, wrongHead: false, advanceSource: false };
  const visibility = { anonymousStatus: 404 };
  const scope = { installation: 'none' as 'none' | 'all' | 'selected' | 'suspended', owner: githubFixtureAccount,
    removalDelayed: false, repositoryCreation: false, updatedAt: '2026-12-05T00:00:00Z' };
  const organizationId = 404;
  const createdRepositoryId = 124;
  let created: { description: string; visibility: string } | undefined;
  const account = () => ({ login: scope.owner, type: 'Organization', ...(scope.repositoryCreation ? { id: organizationId } : {}) });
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
    if (url.pathname === '/apps/' + githubFixtureSlug) {
      assert.equal(authorization, null);
      return new Response(null, { status: visibility.anonymousStatus });
    }
    if (url.pathname.startsWith('/app')) assert.match(authorization ?? '', /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
    if (url.pathname === '/app') return Response.json({ id: 27, slug: githubFixtureSlug,
      name: githubConnectionName(siteOrigin, getState()), owner: account(), external_url: siteOrigin });
    if (url.pathname === '/app/installations') return Response.json(scope.installation === 'none' ? [] : [{
      id: 42, account: account(), app_id: 27, repository_selection: scope.installation === 'all' ? 'all' : 'selected',
      updated_at: scope.updatedAt, suspended_at: scope.installation === 'suspended' ? '2026-12-05T00:00:00Z' : null,
      ...(scope.repositoryCreation ? { permissions: { repository_creation: 'write' } } : {}),
    }]);
    if (url.pathname === '/app/installations/42' && init?.method === 'DELETE') {
      calls.removals++;
      if (!scope.removalDelayed) scope.installation = 'none';
      return new Response(null, { status: 202 });
    }
    if (url.pathname === '/app/installations/42/access_tokens') {
      const body = JSON.parse(String(init?.body)) as { repository_ids?: number[]; permissions: Record<string, string> };
      if (body.permissions.contents === 'write') {
        const repositoryId = created && body.repository_ids?.[0] === createdRepositoryId ? createdRepositoryId : 123;
        assert.deepEqual(body, { repository_ids: [repositoryId], permissions: { contents: 'write', workflows: 'write' } });
      } else if (body.permissions.repository_creation) {
        assert.equal(scope.repositoryCreation, true);
        assert.deepEqual(body, { permissions: { repository_creation: 'write' } });
      } else if (body.permissions.actions) {
        assert.ok(['read', 'write'].includes(body.permissions.actions));
        assert.deepEqual(body, { repository_ids: [123], permissions: { actions: body.permissions.actions, contents: 'read' } });
      } else if (body.permissions.contents) assert.deepEqual(body, { repository_ids: [123], permissions: { contents: 'read' } });
      else assert.deepEqual(body, { permissions: { metadata: 'read' } });
      calls.tokens++;
      return Response.json({ token: 'fixture-repository-token', expires_at: '2099-01-01T00:00:00Z', repository_selection: 'selected' });
    }
    assert.equal(authorization, 'Bearer fixture-repository-token');
    if (url.pathname === '/installation/repositories') {
      const repositories = [{ id: 123, full_name: githubFixtureRepo }];
      if (created) repositories.push({ id: createdRepositoryId, full_name: githubFixtureCreatedRepo });
      return Response.json({ total_count: repositories.length, repositories });
    }
    const createdDetails = () => ({ ...created!, id: createdRepositoryId, full_name: githubFixtureCreatedRepo, default_branch: 'main',
      owner: { id: organizationId } });
    if (scope.repositoryCreation && url.pathname === '/repos/' + githubFixtureCreatedRepo) {
      return created ? Response.json(createdDetails()) : new Response(null, { status: 404 });
    }
    if (scope.repositoryCreation && url.pathname === '/orgs/' + githubFixtureAccount + '/repos') {
      assert.equal(init?.method, 'POST');
      const body = JSON.parse(String(init?.body)) as { name: string; description: string; private: boolean; auto_init: boolean };
      assert.equal(body.name, 'organization-starter');
      assert.equal(body.private, true);
      assert.equal(body.auto_init, false);
      assert.match(body.description, /^Created with Platfolio · [a-f0-9-]{36}$/);
      if (created) return new Response(null, { status: 422 });
      created = { description: body.description, visibility: 'private' };
      return Response.json(createdDetails(), { status: 201 });
    }
    const contentPath = '/repos/' + githubFixtureRepo;
    if (url.pathname === contentPath) return Response.json({ id: 123, full_name: githubFixtureRepo,
      default_branch: 'main', archived: false, disabled: false });
    if (url.pathname === contentPath + '/tags') return Response.json([...tagged.keys()].reverse().map((name) => ({ name })));
    if (url.pathname === contentPath + '/git/tags/' + '4'.repeat(40)) {
      return Response.json({ object: { sha: githubFixtureNextCommit, type: 'commit' } });
    }
    if (url.pathname.startsWith(contentPath + '/git/ref/tags/')) {
      const tag = decodeURIComponent(url.pathname.split('/').at(-1)!);
      const commit = tagged.get(tag);
      const resolved = tag === githubFixtureTag && buildBehavior.head === 'b'.repeat(40) ? buildBehavior.head : commit;
      const object = tag === githubFixtureNextTag ? { sha: '4'.repeat(40), type: 'tag' } : { sha: resolved, type: 'commit' };
      return resolved ? Response.json({ ref: 'refs/tags/' + tag, object }) : new Response(null, { status: 404 });
    }
    if (url.pathname.startsWith(contentPath + '/git/commits/')) {
      const commit = url.pathname.split('/').at(-1);
      return commit === buildBehavior.head || [...tagged.values()].includes(commit ?? '') ? Response.json({ sha: commit })
        : Response.json({ message: 'Not Found' }, { status: 404 });
    }
    if (url.pathname === contentPath + '/commits/main') return Response.json({ sha: buildBehavior.head });
    if (url.pathname.startsWith(contentPath + '/actions/')) {
      assert.equal(new Headers(init?.headers).get('x-github-api-version'), '2026-03-10');
      const begin = contentPath + '/actions/workflows/build.yaml/';
      const run = (id: number) => ({ id, run_attempt: 1, head_sha: buildBehavior.wrongHead ? 'b'.repeat(40) : builds.get(id)!.commit,
        repository: { id: 123 }, head_repository: { id: 123 }, event: 'workflow_dispatch', path: '.github/workflows/build.yaml@main',
        display_title: 'Platfolio build ' + builds.get(id)!.title, status: 'completed', conclusion: id === 1 ? 'failure' : 'success' });
      if (url.pathname === begin + 'dispatches') {
        const body = JSON.parse(String(init?.body));
        assert.equal(body.ref, 'refs/tags/' + [...tagged].find(([, commit]) => commit === body.inputs.source_commit)?.[0]);
        assert.match(body.inputs.build_id, /^[a-f0-9-]{36}-\d+$/);
        const id = builds.size + 1;
        builds.set(id, { title: body.inputs.build_id, commit: body.inputs.source_commit });
        if (buildBehavior.advanceSource && id === 2) buildBehavior.head = githubFixtureNextCommit;
        if (buildBehavior.advanceSource && id === 3) buildBehavior.head = githubFixtureUpdateCommit;
        if (buildBehavior.dropDispatchResponse) return new Response(null, { status: 502 });
        return Response.json({ workflow_run_id: id });
      }
      if (url.pathname === begin + 'runs') {
        const commit = url.searchParams.get('head_sha');
        const ids = [...builds].filter(([, build]) => build.commit === commit).map(([id]) => id);
        return Response.json({ total_count: ids.length, workflow_runs: ids.map(run) });
      }
      const id = Number(url.pathname.split('/').at(-1));
      return builds.has(id) ? Response.json(run(id)) : new Response(null, { status: 404 });
    }
    if (url.pathname === contentPath + '/contents/infra/.platfolio/hosting.yaml') {
      return Response.json({ message: 'Not Found' }, { status: 404 });
    }
    if ([contentPath + '/contents/infra/compose.yaml', contentPath + '/contents/.github/workflows/build.yaml'].includes(url.pathname)) {
      assert.ok([...tagged.values(), buildBehavior.head].includes(url.searchParams.get('ref') ?? ''));
      const path = url.pathname.slice((contentPath + '/contents/').length);
      const bytes = Buffer.from(path === 'infra/compose.yaml' ? githubFixtureCompose : workflow);
      const sha = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
      return Response.json({ path, type: 'file', encoding: 'base64', sha,
        size: bytes.length, content: bytes.toString('base64') });
    }
    assert.equal(url.pathname, '/installation/token');
    assert.equal(init?.method, 'DELETE');
    calls.revoked++;
    return new Response(null, { status: 204 });
  };
  return { fetcher, calls, scope, pem, builds, buildBehavior, visibility };
}
