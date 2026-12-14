import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { registryBuildNamespace } from '../../../packages/contracts/src/spoke-registry-key.ts';
import { verifyBuildImages } from '../../../packages/deployments/src/hosting/customer-build-images.ts';

const sha = (bytes: Buffer) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');

test('build image checks read pinned bytes from the spoke registry and require the assigned repositories', async (t) => {
  const team = 'fixture-team';
  const app = 'starter-web';
  const repository = registryBuildNamespace(team, app) + '/web';
  const mediaType = 'application/vnd.oci.image.manifest.v1+json';
  const blob = Buffer.from('{}');
  const manifest = Buffer.from(JSON.stringify({ schemaVersion: 2, config: { digest: sha(blob), size: blob.length }, layers: [] }));
  const digest = sha(manifest);
  const selection = { app, artifacts: [{ service: 'web', repository, digest, mediaType }] };
  let corrupt = false;
  const requests: string[] = [];
  const server = createServer((request, response) => {
    const path = request.url ?? '';
    requests.push(path);
    if (path === '/v2/' + repository + '/manifests/' + digest) {
      response.writeHead(200, { 'content-type': mediaType, 'content-length': manifest.length }).end(manifest);
    } else if (path === '/v2/' + repository + '/blobs/' + sha(blob)) {
      response.writeHead(200, { 'content-length': blob.length }).end(request.method === 'HEAD' ? undefined : corrupt ? '[]' : blob);
    } else response.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const backend = { origin: 'http://127.0.0.1:' + (server.address() as AddressInfo).port };
  const gateway = new URL('https://spoke-registry.fixture.test');
  await assert.rejects(verifyBuildImages('other-team', backend, gateway, selection), /assigned/);
  assert.equal(requests.length, 0);
  const verified = await verifyBuildImages(team, backend, gateway, selection);
  assert.deepEqual(verified.artifacts, [{ ...selection.artifacts[0], repository: gateway.host + '/' + repository }]);
  corrupt = true;
  await assert.rejects(verifyBuildImages(team, backend, gateway, selection), /does not match its descriptor/);
  await assert.rejects(verifyBuildImages(team, backend, gateway, { ...selection, artifacts: [{ ...selection.artifacts[0]!, digest: 'sha256:' + '0'.repeat(64) }] }), /manifest is missing/);
});
