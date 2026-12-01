import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchesPublishingWorkflow } from '../src/github-marketplace.ts';

test('publishing job claims pin the selected repository identity, workflow path, event, and commit', () => {
  const intent = { repositoryId: '456', repo: 'platfolio-fixtures/web', ref: 'refs/heads/main', commit: 'a'.repeat(40) };
  const claims = {
    repository_id: intent.repositoryId, repository: intent.repo, ref: intent.ref, sha: intent.commit,
    workflow_sha: intent.commit, workflow_ref: intent.repo + '/.github/workflows/marketplace-release.yml@' + intent.ref,
    event_name: 'workflow_dispatch',
  };
  assert.ok(matchesPublishingWorkflow(claims, intent));
  for (const key of Object.keys(claims)) {
    assert.equal(matchesPublishingWorkflow({ ...claims, [key]: 'other' }, intent), false, key);
  }
});

test('the hub approves the exact spoke release without a repository credential or dispatch', async (t) => {
  const fetchLocal = fetch;
  const { createKernel, disposeKernel } = await import('@platfolio/kernel');
  const { createIdentityFixture, defaultIdentityConfig, signToken } = await import('@platfolio/contracts');
  const { buildCapabilities } = await import('../src/capabilities.ts');
  const fixture = createIdentityFixture();
  const workflowIssuer = 'https://token.actions.githubusercontent.com';
  const workflowKey = createIdentityFixture({ kid: 'github-actions-identity' });
  const commit = 'a'.repeat(40);
  const app = await createKernel({
    provider: 'fake', identity: defaultIdentityConfig(fixture), identityKeys: [fixture.jwk], store: { driver: 'memory' },
    server: { port: 0 }, extensions: buildCapabilities({
      build: { version: null, commit, buildTime: new Date(0).toISOString() }, marketplaceEnabled: true,
      artifacts: { origin: 'https://registry.example.test', backend: 'http://registry.internal', key: 'fixture-key' },
    }),
  });
  t.after(() => disposeKernel(app));

  async function owner(name: string) {
    const person = await app.store.resolvePerson({ issuer: fixture.issuer, subject: name });
    assert.ok(person.ok);
    const team = await app.store.seedInstallationTeam({ id: name, name, personId: person.value.person.id });
    assert.ok(team.ok);
    return { principal: signToken(fixture, { scope: 'platfolio.user', subject: name }),
      path: '/api/v1/teams/' + team.value.id + '/marketplace/ci/releases' };
  }
  const seller = await owner('publisher');
  const outsider = await owner('outsider');
  const base = 'http://127.0.0.1:' + app.server.address.port;
  const call = (path: string, token?: string, method = 'GET', body?: object) => fetchLocal(base + path, {
    method, redirect: 'manual', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = new URL(input);
    if (url.href === workflowIssuer + '/.well-known/jwks') return Response.json({ keys: [workflowKey.jwk] });
    assert.fail('The hub must not request repository access or dispatch a workflow');
  });

  const release = { repositoryId: '1', repository: 'platfolio-fixtures/web', branch: 'main', commit,
    version: '0.1.1', offer: 'maintenance', spokeDigest: 'sha256:' + 'b'.repeat(64),
    platform: { slug: 'fixture', title: 'Fixture', variant: 'hosted-application' } };
  assert.equal((await call(seller.path, outsider.principal, 'POST', release)).status, 404);
  assert.equal((await call(seller.path, seller.principal, 'POST', { ...release, spokeDigest: '' })).status, 400);
  const requested = await call(seller.path, seller.principal, 'POST', release);
  assert.equal(requested.status, 201, await requested.clone().text());
  const result = await requested.json() as { actionsUrl: string; release: { intentId: string; spokeDigest: string } };
  assert.equal(result.actionsUrl, 'https://github.com/platfolio-fixtures/web/actions/workflows/marketplace-release.yml');
  assert.equal(result.release.spokeDigest, release.spokeDigest);
  assert.deepEqual(await (await call(seller.path, seller.principal, 'POST', release)).json(), result);
  assert.equal((await call(seller.path, seller.principal, 'POST', { ...release, commit: 'c'.repeat(40) })).status, 409);
  const uploads = '/api/v1/marketplace/github/releases/' + result.release.intentId + '/uploads';
  assert.equal((await call(uploads, seller.principal, 'POST', { version: '0.1.1' })).status, 404,
    'a hub user token cannot act as the GitHub workflow');
  function jobToken(repositoryId: string) {
    return signToken(workflowKey, {
      issuer: workflowIssuer, audience: 'platfolio-marketplace:' + result.release.intentId,
      extra: {
        iat: Math.floor(Date.now() / 1000), repository_id: repositoryId, repository: 'platfolio-fixtures/web',
        ref: 'refs/heads/main', sha: commit, workflow_sha: commit,
        workflow_ref: 'platfolio-fixtures/web/.github/workflows/marketplace-release.yml@refs/heads/main', event_name: 'workflow_dispatch',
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
