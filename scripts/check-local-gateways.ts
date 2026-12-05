import assert from 'node:assert/strict';
import { test } from 'node:test';

// These checks run against the assembled Compose stack, using loopback ports.
const api = new URL(process.argv[2] ?? 'http://localhost:8082');
const role = process.argv[3] ?? 'hub';
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(api.hostname), 'use a local Compose API origin');
assert.ok(role === 'hub' || role === 'spoke', 'choose the expected installation role');

test('native ingress and the Hono product operation use the same installation', async () => {
  const ready = await fetch(new URL('/readyz', api));
  assert.equal(ready.status, 200);
  assert.partialDeepStrictEqual(await ready.json(), { status: 'ready' });

  const response = await fetch(new URL('/api/v2/system', api));
  assert.equal(response.status, 200);
  const installation = await response.json();
  assert.partialDeepStrictEqual(installation, { role, commerceMode: 'off' });
  assert.ok(installation && typeof installation === 'object' && 'id' in installation && installation.id);
});

test('the MCP endpoint publishes resource metadata and requires grants for tool discovery', async () => {
  const resource = new URL('/mcp', api);
  const metadata = new URL('/.well-known/oauth-protected-resource/mcp', api);
  const response = await fetch(resource, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'MCP-Protocol-Version': '2026-07-28',
      'Mcp-Method': 'tools/list',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
  assert.equal(response.status, 401);
  assert.ok(response.headers.get('WWW-Authenticate')?.includes(metadata.href));

  const discovery = await fetch(metadata);
  assert.equal(discovery.status, 200);
  assert.partialDeepStrictEqual(await discovery.json(), { resource: resource.href });
});
