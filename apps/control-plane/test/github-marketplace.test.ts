import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchesPublishingWorkflow } from '../src/github-marketplace.ts';

test('publishing job claims pin the selected repository identity, workflow path, event, and commit', () => {
  const intent = { repositoryId: '456', repo: 'platfolio-fixtures/web', ref: 'refs/heads/main', commit: 'a'.repeat(40) };
  const claims = {
    repository_id: intent.repositoryId, repository: intent.repo, ref: intent.ref, sha: intent.commit,
    workflow_sha: intent.commit, workflow_ref: intent.repo + '/.github/workflows/marketplace-release.yml@' + intent.ref,
    event_name: 'repository_dispatch',
  };
  assert.ok(matchesPublishingWorkflow(claims, intent));
  for (const key of Object.keys(claims)) {
    assert.equal(matchesPublishingWorkflow({ ...claims, [key]: 'other' }, intent), false, key);
  }
});

test('GitHub consent returns to the original team and dispatches only a writable selected repository', async (t) => {
  const fetchLocal = fetch;
  const { createKernel, disposeKernel } = await import('@platfolio/kernel');
  const { createIdentityFixture, defaultIdentityConfig, signToken } = await import('@platfolio/contracts');
  const { buildCapabilities } = await import('../src/capabilities.ts');
  const fixture = createIdentityFixture();
  const workflowIssuer = 'https://token.actions.githubusercontent.com';
  const workflowKey = createIdentityFixture({ kid: 'github-actions-identity' });
  const commit = 'a'.repeat(40);
  const siteOrigin = 'https://site.example.test';
  const callback = 'https://api.example.test/api/v1/marketplace/github/callback';
  const app = await createKernel({
    provider: 'fake', identity: defaultIdentityConfig(fixture), identityKeys: [fixture.jwk], store: { driver: 'memory' },
    server: { port: 0 }, extensions: buildCapabilities({
      build: { version: null, commit, buildTime: new Date(0).toISOString() }, marketplaceEnabled: true,
      artifacts: { origin: 'https://registry.example.test', backend: 'http://registry.internal', key: 'fixture-key' },
      githubMarketplace: { clientId: 'fixture', clientSecret: 'fixture-only', appSlug: 'test-publisher', callback, siteOrigin },
    }),
  });
  t.after(() => disposeKernel(app));

  async function owner(name: string) {
    const person = await app.store.resolvePerson({ issuer: fixture.issuer, subject: name });
    assert.ok(person.ok);
    const team = await app.store.seedInstallationTeam({ id: name, name, personId: person.value.person.id });
    assert.ok(team.ok);
    return { principal: signToken(fixture, { scope: 'platfolio.user', subject: name }),
      path: '/api/v1/teams/' + team.value.id + '/marketplace/github' };
  }
  const seller = await owner('publisher');
  const outsider = await owner('outsider');
  const base = 'http://127.0.0.1:' + app.server.address.port;
  const call = (path: string, token?: string, method = 'GET', body?: object) => fetchLocal(base + path, {
    method, redirect: 'manual', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let dispatch: Record<string, unknown> | undefined;
  let challenge = '';
  t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    if (url.href === 'https://github.com/login/oauth/access_token') {
      const { createHash } = await import('node:crypto');
      assert.ok(init?.body instanceof URLSearchParams);
      assert.equal(init.body.get('redirect_uri'), callback);
      assert.equal(createHash('sha256').update(init.body.get('code_verifier') ?? '').digest('base64url'), challenge);
      return Response.json({ access_token: 'ghu_fixture' });
    }
    if (url.href === workflowIssuer + '/.well-known/jwks') return Response.json({ keys: [workflowKey.jwk] });
    assert.equal(url.origin, 'https://api.github.com');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ghu_fixture');
    if (url.pathname === '/user/installations') return Response.json({ installations: [{ id: 1 }] });
    if (url.pathname === '/user/installations/1/repositories') return Response.json({
      repositories: [
        { id: 1, full_name: 'platfolio-fixtures/web', default_branch: 'main', permissions: { push: true } },
        { id: 2, full_name: 'platfolio-fixtures/read-only', default_branch: 'main', permissions: { push: false } },
      ],
    });
    if (url.pathname.endsWith('/commits/main')) return Response.json({ sha: commit });
    if (url.pathname.endsWith('/actions/workflows/marketplace-release.yml')) {
      return Response.json({ path: '.github/workflows/marketplace-release.yml', state: 'active' });
    }
    if (url.pathname === '/repos/platfolio-fixtures/web/dispatches') {
      assert.equal(dispatch, undefined, 'a retry must not create another workflow run');
      dispatch = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(null, { status: 204 });
    }
    assert.fail('Unexpected GitHub request');
  });

  assert.equal((await call(seller.path, outsider.principal, 'POST')).status, 404);
  const start = await call(seller.path, seller.principal, 'POST');
  assert.equal(start.status, 200, await start.clone().text());
  const authorize = new URL((await start.json() as { authorizationUrl: string }).authorizationUrl);
  const state = authorize.searchParams.get('state');
  challenge = authorize.searchParams.get('code_challenge') ?? '';
  assert.ok(state && challenge);
  const finish = '/api/v1/marketplace/github/callback?code=fixture&state=' + state;
  const result = await call(finish);
  assert.equal(result.status, 303);
  assert.equal(result.headers.get('location'), siteOrigin + '/dashboard/teams/publisher/connections');
  assert.equal((await call(finish)).status, 404);
  assert.deepEqual((await (await call(seller.path, seller.principal)).json() as { repositories: unknown }).repositories,
    [{ id: '1', name: 'platfolio-fixtures/web' }]);

  const release = { repositoryId: '1', version: '0.1.1', offer: 'free',
    platform: { slug: 'fixture', title: 'Fixture', variant: 'hosted-application' } };
  assert.equal((await call(seller.path + '/releases', seller.principal, 'POST', { ...release, repositoryId: '2' })).status, 404);
  const requested = await call(seller.path + '/releases', seller.principal, 'POST', release);
  assert.equal(requested.status, 202, await requested.clone().text());
  assert.equal((await call(seller.path + '/releases', seller.principal, 'POST', release)).status, 202);
  assert.ok(dispatch);
  assert.equal((dispatch as Record<string, unknown>).event_type, 'platfolio_publish');
  const payload = (dispatch as Record<string, unknown>).client_payload as { intent_id: string };
  const uploads = '/api/v1/marketplace/github/releases/' + payload.intent_id + '/uploads';
  assert.equal((await call(uploads, seller.principal, 'POST', { version: '0.1.1' })).status, 404,
    'a hub user token cannot act as the GitHub workflow');
  function jobToken(repositoryId: string) {
    return signToken(workflowKey, {
      issuer: workflowIssuer, audience: 'platfolio-marketplace:' + payload.intent_id,
      extra: {
        iat: Math.floor(Date.now() / 1000), repository_id: repositoryId, repository: 'platfolio-fixtures/web',
        ref: 'refs/heads/main', sha: commit, workflow_sha: commit,
        workflow_ref: 'platfolio-fixtures/web/.github/workflows/marketplace-release.yml@refs/heads/main', event_name: 'repository_dispatch',
      },
    });
  }
  assert.equal((await call(uploads, jobToken('2'), 'POST', { version: '0.1.1' })).status, 404);
  assert.equal((await call(uploads, jobToken('1'), 'POST', { version: '0.1.2' })).status, 400);
  const grant = await call(uploads, jobToken('1'), 'POST', { version: '0.1.1' });
  assert.equal(grant.status, 200, await grant.clone().text());
  assert.equal(grant.headers.get('cache-control'), 'no-store');
  assert.match((await grant.json() as { namespace: string }).namespace, /^releases\/platform-[a-f0-9-]+\/0\.1\.1$/);
});
