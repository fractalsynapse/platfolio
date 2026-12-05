import assert from 'node:assert/strict';
import { railwayIssuer } from '../../../../packages/contracts/src/railway-oauth.ts';

const callback = new URL(process.env.PLATFOLIO_RAILWAY_OAUTH_CALLBACK!);
assert.equal(callback.hostname, '127.0.0.1');
assert.equal(process.env.PLATFOLIO_RAILWAY_OAUTH_CLIENT, 'local-fixture');
const fetchLocal = globalThis.fetch;

globalThis.fetch = async (input, init) => {
  const target = new URL(input instanceof Request ? input.url : input);
  if (target.origin !== railwayIssuer) return fetchLocal(input, init);
  if (target.pathname === '/oauth/token') {
    const body = new URLSearchParams(String(init?.body));
    assert.equal(body.get('client_id'), 'local-fixture');
    assert.equal(body.get('redirect_uri'), callback.href);
    assert.match(body.get('code_verifier') ?? '', /^[A-Za-z0-9_-]{43}$/);
    const code = body.get('code');
    assert.ok(code === 'fixture-other-workspace' || code === 'fixture-approved-workspace');
    return Response.json({ access_token: code, refresh_token: 'fixture-refresh', expires_in: 3600, scope: 'openid workspace:admin' });
  }
  assert.equal(target.pathname, '/graphql/v2');
  assert.match(String(init?.body), /me.*workspaces/);
  const approved = new Headers(init?.headers).get('authorization') === 'Bearer fixture-approved-workspace';
  return Response.json({ data: { me: { workspaces: [{ id: approved ? 'local-fixture' : 'different-fixture', name: 'Local Railway fixture' }] } } });
};
