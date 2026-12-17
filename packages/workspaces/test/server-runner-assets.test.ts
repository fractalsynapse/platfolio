import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchNativeRunnerAsset } from '../src/server-runner-wire.ts';

const base = new URL('https://github.com/fractalsynapse/platfolio/releases/download/0.13.2');
const asset = new URL(base.href + '/configured-installer.sh');
const download = 'https://release-assets.githubusercontent.com/github-production-release-asset/123/blob?sig=fixture';

test('native release assets follow a single GitHub asset redirect without forwarding authority', async () => {
  const calls: { href: string; mode?: RequestRedirect; headers?: HeadersInit }[] = [];
  const request: typeof fetch = async (input, options) => {
    calls.push({ href: String(input), ...(options?.redirect ? { mode: options.redirect } : {}),
      ...(options?.headers ? { headers: options.headers } : {}) });
    return calls.length === 1 ? Response.redirect(download, 302) : new Response('asset');
  };
  const response = await fetchNativeRunnerAsset(base, asset, AbortSignal.timeout(1000), request);
  assert.equal(await response.text(), 'asset');
  assert.deepEqual(calls, [{ href: asset.href, mode: 'manual' }, { href: download, mode: 'error' }]);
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
