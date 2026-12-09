import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createProductClient } from '../src/sdk/client.ts';

test('the typed client calls the product operation through the provided transport', async () => {
  const client = createProductClient({
    baseUrl: 'https://api.example.test/api/v2',
    fetch: async (request) => {
      assert.equal(request.method, 'GET');
      assert.equal(request.url, 'https://api.example.test/api/v2/system');
      return Response.json({ id: 'fixture', role: 'spoke', name: 'Private Platfolio', origin: 'https://example.test', capabilities: [] });
    },
  });
  const response = await client.GET('/system');
  assert.equal(response.data?.role, 'spoke');
  assert.equal(response.error, undefined);
});
