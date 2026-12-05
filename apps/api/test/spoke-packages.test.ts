import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createIdentityFixture, signToken } from '@platfolio/contracts';
import { boot, configFromEnv, installationAuthorizationCallback } from '@platfolio/control-plane';
import { createProductClient } from '@platfolio/ui/sdk';
import { customerInstallationNames, installationWorkerReadiness } from '../../../packages/contracts/src/customer-installation-services.ts';
import { railwayTemplateDigest } from '../../../packages/contracts/src/railway-template.ts';
import { productGateway } from '../src/product.ts';

for (const scenario of ['verified', 'changed', 'mutable', 'private'] as const) {
  test(`live product installer catalog accepts only a verified hub package: ${scenario}`, async (t) => {
    const identity = createIdentityFixture();
    const revision = 'a'.repeat(40);
    const digest = 'sha256:' + 'b'.repeat(64);
    const privateRole = scenario === 'private';
    const apiOrigin = 'https://api.fixture.example.test';
    const env = {
      PLATFOLIO_API_ORIGIN: apiOrigin,
      PLATFOLIO_SITE_ORIGIN: 'https://fixture.example.test',
      PLATFOLIO_INSTALLATION_ID: 'installation-fixture',
      PLATFOLIO_INSTALLATION_ROLE: privateRole ? 'private' : 'hub',
      PLATFOLIO_IDENTITY_ISSUER: identity.issuer,
      PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
      PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs',
      HOST: '127.0.0.1', PORT: '0',
    };
    const config = configFromEnv(env);
    const installer = { services: Object.fromEntries(Object.entries(customerInstallationNames('staging')).map(([role, name]) => [name, {
      name, source: { image: 'ghcr.io/platfolio-fixtures/' + role + (scenario === 'mutable' ? ':latest' : '@' + digest) },
      variables: { SEALED: { defaultValue: 'private-fixture-value' } },
      ...(['api', 'site', 'identity'].includes(role) ? { networking: { serviceDomains: {} } } : {}),
      ...(role === 'worker' ? { deploy: { healthcheckPath: installationWorkerReadiness } } : {}),
    }])) };
    const digestHex = railwayTemplateDigest(installer);
    if (!privateRole) config.installation = { returnTo: env.PLATFOLIO_SITE_ORIGIN, configuration: {
      clientId: 'fixture-client', callback: apiOrigin + '/callback', templateCode: 'fixture-template', installer,
      revision, templateDigest: scenario === 'changed' ? '0'.repeat(64) : digestHex,
    } };
    let exchanges = 0;
    if (scenario === 'verified') config.installationProvider = { returnTo: env.PLATFOLIO_SITE_ORIGIN, provider: {
      id: 'railway', revision, authorize: () => ({ state: 'provider-fixture-state',
        url: 'https://railway.example.test/authorize?state=provider-fixture-state', async complete(input) {
          assert.equal(input.code, 'provider-fixture-code');
          assert.equal(input.issuer, 'https://railway.example.test');
          exchanges++;
          return { expires: Date.now() + 60_000, workspaces: [{ id: 'approved-workspace', name: 'Approved workspace' }], async launch() {} };
        } }),
    } };
    const keys: typeof fetch = async () => Response.json({ keys: [identity.jwk] });
    const app = await boot(config, keys, [productGateway(config, env, keys)]);
    t.after(() => app.stop());
    const origin = `http://127.0.0.1:${String(app.address.port)}`;
    const rest = createProductClient({ baseUrl: origin + '/api/v2' });
    const headers = { Authorization: 'Bearer ' + signToken(identity, { scope: 'platfolio.user' }) };
    const list = () => rest.GET('/spoke-packages', { headers });
    if (scenario !== 'verified') {
      assert.equal((await list()).response.status, privateRole ? 404 : 503);
      return;
    }

    assert.equal((await rest.GET('/spoke-packages')).response.status, 401);
    const page = await list();
    assert.equal(page.response.status, 200);
    const release = page.data?.items[0];
    assert.ok(release);
    assert.equal(release.pin.kind, 'release');
    assert.equal(release.pin.releaseId, release.id);
    assert.equal(release.pin.recipeDigest, 'sha256:' + digestHex);
    assert.equal(release.pin.sourceCommit, revision);
    assert.equal(release.pin.images?.length, 6);
    assert.ok(release.pin.images.every((image) => image.digest === digest));
    assert.doesNotMatch(JSON.stringify(page.data), /private-fixture-value|fixture-client|fixture-template/);
    const get = (releaseId: string) => rest.GET('/spoke-packages/{releaseId}', { headers, params: { path: { releaseId } } });
    assert.deepEqual((await get(release.id)).data, release);
    assert.equal((await get('another-release')).response.status, 404);

    const team = await rest.POST('/teams', { headers, body: { slug: 'fixture-team', displayName: 'Fixture team' },
      params: { header: { 'Idempotency-Key': 'fixture-spoke-team' } } });
    assert.ok(team.data?.id);
    const path = { teamId: team.data.id };
    const empty = await rest.GET('/teams/{teamId}/spokes', { params: { path }, headers });
    assert.equal(empty.response.status, 200, JSON.stringify(empty.error));
    assert.deepEqual(empty.data, { items: [] });
    const outsiderHeaders = { Authorization: 'Bearer ' + signToken(identity, { subject: 'outsider', scope: 'platfolio.user' }) };
    assert.equal((await rest.GET('/teams/{teamId}/spokes', { params: { path }, headers: outsiderHeaders })).response.status, 404);
    assert.equal((await rest.GET('/teams/{teamId}/spokes/{spokeId}', {
      params: { path: { ...path, spokeId: randomUUID() } }, headers,
    })).response.status, 404);

    const interactive = { Authorization: 'Bearer ' + signToken(identity, { scope: 'platfolio.user', extra: { azp: 'platfolio-web' } }) };
    const begin = (authorization: typeof headers) => rest.POST('/teams/{teamId}/connections', { headers: authorization,
      params: { path, header: { 'Idempotency-Key': 'fixture-workspace-connection' } },
      body: { integrationId: 'railway', continuation: 'new-spoke', label: 'Railway' },
    });
    assert.equal((await begin(headers)).response.status, 403);
    assert.equal((await begin(interactive)).response.status, 200);
    const query = '?state=provider-fixture-state&code=provider-fixture-code&iss=https://railway.example.test';
    const callback = await fetch(origin + installationAuthorizationCallback + query, { redirect: 'manual' });
    assert.equal(callback.status, 303);
    assert.equal(callback.headers.get('location'), env.PLATFOLIO_SITE_ORIGIN + '/dashboard/teams/fixture-team/spokes/new');
    assert.equal(callback.headers.get('referrer-policy'), 'no-referrer');
    assert.equal((await fetch(origin + '/api/v2/callbacks/integrations/railway' + query)).status, 404);
    assert.equal(exchanges, 1);
    const connections = await rest.GET('/teams/{teamId}/connections', { params: { path, query: { integrationId: 'railway' } }, headers });
    assert.deepEqual(connections.data?.items.map(({ label, status }) => [label, status]), [['Approved workspace', 'verified']]);
    assert.equal((await rest.GET('/teams/{teamId}/connections', { headers: outsiderHeaders, params: { path } })).response.status, 404);

    const mcp = new Client({ name: 'installer-acceptance', version: '0.1.0' }, {
      versionNegotiation: { mode: { pin: '2026-07-28' } },
    });
    t.after(() => mcp.close());
    const token = signToken(identity, { audience: apiOrigin + '/mcp', scope: 'platfolio.user spokes:read' });
    await mcp.connect(new StreamableHTTPClientTransport(new URL('/mcp', origin), {
      requestInit: { headers: { Authorization: 'Bearer ' + token } },
    }));
    assert.deepEqual((await mcp.listTools()).tools.map(({ name }) => name).sort(),
      ['platfolio_get_spoke', 'platfolio_get_spoke_package', 'platfolio_list_spoke_packages', 'platfolio_list_spokes']);
    const toolResult = await mcp.callTool({ name: 'platfolio_get_spoke_package', arguments: { releaseId: release.id } });
    assert.deepEqual(toolResult.structuredContent, { ok: true, result: release });
    const spokes = await mcp.callTool({ name: 'platfolio_list_spokes', arguments: path });
    assert.deepEqual(spokes.structuredContent, { ok: true, result: { items: [] } });
  });
}
