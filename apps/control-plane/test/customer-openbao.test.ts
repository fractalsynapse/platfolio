import assert from 'node:assert/strict';
import { constants, generateKeyPairSync, privateDecrypt, publicEncrypt, createPublicKey } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { customerOpenBao } from '../../../packages/deployments/src/hosting/customer-openbao.ts';
import { openBaoConfig } from '../../../packages/workspaces/src/installation-topology.ts';

const encryption = { padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' };
const shares = [1, 2, 3].map((byte) => Buffer.alloc(32, byte).toString('base64'));
const bootstrap = 'fixture-bootstrap-token';

function envelope(workerKey: string, recovery: Buffer) {
  const key = createPublicKey({ key: Buffer.from(workerKey, 'base64'), format: 'der', type: 'spki' });
  return publicEncrypt({ key, ...encryption }, recovery).toString('base64');
}

test('the Railway static seal config installs a reference only and keeps the default topology', () => {
  const host = 'openbao.railway.internal';
  const manual = JSON.parse(openBaoConfig(host, 'test'));
  const { seal, ...automatic } = JSON.parse(openBaoConfig(host, 'test', 'static'));
  assert.equal(manual.seal, undefined);
  assert.deepEqual(automatic, manual);
  assert.deepEqual(seal, { static: { current_key_id: 'railway-initial', current_key: 'env://PLATFOLIO_OPENBAO_SEAL_KEY' } });
});

test('fresh static initialization saves recovery shares and retires the bootstrap token', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-bao-test-'));
  try {
    const owner = generateKeyPairSync('rsa', { modulusLength: 3072 });
    const ownerKey = owner.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
    let actorReady = false;
    let retired = false;
    const registeredRecoveryProofs = new Set<string>();
    const vault: typeof fetch = async (input, options) => {
      const path = new URL(String(input)).pathname;
      if (path === '/v1/sys/seal-status') return Response.json({ type: 'static', sealed: false, migration: false });
      if (path === '/v1/sys/init') {
        assert.deepEqual(JSON.parse(String(options?.body)), { recovery_shares: 3, recovery_threshold: 2 });
        return Response.json({ recovery_keys_base64: shares, root_token: bootstrap });
      }
      if (path === '/v1/sys/health') return Response.json({ initialized: true, sealed: false, standby: false });
      if (path === '/v1/auth/approle/login') {
        const { role_id, secret_id } = JSON.parse(String(options?.body));
        if (role_id === 'platfolio-owner-recovery') {
          const accepted = registeredRecoveryProofs.has(secret_id);
          return accepted ? Response.json({ auth: { client_token: 'fixture-owner-token' } }) : new Response(null, { status: 403 });
        }
        return actorReady ? Response.json({ auth: { client_token: 'fixture-role-token' } }) : new Response(null, { status: 403 });
      }
      if (path.startsWith('/v1/customer-launch/data/identity/inputs/') || path === '/v1/customer-launch/data/registry-upstream' ||
        path === '/v1/customer-launch/data/app-secrets/_policy_check' ||
        path === '/v1/customer-launch/data/deployment-dependencies/_policy_check' ||
        path === '/v1/customer-launch/data/integrations/deployment-dependencies/_policy_check') {
        assert.equal(new Headers(options?.headers).get('x-vault-token'), 'fixture-role-token');
        return new Response(null, { status: 404 });
      }
      if (path === '/v1/auth/token/revoke-self') retired = true;
      if (path === '/v1/auth/token/lookup-self' && retired) return new Response(null, { status: 403 });
      if (path === '/v1/auth/approle/role/platfolio-owner-recovery/custom-secret-id') {
        registeredRecoveryProofs.add(JSON.parse(String(options?.body)).secret_id);
      }
      if (path === '/v1/auth/approle/role/platfolio-launcher/custom-secret-id') actorReady = true;
      assert.notEqual(path, '/v1/sys/unseal');
      assert.equal(new Headers(options?.headers).get('x-vault-token'), bootstrap);
      return Response.json({});
    };
    const bao = customerOpenBao('http://127.0.0.1', 'fixture-worker-secret', directory, vault);
    const encrypted = await bao.initialize(ownerKey);
    assert.equal(await bao.initialize(ownerKey), encrypted);
    const recovery = privateDecrypt({ key: owner.privateKey, ...encryption }, Buffer.from(encrypted, 'base64'));
    assert.deepEqual(JSON.parse(recovery.toString()), { shares, bootstrap });
    await bao.unlock(envelope(bao.publicKey, recovery));
    assert.equal(await bao.status(), 'ready');
    assert.equal(await bao.autoUnseal(), 'configured');
    assert.equal(retired, true);
    const foreignShares = [4, 5, 6].map((byte) => Buffer.alloc(32, byte).toString('base64'));
    const foreignRecovery = Buffer.from(JSON.stringify({ shares: foreignShares, bootstrap: 'other-bootstrap' }));
    await assert.rejects(bao.unlock(envelope(bao.publicKey, foreignRecovery)), /Use the recovery file for this workspace/);
    await bao.unlock(envelope(bao.publicKey, recovery));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('a pending migration requires explicit approval and submits both shares in migration mode', async () => {
  const usedShares: string[] = [];
  const vault: typeof fetch = async (input, options) => {
    const path = new URL(String(input)).pathname;
    const pending = usedShares.length < 2;
    if (path === '/v1/sys/seal-status') return Response.json({ type: 'static', sealed: pending, migration: pending });
    if (path === '/v1/sys/unseal') {
      const body = JSON.parse(String(options?.body));
      assert.equal(typeof body.key, 'string');
      assert.deepEqual(body, { key: shares[usedShares.length], migrate: true });
      usedShares.push(String(body.key));
      return Response.json({ sealed: usedShares.length < 2 });
    }
    assert.equal(pending, false);
    if (path === '/v1/sys/health') return Response.json({ initialized: true, sealed: false, standby: false });
    if (path === '/v1/auth/approle/login') return Response.json({ auth: { client_token: 'fixture-role-token' } });
    if (path === '/v1/auth/token/lookup-self' || path.startsWith('/v1/customer-launch/data/identity/inputs/') ||
      path === '/v1/customer-launch/data/registry-upstream' || path === '/v1/customer-launch/data/app-secrets/_policy_check' ||
      path === '/v1/customer-launch/data/deployment-dependencies/_policy_check' ||
      path === '/v1/customer-launch/data/integrations/deployment-dependencies/_policy_check') {
      return new Response(null, { status: 404 });
    }
    throw new Error('Unexpected migration request ' + path);
  };
  const bao = customerOpenBao('http://127.0.0.1', 'fixture-worker-secret', tmpdir(), vault);
  const recovery = envelope(bao.publicKey, Buffer.from(JSON.stringify({ shares, bootstrap })));
  assert.equal(await bao.autoUnseal(), 'migration-required');
  await assert.rejects(bao.unlock(recovery), /Request the pending static seal migration explicitly/);
  assert.equal(usedShares.length, 0);
  await bao.unlock(recovery, true);
  await bao.unlock(recovery, true);
  assert.deepEqual(usedShares, shares.slice(0, 2));
  assert.equal(await bao.autoUnseal(), 'configured');
});

test('a worker with the old Vault policy needs recovery before adding upstream registry credentials', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-bao-policy-'));
  try {
    const vault: typeof fetch = async (input) => {
      switch (new URL(String(input)).pathname) {
        case '/v1/auth/approle/login': return Response.json({ auth: { client_token: 'fixture-role-token' } });
        case '/v1/customer-launch/data/identity/inputs/_policy_check/staging': return new Response(null, { status: 404 });
        case '/v1/customer-launch/data/registry-upstream': return new Response(null, { status: 403 });
        default: throw new Error('Unexpected policy probe');
      }
    };
    const bao = customerOpenBao('http://127.0.0.1', 'fixture-worker-secret', directory, vault);
    assert.equal(await bao.identityPolicyNeedsRecovery(), true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
