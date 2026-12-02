import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { test } from 'node:test';
import { githubSupportIssues } from '../src/support-issues.ts';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const config = { appId: 11, installationId: 22, repositoryId: 33, repository: 'platfolio-fixtures/support',
  privateKeyPem: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString() };
const marker = '<!-- platfolio-support:synthetic-marker -->';
const approved = { title: 'Preserve checkout preferences', summary: 'Keep the selected options when opening checkout.' };
const fixture = { number: 8, title: approved.title, body: approved.summary + '\n\n' + marker, state: 'open' };

test('issue operations use an exact GitHub App repository grant and verify the configured repository', async () => {
  const calls: string[] = [];
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    calls.push(method + ' ' + url.pathname + url.search);
    assert.equal(url.origin, 'https://api.github.com');
    assert.equal(init?.redirect, 'error');
    const authorization = new Headers(init?.headers).get('authorization');
    if (url.pathname === '/app/installations/22/access_tokens') {
      assert.match(authorization!, /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
      assert.deepEqual(JSON.parse(String(init?.body)), { repository_ids: [33], permissions: { issues: 'write' } });
      return Response.json({ token: 'test-installation', expires_at: '2027-01-05T12:00:00.000Z' }, { status: 201 });
    }
    assert.equal(authorization, 'Bearer test-installation');
    if (url.pathname === '/installation/token') return new Response(null, { status: 204 });
    const base = '/repos/' + config.repository;
    if (url.pathname === base) return Response.json({ id: 33, full_name: config.repository, has_issues: true });
    if (url.pathname === base + '/issues/8') return Response.json(fixture);
    assert.equal(url.pathname, base + '/issues');
    if (method === 'POST') {
      assert.deepEqual(JSON.parse(String(init?.body)), { title: approved.title, body: fixture.body });
      return Response.json(fixture, { status: 201 });
    }
    assert.equal(url.searchParams.get('state'), 'all');
    if (url.searchParams.get('page') === '1') {
      return Response.json([{ ...fixture, number: 7, pull_request: {} }], {
        headers: { link: '<https://api.github.com/ignored>; rel="next"' },
      });
    }
    return Response.json([fixture]);
  };
  const repository = githubSupportIssues(config, transport);
  await repository.use(async issues => {
    assert.deepEqual((await issues.list()).map(issue => issue.number), [8]);
    assert.equal((await issues.create(approved, marker)).number, 8);
    assert.equal((await issues.get(8))?.body, fixture.body);
  });
  assert.deepEqual(calls, [
    'POST /app/installations/22/access_tokens', 'GET /repos/platfolio-fixtures/support',
    'GET /repos/platfolio-fixtures/support/issues?state=all&per_page=100&page=1',
    'GET /repos/platfolio-fixtures/support/issues?state=all&per_page=100&page=2',
    'POST /repos/platfolio-fixtures/support/issues', 'GET /repos/platfolio-fixtures/support/issues/8',
    'DELETE /installation/token',
  ]);
});

test('a new repository using the old name loses access before any issue request', async () => {
  let revoked = false;
  const repository = githubSupportIssues(config, async input => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith('/access_tokens')) return Response.json({ token: 'test-installation', expires_at: '2027-01-05T12:00:00.000Z' });
    if (path === '/installation/token') {
      revoked = true;
      return new Response(null, { status: 204 });
    }
    assert.equal(path, '/repos/' + config.repository);
    return Response.json({ id: 34, full_name: config.repository, has_issues: true });
  });
  await assert.rejects(repository.use(() => assert.fail('Unexpected repository access')), /could not complete/);
  assert.equal(revoked, true);
});
