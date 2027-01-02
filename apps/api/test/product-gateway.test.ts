import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createIdentityFixture, dropSchema, signToken } from '@platfolio/contracts';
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
    PLATFOLIO_DEPLOY_PROFILE: 'hub',
    PLATFOLIO_STRIPE_MODE: 'off',
    PLATFOLIO_IDENTITY_ISSUER: issuer.issuer,
    PLATFOLIO_IDENTITY_AUDIENCE: issuer.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: issuer.issuer + '/certs',
    HOST: '127.0.0.1',
    PORT: '0',
  };
  const config = configFromEnv(env);
  const keys: typeof fetch = async () => Response.json({ keys: [issuer.jwk] });
  const database = process.env.PLATFOLIO_DB_URL;
  const schema = 'product_gateway_' + randomUUID().replaceAll('-', '');
  if (database) {
    process.env.PLATFOLIO_DB_SCHEMA = schema;
    process.env.PLATFOLIO_DB_MIGRATE = 'true';
  }
  const app = await boot(config, keys, [productGateway(config, env, keys)]);
  t.after(async () => {
    await app.stop();
    if (database) await dropSchema(database, schema);
  });
  const localOrigin = `http://127.0.0.1:${String(app.address.port)}`;

  const rest = createProductClient({ baseUrl: localOrigin + '/api/v2' });
  const installation = await rest.GET('/system');
  assert.equal(installation.response.status, 200);
  assert.equal(installation.data?.id, env.PLATFOLIO_INSTALLATION_ID);
  const integrations = await rest.GET('/integrations', { params: { query: { category: 'hosting', limit: 1 } } });
  assert.deepEqual(integrations.data?.items.map(({ id }) => id), ['railway']);
  assert.ok(integrations.data?.nextCursor);
  const nextIntegration = await rest.GET('/integrations', { params: {
    query: { category: 'hosting', limit: 1, cursor: integrations.data.nextCursor },
  } });
  assert.deepEqual(nextIntegration.data?.items.map(({ id }) => id), ['ssh']);
  assert.equal((await rest.GET('/integrations', { params: { query: { cursor: integrations.data.nextCursor } } })).response.status, 400);
  const railway = await rest.GET('/integrations/{integrationId}', { params: { path: { integrationId: 'railway' } } });
  assert.equal(railway.data?.name, 'Railway');
  assert.equal((await rest.GET('/integrations/{integrationId}', { params: { path: { integrationId: 'unknown-provider' } } })).response.status, 404);

  const mcpResource = apiOrigin + '/mcp';
  for (const testGrant of [
    { audience: mcpResource, scope: 'system:read', expected: ['platfolio_get_installation'] },
    { audience: mcpResource, scope: 'integration:read', expected: ['platfolio_list_integrations', 'platfolio_get_integration'] },
    { audience: mcpResource, scope: 'marketplace:read', expected: [] },
    { audience: mcpResource, scope: 'proposals:read', expected: ['platfolio_list_proposals', 'platfolio_get_proposal', 'platfolio_list_proposal_revisions', 'platfolio_list_contributors'] },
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
      if (testGrant.scope === 'integration:read') {
        const list = await mcp.callTool({ name: 'platfolio_list_integrations', arguments: { category: 'hosting', limit: 1 } });
        assert.deepEqual(list.structuredContent, { ok: true, result: integrations.data });
        const detail = await mcp.callTool({ name: 'platfolio_get_integration', arguments: { integrationId: 'railway' } });
        assert.deepEqual(detail.structuredContent, { ok: true, result: railway.data });
      } else if (testGrant.scope === 'proposals:read') {
        const result = await rest.GET('/proposals', { params: { query: { delivery: 'delivered' } } });
        const tool = await mcp.callTool({ name: 'platfolio_list_proposals', arguments: { delivery: 'delivered' } });
        assert.equal(result.response.status, 200);
        assert.deepEqual(tool.structuredContent, { ok: true, result: result.data });
        const contributors = await rest.GET('/projects/{projectId}/contributors', { params: { path: { projectId: 'unconfigured' } } });
        const contributorTool = await mcp.callTool({ name: 'platfolio_list_contributors', arguments: { projectId: 'unconfigured' } });
        assert.equal(contributors.response.status, 404);
        assert.equal(contributorTool.isError, true);
      } else {
        const system = await mcp.callTool({ name: 'platfolio_get_installation', arguments: {} });
        assert.deepEqual(system.structuredContent, { ok: true, result: installation.data });
      }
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

  const owner = signToken(issuer, { scope: 'platfolio.user' });
  const outsider = signToken(issuer, { subject: 'outside-operator', scope: 'platfolio.user' });
  const headers = { Authorization: 'Bearer ' + owner };
  const profile = await rest.GET('/account/profile', { headers });
  const etag = profile.response.headers.get('etag');
  assert.ok(profile.data && etag);
  const profileRequest = { headers, params: { header: { 'If-Match': etag, 'Idempotency-Key': 'profile-fixture-update' } },
    body: { ...profile.data, handle: 'fixture-operator', displayName: 'Fixture Operator', public: true } };
  const publicProfile = () => rest.GET('/profiles/people/{handle}', { params: { path: { handle: 'fixture-operator' } } });
  assert.equal((await publicProfile()).response.status, 404);
  const written = await rest.PUT('/account/profile', profileRequest);
  assert.equal(written.response.status, 200);
  assert.deepEqual((await rest.PUT('/account/profile', profileRequest)).data, written.data);
  assert.equal((await rest.PUT('/account/profile', { ...profileRequest,
    params: { header: { ...profileRequest.params.header, 'Idempotency-Key': 'another-profile-update' } } })).response.status, 412);
  assert.equal((await publicProfile()).data?.displayName, 'Fixture Operator');
  const create = (displayName: string) => rest.POST('/teams', {
    headers, params: { header: { 'Idempotency-Key': 'team-creation-fixture-key' } },
    body: { slug: 'private-studio', displayName },
  });
  const creation = await Promise.all([create('Private Studio'), create('Private Studio')]);
  assert.deepEqual(creation.map(({ response }) => response.status), [201, 201]);
  assert.equal(creation[0]?.data?.id, creation[1]?.data?.id);
  assert.equal(creation[0]?.data?.role, 'owner');
  assert.equal(creation[0]?.data?.profile.public, false);
  assert.equal((await create('Different Studio')).response.status, 409);
  const teamId = creation[0]?.data?.id;
  assert.ok(teamId);
  const path = { teamId };
  assert.equal((await rest.GET('/teams/{teamId}', { params: { path },
    headers: { Authorization: 'Bearer ' + outsider } })).response.status, 404);
  const list = await rest.GET('/teams', { headers });
  assert.equal(list.data?.items.length, 1);
  const seller = await app.ctx.store.createTeam({ name: 'seller-fixture' });
  assert.ok(seller.ok);
  const pendingIds: string[] = [];
  for (const projectId of ['public-program-fixture', 'another-program-fixture']) {
    const offerId = randomUUID();
    const offer = await app.ctx.store.saveMarketplaceOfferRevision({ id: offerId, sellerTeamId: seller.value.id, revision: 1,
      offer: { kind: 'service', service: 'development-participation', projectId, title: 'Development fixture',
        available: true, monthlyPriorityCredits: 20, price: { amountMinor: 1200, currency: 'USD' } },
    }, 'seller-fixture');
    assert.ok(offer.ok);
    const pending = await app.ctx.store.beginMarketplaceCheckout(teamId, { requestId: randomUUID(), offerId,
      revision: 1, purpose: 'purchase' }, verified.data.subjectId, 'stripe:sandbox:fixture-account');
    assert.ok(pending.ok && pending.value.state === 'order');
    pendingIds.push(pending.value.order.id);
  }
  const orders = await rest.GET('/teams/{teamId}/orders', { params: { path, query: { limit: 1 } }, headers });
  assert.equal(orders.response.status, 200);
  assert.ok(orders.data?.nextCursor);
  const nextOrders = await rest.GET('/teams/{teamId}/orders', { params: { path, query: { limit: 1, cursor: orders.data.nextCursor } }, headers });
  assert.deepEqual(new Set([orders.data.items[0]?.id, nextOrders.data?.items[0]?.id]), new Set(pendingIds));
  const orderPath = { ...path, orderId: pendingIds[0]! };
  const order = await rest.GET('/teams/{teamId}/orders/{orderId}', { params: { path: orderPath }, headers });
  assert.equal(order.data?.state, 'pending');
  assert.deepEqual(order.data?.price, { amountMinor: 1200, currency: 'usd' });
  assert.equal((await rest.GET('/teams/{teamId}/orders/{orderId}', { params: { path: orderPath },
    headers: { Authorization: 'Bearer ' + outsider } })).response.status, 404);

  const query = { q: 'private studio', scope: 'team', teamId } as const;
  const search = await rest.GET('/search', { headers, params: { query } });
  assert.equal(search.response.status, 200);
  assert.deepEqual(search.data?.items, [{ kind: 'team', id: teamId, title: 'Private Studio', teamId, scope: 'team',
    link: { rel: 'team', href: 'https://fixture.example.test/dashboard/teams/private-studio' } }]);
  assert.equal((await rest.GET('/search', { params: { query } })).response.status, 401);
  assert.equal((await rest.GET('/search', { headers: { Authorization: 'Bearer ' + outsider },
    params: { query } })).response.status, 404);
  assert.equal((await rest.GET('/search', { headers, params: { query: { q: 'Private Studio', scope: 'team' } } })).response.status, 400);
  const installationSearch = (q: string, cursor?: string) => rest.GET('/search', { headers,
    params: { query: { q, scope: 'installation', limit: 1, ...(cursor ? { cursor } : {}) } } });
  const firstSearch = await installationSearch('railway');
  assert.equal(firstSearch.data?.items.length, 1);
  assert.ok(firstSearch.data?.nextCursor);
  const nextSearch = await installationSearch('railway', firstSearch.data.nextCursor);
  assert.notEqual(nextSearch.data?.items[0]?.id, firstSearch.data.items[0]?.id);
  assert.equal((await installationSearch('restore', firstSearch.data.nextCursor)).response.status, 400);

  const teamToken = signToken(issuer, { audience: mcpResource, scope: 'platfolio.user teams:read system:read' });
  const teamMcp = new Client({ name: 'team-acceptance', version: '0.1.0' }, {
    versionNegotiation: { mode: { pin: '2026-07-28' } },
  });
  try {
    await teamMcp.connect(new StreamableHTTPClientTransport(new URL('/mcp', localOrigin), {
      requestInit: { headers: { Authorization: 'Bearer ' + teamToken } },
    }));
    assert.deepEqual((await teamMcp.callTool({ name: 'platfolio_list_teams', arguments: {} })).structuredContent,
      { ok: true, result: list.data });
    assert.deepEqual((await teamMcp.callTool({ name: 'platfolio_search', arguments: query })).structuredContent,
      { ok: true, result: search.data });
  } finally {
    await teamMcp.close();
  }

  const invite = (address: string, key: string) => rest.POST('/teams/{teamId}/invitations', {
    headers, params: { path, header: { 'Idempotency-Key': key } }, body: { address, role: 'member' },
  });
  const [first, retry] = await Promise.all([
    invite('wrong-recipient@example.test', 'invitation-original-key'),
    invite('wrong-recipient@example.test', 'invitation-original-key'),
  ]);
  assert.equal(first.response.status, 201);
  assert.equal(first.data?.id, retry.data?.id);
  assert.ok(first.data?.id);
  assert.ok(first.data.invitedAt && first.data.expiresAt && Date.parse(first.data.invitedAt) < Date.parse(first.data.expiresAt));
  const invitationId = first.data.id;
  const replacementPath = { teamId, invitationId };
  const interactiveOwner = signToken(issuer, { scope: 'platfolio.user', extra: { azp: 'platfolio-web' } });
  const replacement = (address: string, key: string) => rest.POST('/teams/{teamId}/invitations/{invitationId}/replacement', {
    headers: { Authorization: 'Bearer ' + interactiveOwner },
    params: { path: replacementPath, header: { 'Idempotency-Key': key } },
    body: { address, role: 'member' },
  });
  assert.equal((await invite('unavailable@example.test', 'invitation-other-key')).response.status, 201);
  assert.equal((await replacement('unavailable@example.test', 'invitation-failed-replacement')).response.status, 409);
  const teamInvitations = await rest.GET('/teams/{teamId}/invitations', { headers, params: { path } });
  assert.equal(teamInvitations.data?.items.find(({ id }) => id === invitationId)?.status, 'pending');
  const newInvite = await replacement('invitee@example.test', 'invitation-good-replacement');
  assert.equal(newInvite.response.status, 201);
  assert.equal(newInvite.data?.delivery, 'failed');
  assert.equal(newInvite.data?.teamDisplayName, 'Private Studio');
  assert.ok(newInvite.data?.id);

  const invitee = signToken(issuer, { subject: 'invitee', scope: 'platfolio.user', email: 'invitee@example.test', emailVerified: true });
  const inviteeHeaders = { Authorization: 'Bearer ' + invitee };
  const own = await rest.GET('/account/invitations', { headers: inviteeHeaders });
  assert.ok(newInvite.data.invitedAt);
  assert.equal(own.data?.items[0]?.invitedAt, newInvite.data.invitedAt);
  assert.deepEqual(own.data?.items.map(({ id, teamDisplayName }) => [id, teamDisplayName]), [[newInvite.data.id, 'Private Studio']]);
  assert.deepEqual((await rest.GET('/account/invitations', { headers: { Authorization: 'Bearer ' + outsider } })).data?.items, []);
  const accept = await rest.POST('/account/invitations/{invitationId}/acceptance', {
    headers: inviteeHeaders, params: { path: { invitationId: newInvite.data.id }, header: { 'Idempotency-Key': 'accept-invitation-fixture' } },
  });
  assert.equal(accept.data?.role, 'member');
  assert.equal(accept.data?.id, teamId);

  const ownerPath = { teamId, memberId: verified.data.subjectId };
  const refused = await rest.DELETE('/teams/{teamId}/members/{memberId}', {
    headers, params: { path: ownerPath, header: { 'Idempotency-Key': 'refuse-last-owner-fixture' } },
  });
  assert.equal(refused.response.status, 409);
  assert.equal(refused.error?.code, 'last_owner_required');

  const inviteeSession = await session(invitee);
  assert.ok(inviteeSession.data?.subjectId);
  const memberPath = { teamId, memberId: inviteeSession.data.subjectId };
  const member = await rest.GET('/teams/{teamId}/members/{memberId}', { headers, params: { path: memberPath } });
  const revision = member.response.headers.get('ETag');
  assert.ok(revision);
  const change = (role: 'member' | 'owner', key: string) => rest.PUT('/teams/{teamId}/members/{memberId}', {
    headers, params: { path: memberPath, header: { 'Idempotency-Key': key, 'If-Match': revision } }, body: { role },
  });
  assert.equal((await change('owner', 'promotion-fixture-key')).data?.role, 'owner');
  assert.equal((await change('owner', 'promotion-fixture-key')).data?.role, 'owner');
  assert.equal((await change('member', 'stale-role-fixture-key')).response.status, 412);
  const defeated = await Promise.all([
    rest.DELETE('/teams/{teamId}/members/{memberId}', { headers,
      params: { path: memberPath, header: { 'Idempotency-Key': 'remove-invitee-race-key' } } }),
    rest.DELETE('/teams/{teamId}/members/{memberId}', { headers: inviteeHeaders,
      params: { path: ownerPath, header: { 'Idempotency-Key': 'remove-owner-race-key' } } }),
  ]);
  assert.deepEqual(defeated.map(({ response }) => response.status).sort(), [204, 404]);
  const survivingHeaders = defeated[0]?.response.status === 204 ? headers : inviteeHeaders;
  const survivors = await rest.GET('/teams/{teamId}/members', { headers: survivingHeaders, params: { path } });
  assert.deepEqual(survivors.data?.items.map(({ role }) => role), ['owner']);
});
