import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createIdentityFixture, dropSchema, signToken } from '@platfolio/contracts';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createProductClient } from '@platfolio/ui/sdk';
import { productGateway } from '../src/product.ts';

const database = process.env.PLATFOLIO_DB_URL;

test('repository CI owns spoke updates on both REST and MCP', { skip: !database }, async (t) => {
  const identity = createIdentityFixture();
  const owner = randomUUID();
  const api = 'https://spoke-updates-api.example.test';
  const env = {
    PLATFOLIO_INSTALLATION_ID: 'ci-spoke',
    PLATFOLIO_DEPLOY_PROFILE: 'spoke',
    PLATFOLIO_DEPLOYMENT_CONTROL: 'repository_ci',
    PLATFOLIO_RELEASE_TAG: '0.11.2',
    PLATFOLIO_API_ORIGIN: api,
    PLATFOLIO_SITE_ORIGIN: 'https://spoke-updates.example.test',
    PLATFOLIO_ALLOWED_ORIGINS: 'https://spoke-updates.example.test',
    PLATFOLIO_IDENTITY_ISSUER: identity.issuer,
    PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs',
    PLATFOLIO_INSTALL_OWNER_SUBJECT: owner,
    PLATFOLIO_PRIVATE_SETUP_KEY: 'h'.repeat(43),
    PLATFOLIO_LAUNCH_TEAM: 'team-' + owner,
    PLATFOLIO_LAUNCH_WORKER_URL: 'http://127.0.0.1:39183',
    PLATFOLIO_LAUNCH_WORKER_KEY: 'w'.repeat(43),
    HOST: '127.0.0.1',
    PORT: '0',
  };
  const unexpectedRequests: string[] = [];
  const request: typeof fetch = async (resource, options) => {
    const { pathname } = new URL(String(resource));
    if (pathname.endsWith('/certs')) return Response.json({ keys: [identity.jwk] });
    if (pathname.endsWith('/token')) return Response.json({ access_token: 'fixture-service-access' });
    if (pathname.endsWith('/users/' + owner)) return Response.json({ requiredActions: [], email: 'owner@example.test' });
    if (pathname === '/admin/realms/platfolio') {
      return Response.json({ resetPasswordAllowed: true, attributes: { 'platfolio.smtp-verified': 'true' } });
    }
    if (pathname === '/launch') {
      const { action } = JSON.parse(String(options?.body));
      if (action === 'setup') return Response.json({ openBao: 'ready' });
      if (action === 'marketplace-managed-status') return Response.json({ state: 'connected', hubTeamId: 'marketplace-team' });
      if (action === 'registry-status') return Response.json({ status: 'verified' });
      if (action === 'report' || action === 'template-report') return new Response(null, { status: 404 });
      unexpectedRequests.push(action);
    } else {
      unexpectedRequests.push(pathname);
    }
    return new Response(null, { status: 404 });
  };
  const schema = 'ci_spoke_updates_' + owner.replaceAll('-', '');
  process.env.PLATFOLIO_DB_SCHEMA = schema;
  process.env.PLATFOLIO_DB_MIGRATE = 'true';
  const config = configFromEnv(env);
  const app = await boot(config, request, [productGateway(config, env, request)]);
  t.after(async () => { await app.stop(); await dropSchema(database!, schema); });
  const origin = 'http://127.0.0.1:' + app.address.port;
  const rest = createProductClient({ baseUrl: origin + '/api/v2' });
  const headers = (subject: string) => ({ Authorization: 'Bearer ' + signToken(identity, {
    subject, scope: 'platfolio.user', extra: { azp: 'platfolio-web' },
  }) });
  const configured = await rest.GET('/setup', { headers: headers(owner) });
  assert.equal(configured.data?.marketplace, 'connected');
  const expected = { deploymentControl: 'repository_ci', status: 'repository_ci', installedVersion: '0.11.2' };
  assert.equal((await rest.GET('/workspace-updates')).response.status, 401);
  assert.equal((await rest.GET('/workspace-updates', { headers: headers('stranger') })).response.status, 403);
  const result = await rest.GET('/workspace-updates', { headers: headers(owner) });
  assert.equal(result.response.status, 200, JSON.stringify(result.error));
  assert.equal(result.response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(result.data, expected);

  const mcp = new Client({ name: 'spoke-update-fixture', version: '1' }, {
    versionNegotiation: { mode: { pin: '2026-07-28' } },
  });
  t.after(() => mcp.close());
  const token = signToken(identity, { subject: owner, audience: api + '/mcp', scope: 'platfolio.user setup:read' });
  await mcp.connect(new StreamableHTTPClientTransport(new URL('/mcp', origin), {
    requestInit: { headers: { Authorization: 'Bearer ' + token } },
  }));
  const outcome = await mcp.callTool({ name: 'platfolio_get_workspace_updates', arguments: {} });
  assert.deepEqual(outcome.structuredContent, { ok: true, result: expected });
  assert.deepEqual(unexpectedRequests, []);
});
