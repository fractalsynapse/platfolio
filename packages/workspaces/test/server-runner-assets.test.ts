import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { fetchNativeRunnerAsset, nativePublisherForAsset, runnerNativeTrust, runnerRawKey } from '../../../integrations/server/src/fleet/server-runner-wire.ts';

const base = new URL('https://github.com/fractalsynapse/platfolio/releases/download/0.13.2');
const asset = new URL(base.href + '/configured-installer.sh');
const download = 'https://release-assets.githubusercontent.com/github-production-release-asset/123/blob?sig=fixture';

test('native release assets follow a single GitHub asset redirect without forwarding authority', async () => {
  const calls: { href: string; options: Parameters<typeof fetch>[1] }[] = [];
  const request: typeof fetch = async (input, options) => {
    calls.push({ href: String(input), options });
    return calls.length === 1 ? Response.redirect(download, 302) : new Response('asset');
  };
  const signal = AbortSignal.timeout(1000);
  const response = await fetchNativeRunnerAsset(base, asset, signal, request);
  assert.equal(await response.text(), 'asset');
  assert.deepEqual(calls, [
    { href: asset.href, options: { redirect: 'manual', signal } },
    { href: download, options: { redirect: 'error', signal } },
  ]);
});

test('native asset trust rejects other release prefixes and redirect destinations', async () => {
  let calls = 0;
  const request: typeof fetch = async () => {
    calls++;
    return Response.redirect('https://release-assets.githubusercontent.com.example.test/github-production-release-asset/123/blob', 302);
  };
  await assert.rejects(fetchNativeRunnerAsset(base, new URL(base.href + '-modified/configured-installer.sh'), AbortSignal.timeout(1000), request));
  assert.equal(calls, 0);
  await assert.rejects(fetchNativeRunnerAsset(base, asset, AbortSignal.timeout(1000), request), /redirect/);
  assert.equal(calls, 1);
});


test('adding a replacement publisher preserves all retained version scopes', () => {
  const versions = ['0.13.2', '0.13.3', '0.13.5', '0.13.6', '0.13.7', '0.13.8', '0.13.9', '0.13.10', '0.13.11', '0.13.12'];
  const [initial, ...additionalPublishers] = versions.map(version => ({
    releaseOrigin: new URL(version, base.href.replace('0.13.2', '')).href,
    releaseKey: runnerRawKey(generateKeyPairSync('ed25519').publicKey),
  }));
  const trust = runnerNativeTrust(JSON.stringify({ ...initial, additionalPublishers }));
  assert.ok(trust);
  assert.equal(trust.publishers.length, versions.length);
  for (const publisher of trust.publishers) {
    const asset = publisher.origin + '/configured-installer.sh';
    assert.equal(nativePublisherForAsset(trust.publishers, publisher.id, asset), publisher);
  }
  const replacement = trust.publishers.at(-1)!;
  assert.equal(nativePublisherForAsset(trust.publishers, replacement.id, asset.href), undefined);
});
