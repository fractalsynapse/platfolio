import assert from 'node:assert/strict';
import test from 'node:test';
import integration from '../src/index.ts';
import { GithubAppProvider } from '../../../packages/contracts/src/scm-github.ts';
import { githubActionsIdentity } from '../../../apps/control-plane/src/github-actions-identity.ts';

test('binds GitHub App and Actions identity and restricts registry selection to GHCR repository paths', () => {
  const adapters = integration();
  assert.ok(adapters['source-control'].registration() instanceof GithubAppProvider);
  assert.equal(adapters['workload-identity'].verifier, githubActionsIdentity);
  assert.throws(() => adapters.registry.pull('https://untrusted.example.com/repo'), /exact GHCR repository/);
  assert.throws(() => adapters.registry.pull('organization/repo:latest'), /exact GHCR repository/);
});

test('human sign-in verifies the PKCE handoff and keeps its authorization grant separate', async () => {
  const calls: Array<{ url: string; body: string }> = [];
  const broker = integration()['app-identity'].githubOAuth({
    clientId: 'fixture-client', callback: 'https://app.example.test/callback',
    async clientSecret() { return 'fixture-identity-secret'; },
    async request(url, options) {
      calls.push({ url: String(url), body: String(options?.body ?? '') });
      assert.equal(options?.redirect, 'error');
      if (calls.length === 1) return Response.json({ access_token: 'fixture-user-token', token_type: 'bearer', scope: 'read:user' });
      assert.equal(new Headers(options?.headers).get('authorization'), 'Bearer fixture-user-token');
      return Response.json({ id: 4415, login: 'renamed-profile' });
    },
  });
  const intent = broker.begin();
  const authorization = new URL(intent.href);
  assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(authorization.searchParams.get('scope'), 'read:user');
  assert.ok(!intent.href.includes(intent.codeVerifier));
  await assert.rejects(broker.complete({ code: 'fixture-code', state: intent.state.slice(0, -1), intent }));
  assert.equal(calls.length, 0);
  assert.deepEqual(await broker.complete({ code: 'fixture-code', state: intent.state, intent }),
    { issuer: 'https://github.com', subject: '4415', login: 'renamed-profile' });
  assert.equal(new URLSearchParams(calls[0]?.body).get('code_verifier'), intent.codeVerifier);
  assert.equal(calls[1]?.url, 'https://api.github.com/user');
});
