import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { encryptRegistryHandoff, encryptVaultHandoff } from '../../../packages/workspaces/src/recovery-crypto.ts';
import { customerOpenBao } from '../../../scripts/customer-openbao.ts';
import { customerRegistryUpstream, upstreamRegistryRequest } from '../../../scripts/customer-registry-upstream.ts';
import { publicHttpsRequest } from '../../../scripts/public-https.ts';

const digest = (bytes: Buffer) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');

test('the spoke verifies an exact upstream image before recording its sealed credential', async () => {
  const worker = customerOpenBao('http://127.0.0.1:8200', 'local-registry-fixture', '/unused-fixture');
  const config = Buffer.from('{"architecture":"amd64"}');
  const manifest = Buffer.from(JSON.stringify({ schemaVersion: 2, config: { digest: digest(config), size: config.length }, layers: [] }));
  const target = { origin: 'https://registry.example', repository: 'team/app', digest: digest(manifest) };
  const input = { ...target, username: 'fixture-pull', password: 'fixture-password' };
  const encryptedHandoff = await encryptRegistryHandoff(worker.publicKey, input);
  assert.ok(!encryptedHandoff.includes(input.password));

  let version = 0;
  let stored: object | undefined;
  let corrupt = false;
  const requests: Array<{ path: string; method: string }> = [];
  const registry = customerRegistryUpstream({
    open: worker.registry.open,
    read: async <T>() => ({ version, grant: stored as T | undefined }),
    write: async (grant, expected) => {
      assert.equal(expected, version);
      version++;
      stored = grant;
    },
  }, () => async (location, init) => {
    const url = new URL(String(location));
    assert.equal(url.origin, target.origin);
    assert.equal(new Headers(init?.headers).get('authorization'), 'Basic ' + Buffer.from(`${input.username}:${input.password}`).toString('base64'));
    const method = init?.method ?? 'GET';
    requests.push({ path: url.pathname, method });
    if (url.pathname === `/v2/${target.repository}/manifests/${target.digest}`) {
      return new Response(manifest.toString(), { headers: { 'content-type': 'application/vnd.oci.image.manifest.v1+json' } });
    }
    assert.equal(url.pathname, `/v2/${target.repository}/blobs/${digest(config)}`);
    return method === 'HEAD' ? new Response(null, { headers: { 'content-length': String(config.length) } })
      : new Response(corrupt ? 'unexpected' : config.toString());
  });

  await assert.rejects(registry.attach({ ...target, repository: 'another/app', encryptedHandoff }), /scope changed/);
  await assert.rejects(registry.attach({ ...target, encryptedHandoff: await encryptVaultHandoff(worker.publicKey, 'unlock', JSON.stringify(input)) }));
  assert.equal(requests.length, 0);
  assert.equal(await registry.status(), undefined);
  const attached = await registry.attach({ ...target, encryptedHandoff });
  assert.equal(requests.length, 3);
  assert.deepEqual(attached, { ...target, verifiedAt: attached.verifiedAt });
  assert.deepEqual(await registry.status(), attached);
  const pin = 'registry.example/team/app:release@' + target.digest;
  const unrelated = 'registry.example/team/other:release@' + target.digest;
  const credentials = await registry.forImages([pin, unrelated]);
  assert.deepEqual([...credentials], [[pin, { username: input.username, password: input.password }]]);
  await registry.confirmPull(new Map([[unrelated, { username: input.username, password: input.password }]]));
  assert.equal((await registry.status())?.providerVerifiedAt, undefined);
  await registry.confirmPull(credentials);
  const confirmed = await registry.status();
  assert.ok(confirmed?.providerVerifiedAt);
  corrupt = true;
  await assert.rejects(registry.attach({ ...target, encryptedHandoff }), /does not match/);
  assert.equal(version, 2);
  assert.deepEqual(await registry.status(), confirmed);
});

test('the upstream transport only accepts read-only HTTPS requests', async () => {
  const request = upstreamRegistryRequest();
  await assert.rejects(request('http://registry.example/v2/'), /read-only HTTPS/);
  await assert.rejects(request('https://registry.example/v2/', { method: 'PUT' }), /read-only HTTPS/);
});

test('the worker rejects any private address in the approved HTTPS hostname result', async () => {
  const request = publicHttpsRequest(['POST'], async () => ['8.8.8.8', '169.254.169.254']);
  await assert.rejects(request('https://provider.example/reconcile', { method: 'POST', body: '{}' }), /public HTTPS address/);
  await assert.rejects(request('https://user@provider.example/reconcile', { method: 'POST' }), /Unexpected public HTTPS/);
});
