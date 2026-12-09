import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { productMcp } from '../src/index.ts';

const fixturePrincipal = { clientId: 'fixture', scopes: ['system:read'] };

test('the official MCP client discovers the selected protocol with authority', async (t) => {
  const metadata = { apiOrigin: 'http://localhost:8082', issuer: 'http://localhost:8081/realms/fixture' };
  const mcp = productMcp({ ...metadata, allowedOrigins: [], authorize: async (token) => token === 'fixture-grant' ? fixturePrincipal : undefined });
  t.after(() => mcp.close());
  const protocol = '2026-07-28';
  const client = new Client({ name: 'platfolio-integration', version: '0.1.0' }, { versionNegotiation: { mode: { pin: protocol } } });
  const transport = new StreamableHTTPClientTransport(new URL('/mcp', metadata.apiOrigin), {
    requestInit: { headers: { Authorization: 'Bearer fixture-grant' } },
    fetch: (input, init) => mcp.handle(new Request(input, init)),
  });
  t.after(() => client.close());
  await client.connect(transport);
  assert.equal(transport.protocolVersion, protocol);
  assert.equal(client.getServerVersion()?.name, 'platfolio');
});

test('an unapproved Origin is refused before reading credentials or dispatching MCP', async (t) => {
  const mcp = productMcp({
    apiOrigin: 'http://localhost:8082', issuer: 'http://localhost:8081/realms/fixture', allowedOrigins: [],
    authorize: async () => assert.fail('the unapproved request reached credential verification'),
  });
  t.after(() => mcp.close());
  const response = await mcp.handle(new Request(mcp.metadata.resource, {
    headers: { Origin: 'https://unapproved.example.test', Authorization: 'Bearer fixture-grant' },
  }));
  assert.equal(response.status, 403);
});

test('the native endpoint refuses an older MCP client', async (t) => {
  const apiOrigin = 'http://localhost:8082';
  const mcp = productMcp({ apiOrigin, issuer: 'http://localhost:8081/realms/fixture', allowedOrigins: [],
    authorize: async (token) => token === 'fixture-grant' ? fixturePrincipal : undefined });
  t.after(() => mcp.close());
  const client = new Client({ name: 'older-client', version: '0.1.0' }, { versionNegotiation: { mode: 'legacy' } });
  t.after(() => client.close());
  const transport = new StreamableHTTPClientTransport(new URL('/mcp', apiOrigin), {
    requestInit: { headers: { Authorization: 'Bearer fixture-grant' } },
    fetch: (input, init) => mcp.handle(new Request(input, init)),
  });
  await assert.rejects(client.connect(transport), /Unsupported protocol version/);
});
