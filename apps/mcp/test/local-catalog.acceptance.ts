import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

function localOrigin(raw: string): string {
  const url = new URL(raw);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.origin === raw, 'use exact local Compose origins');
  return raw;
}

const api = localOrigin(process.argv[2] ?? 'http://localhost:8082');
const identity = localOrigin(process.argv[3] ?? 'http://localhost:8081');
const realm = 'platfolio';
const scope = 'catalog:read';

async function token(realmName: string, fields: Record<string, string>): Promise<string> {
  const response = await fetch(`${identity}/realms/${realmName}/protocol/openid-connect/token`, {
    method: 'POST', body: new URLSearchParams(fields),
  });
  assert.equal(response.status, 200, 'the local issuer should mint the requested test token');
  const credential = await response.json() as { access_token?: string };
  assert.ok(credential.access_token);
  return credential.access_token;
}

async function adminToken(): Promise<string> {
  return token('master', { client_id: 'admin-cli', grant_type: 'password',
    username: 'platfolio-admin', password: 'platfolio-dev-only' });
}

const authorization = 'Bearer ' + await adminToken();
const admin = (path: string | URL, init: RequestInit = {}) => fetch(new URL(path, identity), {
  ...init, headers: { authorization, 'content-type': 'application/json' },
});
const added: URL[] = [];

function remember(response: Response) {
  const location = response.headers.get('location');
  assert.ok(location, 'the issuer should identify the fixture it created');
  const resource = new URL(location, identity);
  assert.equal(resource.origin, identity);
  added.unshift(resource);
}

async function catalogParity(credential: string) {
  const mcp = new Client({ name: 'platfolio-local-catalog', version: '0.1.0' },
    { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  try {
    await mcp.connect(new StreamableHTTPClientTransport(new URL('/mcp', api), {
      requestInit: { headers: { Authorization: 'Bearer ' + credential } },
    }));
    const tools = (await mcp.listTools()).tools.map(({ name }) => name);
    assert.ok(tools.includes('platfolio_get_platform_release'));
    assert.ok(!tools.includes('platfolio_get_installation'));

    const listingId = 'starter-web';
    const listing = await fetch(new URL('/api/v2/platforms/' + listingId, api));
    assert.equal(listing.status, 200);
    const data = await listing.json() as { latestReleaseId?: string };
    assert.ok(data.latestReleaseId);
    const releaseId = data.latestReleaseId;
    const readListing = await mcp.callTool({ name: 'platfolio_get_platform', arguments: { listingId } });
    assert.deepEqual(readListing.structuredContent, { ok: true, result: data });

    const release = await fetch(new URL(`/api/v2/platforms/${listingId}/releases/${releaseId}`, api));
    assert.equal(release.status, 200);
    const readRelease = await mcp.callTool({ name: 'platfolio_get_platform_release', arguments: { listingId, releaseId } });
    assert.deepEqual(readRelease.structuredContent, { ok: true, result: await release.json() });
    const missing = await mcp.callTool({ name: 'platfolio_get_platform_release', arguments: { listingId, releaseId: 'missing' } });
    assert.equal(missing.isError, true);
    assert.partialDeepStrictEqual(missing.structuredContent, { ok: false, problem: { status: 404, code: 'not_found' } });
  } finally {
    await mcp.close();
  }
}

try {
  const created = await admin(`/admin/realms/${realm}/client-scopes`, {
    method: 'POST', body: JSON.stringify({
      name: scope, protocol: 'openid-connect', attributes: { 'include.in.token.scope': 'true' },
    }),
  });
  if (created.status === 201) remember(created);
  else assert.equal(created.status, 409, 'the issuer should create the test scope or find it already defined');

  const clientId = 'platfolio-local-catalog-' + randomUUID();
  const clientSecret = randomUUID();
  const client = await admin(`/admin/realms/${realm}/clients`, {
    method: 'POST',
    body: JSON.stringify({
      clientId, secret: clientSecret, protocol: 'openid-connect', enabled: true, fullScopeAllowed: false,
      publicClient: false, standardFlowEnabled: false, directAccessGrantsEnabled: false, serviceAccountsEnabled: true,
      defaultClientScopes: [scope], optionalClientScopes: [],
      protocolMappers: [{
        name: 'bound-resource', protocol: 'openid-connect', protocolMapper: 'oidc-audience-mapper',
        config: { 'included.custom.audience': new URL('/mcp', api).href, 'access.token.claim': 'true' },
      }],
    }),
  });
  assert.equal(client.status, 201);
  remember(client);
  await catalogParity(await token(realm, { client_id: clientId, client_secret: clientSecret, grant_type: 'client_credentials' }));
  console.log('The Compose REST and MCP gateways returned the same listing and exact release. Tool scope and missing release checks passed.');
} finally {
  for (const resource of added) assert.equal((await admin(resource, { method: 'DELETE' })).status, 204, 'remove the local OAuth fixture');
}
