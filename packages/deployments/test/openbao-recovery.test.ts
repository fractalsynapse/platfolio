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

test('managed PostgreSQL preflight distinguishes old Vault policies from startup and never stores a probe', async () => {
  let health = { initialized: true, sealed: false };
  let loginStatus = 200;
  let readStatus = 404;
  let createStatus = 400;
  const readPaths: string[] = [];
  const createPaths: string[] = [];
  const request: typeof fetch = async (input, init) => {
    const { pathname } = new URL(String(input));
    if (pathname === '/v1/sys/health') return Response.json(health);
    if (pathname === '/v1/auth/approle/login') {
      return Response.json({ auth: { client_token: 'fixture-token' } }, { status: loginStatus });
    }
    assert.match(pathname, /^\/v1\/customer-launch\/data\/deployment-dependencies\/_policy_check\/[a-f0-9]{48}$/);
    if (init?.method === 'GET') {
      readPaths.push(pathname);
      return new Response(null, { status: readStatus });
    }
    assert.equal(init?.method, 'POST');
    assert.deepEqual(JSON.parse(String(init?.body)), { options: { cas: 1 }, data: {} });
    assert.equal(pathname, readPaths.at(-1));
    createPaths.push(pathname);
    return Response.json({ errors: ['check-and-set parameter did not match the current version'] }, { status: createStatus });
  };
  const bao = customerOpenBao(origin, 'fixture-worker-secret', '/unused-fixture', request);
  readStatus = 403;
  assert.equal(await bao.status(), 'ready', 'an old worker can log in');
  assert.equal(await bao.fleetPostgresPolicy(), 'stale');
  assert.equal(createPaths.length, 0);
  readStatus = 404;
  createStatus = 403;
  assert.equal(await bao.fleetPostgresPolicy(), 'stale', 'read permission alone is insufficient');
  createStatus = 400;
  assert.equal(await bao.fleetPostgresPolicy(), 'ready');
  assert.notEqual(createPaths[0], createPaths[1]);
  readStatus = 503;
  assert.equal(await bao.fleetPostgresPolicy(), 'unreachable');
  loginStatus = 503;
  assert.equal(await bao.status(), 'unreachable', 'a transient login error does not request recovery');
  loginStatus = 404;
  assert.equal(await bao.fleetPostgresPolicy(), 'setup-required', 'newly initialized Vault still needs worker setup');
  health = { initialized: true, sealed: true };
  assert.equal(await bao.fleetPostgresPolicy(), 'sealed');
  health = { initialized: false, sealed: true };
  assert.equal(await bao.fleetPostgresPolicy(), 'uninitialized');
});
