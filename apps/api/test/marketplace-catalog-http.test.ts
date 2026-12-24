import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { getRequestListener } from '@hono/node-server';
import { Hono } from 'hono';
import { catalogRequestBody } from '../src/marketplace-catalog-providers.ts';

test('catalog transport preserves bodyless DELETE and bounds unframed or chunked request bodies', async t => {
  const app = new Hono();
  app.all('/catalog/probe', catalogRequestBody, async ({ req }) => Response.json({
    method: req.method, operator: req.header('authorization'), body: await req.text(),
  }));
  const server = createServer(getRequestListener(app.fetch, { overrideGlobalObjects: false }));
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address === 'object');
  const url = 'http://127.0.0.1:' + address.port + '/catalog/probe';

  const removed = await fetch(url, { method: 'DELETE', headers: { Authorization: 'Bearer fixture-token' } });
  assert.equal(removed.status, 200);
  assert.deepEqual(await removed.json(), { method: 'DELETE', operator: 'Bearer fixture-token', body: '' });

  const stream = (bytes: Uint8Array) => new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(bytes); controller.close(); },
  });
  const exact = await fetch(url, { method: 'PUT', body: stream(new TextEncoder().encode('exact bytes')), duplex: 'half' });
  assert.equal(exact.status, 200);
  assert.deepEqual(await exact.json(), { method: 'PUT', body: 'exact bytes' });

  const oversized = await fetch(url, { method: 'PUT', body: stream(new Uint8Array(8_388_609)), duplex: 'half' });
  assert.equal(oversized.status, 400);
});
