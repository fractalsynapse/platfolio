import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer, type RequestListener } from 'node:http';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { readProductContract } from '@platfolio/api-contract/product';
import { withStagingArtifactTimeout } from '../src/staging-artifact-http.ts';

const read = (file: string) => readFileSync(new URL('../../../design/' + file, import.meta.url), 'utf8');

test('staging review and enrolled download stay connected beyond the ordinary socket deadline', async t => {
  const contract = readProductContract({ openapi: read('openapi.yaml'), mcp: read('mcp.yaml'), sitemap: read('sitemap.yaml') });
  const delayed: RequestListener = (_, response) => {
    void delay(120).then(() => response.end('verified'));
  };
  const ordinary = createServer(delayed);
  const staging = createServer(withStagingArtifactTimeout(contract, delayed));
  for (const server of [ordinary, staging]) {
    server.timeout = 50;
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  }
  function request(server: typeof staging, method: string, path: string) {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    return fetch('http://127.0.0.1:' + address.port + path, { method, headers: { Connection: 'close' } });
  }
  const candidate = '/api/v2/administration/integration-reviews/staging-candidates';
  const download = contract.operations.get('downloadSharedServerFleetUpdateArtifact');
  assert.ok(download);
  const artifact = contract.base + download.path.replace(/\{[^}]+\}/g, 'fixture');
  const outcomes = await Promise.allSettled([
    request(ordinary, 'POST', candidate),
    request(staging, 'GET', candidate),
    request(staging, 'POST', candidate),
    request(staging, 'POST', candidate + '/fixture/decisions'),
    request(staging, 'GET', artifact),
  ]);
  assert.deepEqual(outcomes.map(outcome => outcome.status),
    ['rejected', 'rejected', 'fulfilled', 'fulfilled', 'fulfilled']);
  for (const outcome of outcomes) {
    if (outcome.status === 'fulfilled') assert.equal(await outcome.value.text(), 'verified');
  }
});
