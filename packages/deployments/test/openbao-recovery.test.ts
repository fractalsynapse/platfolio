import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encryptVaultHandoff, makeVaultOwnerKey } from '../../workspaces/src/recovery-crypto.ts';
import { customerOpenBao } from '../src/hosting/customer-openbao.ts';

const reset = () => new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } });
const origin = 'http://127.0.0.1:8200';

test('an interrupted OpenBao read does not fail unlock after the browser hands off recovery', async () => {
  let sealReads = 0;
  let recoveryVerified = false;
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, origin);
    switch (url.pathname) {
      case '/v1/sys/seal-status':
        if (++sealReads === 1) throw reset();
        return Response.json({ type: 'static', sealed: false, migration: false });
      case '/v1/sys/health':
        return Response.json({ initialized: true, sealed: false, standby: false });
      case '/v1/auth/approle/login': {
        const role = JSON.parse(String(init?.body)).role_id;
        if (role === 'platfolio-owner-recovery') recoveryVerified = true;
        else assert.equal(role, 'platfolio-launcher');
        return Response.json({ auth: { client_token: 'fixture-token' } });
      }
      case '/v1/auth/token/lookup-self':
        return new Response(null, { status: 403 });
      default:
        assert.equal(init?.method, 'GET');
        assert.match(url.pathname, /^\/v1\/customer-launch\/data\//);
        return new Response(null, { status: 404 });
    }
  };
  const bao = customerOpenBao(origin, 'fixture-worker-secret', '/unused-fixture', request);
  const handoff = await encryptVaultHandoff(bao.publicKey, 'unlock', JSON.stringify({
    shares: ['A'.repeat(44), 'B'.repeat(44), 'C'.repeat(44)], bootstrap: 'retired-fixture-bootstrap-token',
  }));
  await bao.recover('unlock', handoff);
  assert.equal(await bao.status(), 'ready');
  assert.equal(sealReads, 2);
  assert.ok(recoveryVerified);
});

test('a lost OpenBao initialization response never repeats the write', async () => {
  let writes = 0;
  const request: typeof fetch = async (input, init) => {
    const { pathname } = new URL(String(input));
    if (pathname === '/v1/sys/seal-status') return Response.json({ type: 'static', sealed: true, migration: false });
    assert.equal(pathname, '/v1/sys/init');
    assert.equal(init?.method, 'PUT');
    writes++;
    throw reset();
  };
  const bao = customerOpenBao(origin, 'fixture-worker-secret', '/unused-fixture', request);
  const owner = await makeVaultOwnerKey();
  await assert.rejects(bao.initialize(owner.publicKey), /fetch failed/);
  assert.equal(writes, 1);
});
