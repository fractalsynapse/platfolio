import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createIdentityFixture, signToken } from '@platfolio/contracts';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createProductClient } from '@platfolio/ui/sdk';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { productGateway } from '../src/product.ts';

test('live REST and the scoped MCP tool resolve the same installation', async (t) => {
  const issuer = createIdentityFixture();
  const apiOrigin = 'https://api.fixture.example.test';
  const env = {
    PLATFOLIO_API_ORIGIN: apiOrigin,
    PLATFOLIO_SITE_ORIGIN: 'https://fixture.example.test',
    PLATFOLIO_INSTALLATION_ID: 'installation-fixture',
    PLATFOLIO_INSTALLATION_ROLE: 'hub',
    PLATFOLIO_STRIPE_MODE: 'off',
    PLATFOLIO_IDENTITY_ISSUER: issuer.issuer,
    PLATFOLIO_IDENTITY_AUDIENCE: issuer.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: issuer.issuer + '/certs',
    HOST: '127.0.0.1',
    PORT: '0',
  };
  const config = configFromEnv(env);
  const keys: typeof fetch = async () => Response.json({ keys: [issuer.jwk] });
  const app = await boot(config, keys, [productGateway(config, env, keys)]);
  t.after(app.stop);
  const localOrigin = `http://127.0.0.1:${String(app.address.port)}`;

  const rest = createProductClient({ baseUrl: localOrigin + '/api/v2' });
  const installation = await rest.GET('/system');
  assert.equal(installation.response.status, 200);
  assert.equal(installation.data?.id, env.PLATFOLIO_INSTALLATION_ID);

  const mcpResource = apiOrigin + '/mcp';
  for (const testGrant of [
    { audience: mcpResource, scope: 'system:read', expected: ['platfolio_get_installation'] },
    { audience: mcpResource, scope: 'marketplace:read', expected: [] },
  ]) {
    const token = signToken(issuer, { audience: testGrant.audience, scope: testGrant.scope });
    const mcp = new Client({ name: 'product-acceptance', version: '0.1.0' }, {
      versionNegotiation: { mode: { pin: '2026-07-28' } },
    });
    const transport = new StreamableHTTPClientTransport(new URL('/mcp', localOrigin), {
      requestInit: { headers: { Authorization: 'Bearer ' + token } },
    });
    try {
      await mcp.connect(transport);
      if (testGrant.expected.length === 0) {
        assert.equal(mcp.getServerCapabilities()?.tools, undefined);
        continue;
      }
      assert.deepEqual((await mcp.listTools()).tools.map(({ name }) => name), testGrant.expected);
      const system = await mcp.callTool({ name: 'platfolio_get_installation', arguments: {} });
      assert.deepEqual(system.structuredContent, { ok: true, result: installation.data });
    } finally {
      await mcp.close();
    }
  }

  const restToken = signToken(issuer, { audience: issuer.audience, scope: 'system:read' });
  const response = await fetch(new URL('/mcp', localOrigin), { headers: { Authorization: 'Bearer ' + restToken } });
  assert.equal(response.status, 401);

  const session = (token?: string) => rest.GET('/account/session',
    token ? { headers: { Authorization: 'Bearer ' + token } } : {});
  assert.equal((await session()).response.status, 401);
  assert.equal((await session(restToken)).response.status, 403);
  assert.equal((await session(signToken(issuer, { audience: mcpResource, scope: 'platfolio.user' }))).response.status, 401);
  const verified = await session(signToken(issuer, {
    scope: 'platfolio.user', email: 'operator@example.test', emailVerified: true,
  }));
  const pending = await session(signToken(issuer, {
    scope: 'platfolio.user', email: 'operator-pending@example.test', emailVerified: false,
  }));
  assert.equal(verified.response.status, 200);
  assert.equal(pending.response.status, 200);
  assert.equal(verified.data?.verifiedPrimaryEmail, 'operator@example.test');
  assert.equal(pending.data?.verifiedPrimaryEmail, undefined);
  assert.ok(verified.data?.subjectId);
  assert.equal(verified.data?.subjectId, pending.data?.subjectId);
});
