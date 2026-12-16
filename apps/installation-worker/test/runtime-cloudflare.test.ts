import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { KernelContext } from '@platfolio/kernel';
import { installationIntegrationWorker } from '../src/runtime-integrations.ts';
import { packIntegration } from '../../../scripts/integration-release.ts';
import { inspectIntegrationTarball } from '../../../packages/integration-marketplace/src/index.ts';
import { integrationReleaseId } from '../../../packages/contracts/src/integration-state.ts';

test('verifies the exact Cloudflare bundle, uses the scoped Vault grant, and recovers offline', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-cloudflare-worker-'));
  const version = '0.0.0-rehearsal';
  const { file, integrity } = await packIntegration('cloudflare', version, '0'.repeat(40), directory);
  const artifact = await inspectIntegrationTarball({ name: '@platfolio/cloudflare', version }, await readFile(join(directory, file)), integrity);
  const releaseId = integrationReleaseId(artifact.evidence);
  const digest = artifact.evidence.bundleDigest;
  const teamId = 'fixture-team';
  const zoneId = 'a'.repeat(32);
  const zoneName = 'example.test';
  const token = 'fixture-token-for-one-zone';
  const workerKey = 'fixture-worker-key-that-stays-in-the-test';
  const scope = { teamId, appId: 'starter-web', environment: 'production', hostname: 'app.example.test' };
  const trafficTarget = 'starter.up.railway.test';
  const record = { id: 'b'.repeat(32), name: scope.hostname, type: 'CNAME', content: trafficTarget, proxied: false };
  let online = true;
  let writes = 0;
  let ownershipWrites = 0;
  const txt = { id: 'c'.repeat(32), name: '_railway-verify.' + scope.hostname, type: 'TXT', content: 'fixture-owner-token' };
  const worker = installationIntegrationWorker({
    workerKey, team: teamId, directory,
    marketplace: { async browseProduct(path) {
      assert.equal(path, '/integrations/cloudflare/releases/' + releaseId);
      return online ? { status: 200, body: { id: releaseId, package: '@platfolio/cloudflare', version, bundleDigest: digest,
        placement: 'hub_and_spokes' } } : { status: 503 };
    } },
    bao: { async readCloudflareGrant(target) {
      if (target.appId === scope.appId && target.environment === scope.environment) return { grant: { token, zoneId, zoneName }, version: 2 };
    } },
  }, async (url, request) => {
    const parsed = new URL(String(url));
    assert.equal(parsed.origin, 'https://api.cloudflare.com');
    assert.equal(new Headers(request?.headers).get('authorization'), 'Bearer ' + token);
    if (parsed.pathname === '/client/v4/zones/' + zoneId) return Response.json({ success: true, result: { id: zoneId, name: zoneName } });
    assert.equal(parsed.pathname, '/client/v4/zones/' + zoneId + '/dns_records');
    if (request?.method === 'POST') {
      const posted = JSON.parse(String(request.body));
      if (posted.type === 'TXT') {
        assert.deepEqual(posted, { type: 'TXT', name: txt.name, content: txt.content, ttl: 1 });
        ownershipWrites++;
        return Response.json({ success: true, result: txt });
      }
      assert.deepEqual(posted, { type: 'CNAME', name: scope.hostname, content: trafficTarget, proxied: false, ttl: 1 });
      writes++;
      return Response.json({ success: true, result: record });
    }
    if (parsed.searchParams.get('type') === 'TXT') {
      assert.equal(parsed.searchParams.get('name.exact'), txt.name);
      assert.equal(parsed.searchParams.get('per_page'), '100');
      return Response.json({ success: true, result: ownershipWrites ? [{ ...txt, content: '"' + txt.content + '"' }] : [] });
    }
    assert.equal(parsed.searchParams.get('name.exact'), scope.hostname);
    return Response.json({ success: true, result: writes ? [record] : [] });
  });
  const server = createServer();
  const cleanup = await worker.onBoot!({ server: { mountGateway(path: string, handler: RequestListener) {
    if (path !== '/runtime-integrations/installation') return () => {};
    server.on('request', handler);
    return () => server.off('request', handler);
  } } } as unknown as KernelContext);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    if (typeof cleanup === 'function') await cleanup();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const origin = 'http://127.0.0.1:' + address.port;
  function call(body: object, key = workerKey) {
    return fetch(origin, {
      method: 'POST', headers: { authorization: 'Bearer ' + key }, body: JSON.stringify(body),
    });
  }
  const prepare = { action: 'prepare', teamId, releaseId, digest, manifest: artifact.evidence.manifest,
    bundle: Buffer.from(artifact.bundle).toString('base64') };
  assert.equal((await call(prepare, 'bad-key')).status, 404);
  assert.equal((await call({ ...prepare, digest: 'sha256:' + 'd'.repeat(64) })).status, 422);
  const started = await call(prepare);
  assert.equal(started.status, 201);
  const { handle } = await started.json() as { handle: string };
  assert.equal((await call({ action: 'preview', handle, scope: { ...scope, hostname: 'outside.test' } })).status, 422);
  assert.equal((await call({ action: 'preview', handle, scope: { ...scope, teamId: 'other' } })).status, 404);
  const preview = await call({ action: 'preview', handle, scope });
  const review = await preview.json() as { vaultRevision: number };
  assert.equal(preview.status, 200);
  assert.equal(review.vaultRevision, 2);
  assert.ok(!JSON.stringify(review).includes(token));
  assert.equal((await call({ action: 'apply', handle, scope, canonicalTarget: trafficTarget, review: { ...review, vaultRevision: 1 } })).status, 409);
  const result = await call({ action: 'apply', handle, scope, canonicalTarget: trafficTarget, review, ownership: [txt.content] });
  assert.deepEqual(await result.json(), { verified: true });
  assert.equal(writes, 1);
  assert.equal(ownershipWrites, 1);
  online = false;
  assert.equal((await call(prepare)).status, 201);
  await writeFile(join(directory, 'verified-integration-releases', releaseId), JSON.stringify([digest, version]));
  assert.equal((await call(prepare)).status, 201);
});
