import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createIdentityFixture, dropSchema, RAILWAY_AUTHORIZATION_CALLBACK, signToken } from '@platfolio/contracts';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createProductClient } from '@platfolio/ui/sdk';
import { productGateway } from '../src/product.ts';
import { githubFixtureCommit, githubFixtureCompose, githubFixtureRepo, githubFixtureTag } from '../../control-plane/test/fixtures-github-connection.ts';
import { verifyMarketplaceReenrollment } from './fixtures/marketplace-disconnection.ts';
import { registryUpstreamFixture, verifyRegistryUpstream } from './fixtures/registry-upstream.ts';

const database = process.env.PLATFOLIO_DB_URL;
test('the managed spoke journals relay and vault setup with owner-scoped recovery', { skip: !database }, async (t) => {
  const id = randomUUID();
  const owner = randomUUID();
  const identity = createIdentityFixture();
  const schema = 'spoke_setup_' + id.replaceAll('-', '');
  process.env.PLATFOLIO_DB_SCHEMA = schema;
  process.env.PLATFOLIO_DB_MIGRATE = 'true';
  const env = { PLATFOLIO_INSTALLATION_ID: id, PLATFOLIO_DEPLOY_PROFILE: 'spoke', PLATFOLIO_API_ORIGIN: 'https://api.fixture.test',
    PLATFOLIO_SITE_ORIGIN: 'https://site.fixture.test', PLATFOLIO_ALLOWED_ORIGINS: 'https://site.fixture.test',
    PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs', PLATFOLIO_INSTALL_OWNER_SUBJECT: owner, PLATFOLIO_PRIVATE_SETUP_KEY: 'h'.repeat(43),
    PLATFOLIO_LAUNCH_TEAM: 'team-' + owner, PLATFOLIO_LAUNCH_WORKER_URL: 'http://127.0.0.1:39183',
    PLATFOLIO_LAUNCH_WORKER_KEY: 'w'.repeat(43), HOST: '127.0.0.1', PORT: '0' };
  const config = configFromEnv(env);
  const headers = (subject: string, client = 'platfolio-web') => ({
    Authorization: 'Bearer ' + signToken(identity, { subject, scope: 'platfolio.user', extra: { azp: client } }),
  });
  const ownerHeaders = headers(owner);
  const strangerHeaders = headers('unrelated-local-account');
  let smtpConfigured = false;
  let temporaryPasswordActive = true;
  let providerWrites = 0;
  let vaultWrites = 0;
  let marketplaceWrites = 0;
  let linked = false;
  let marketplaceRevoked = false;
  let marketplaceRevocations = 0;
  const freshAuthorization = randomUUID();
  let reachable = false;
  let railwayConnected = false;
  let railwayRevoked = false;
  let railwayVersion = 0;
  let railwayDisconnects = 0;
  let railwayBegins = 0;
  let railwayCallbacks = 0;
  let railwayState = '';
  let githubRegistered = false;
  let githubInstalled = false;
  let githubRegistrations = 0;
  let githubDisconnects = 0;
  let githubReads = 0;
  const hubTeamId = 'launch-hub-team';
  let vault: 'uninitialized' | 'sealed' | 'ready' | 'unreachable' | 'setup-required' = 'uninitialized';
  const workerPublicKey = 'A'.repeat(564);
  const encryptedHandoff = 'v1.Zml4dHVyZQ==.YWJjZA==.' + 'Y'.repeat(48);
  const upstream = registryUpstreamFixture(encryptedHandoff);
  const encryptedRecovery = 'A'.repeat(512);
  const input = { host: 'mail.example.test', port: 2465, username: 'owner', password: 'local-test-password', from: 'alerts@example.test', transport: 'tls' as const };
  const fetcher: typeof fetch = async (resource, options) => {
    const url = new URL(String(resource));
    if (url.pathname.endsWith('/certs')) return Response.json({ keys: [identity.jwk] });
    if (url.pathname.endsWith('/token')) return Response.json({ access_token: 'fixture-service-access' });
    if (url.pathname.endsWith('/users/' + owner)) return Response.json({
      requiredActions: temporaryPasswordActive ? ['UPDATE_PASSWORD'] : [], email: 'owner@example.test',
    });
    if (url.pathname === '/admin/realms/platfolio') return Response.json({ resetPasswordAllowed: smtpConfigured,
      attributes: { 'platfolio.smtp-verified': String(smtpConfigured) } });
    if (url.pathname.endsWith('/relay')) {
      const authorized = new Headers(options?.headers).get('authorization') === ownerHeaders.Authorization;
      if (!authorized) return Response.json({ canConfigure: false, configured: false });
      if (options?.method === 'POST') {
        const { username, ...settings } = input;
        assert.deepEqual(JSON.parse(String(options.body)), { ...settings, user: username });
        providerWrites++;
        await delay(40);
        smtpConfigured = true;
        return new Response(null, { status: 204 });
      }
      return Response.json({ canConfigure: true, configured: smtpConfigured, verified: smtpConfigured,
        ...(smtpConfigured ? { relay: { host: input.host, port: input.port, user: input.username, from: input.from,
          transport: input.transport, password: 'never-return-provider-password' } } : {}) });
    }
    if (url.pathname === '/launch') {
      const command = JSON.parse(String(options?.body));
      if (command.action === 'setup') {
        if (command.body !== undefined) assert.deepEqual(command.body, { vaultOnly: true });
        return Response.json({ openBao: vault,
          openBaoAutoUnseal: 'configured', ...(command.body ? {} : { railway: railwayConnected ? 'connected' : 'connect',
            railwayTarget: 'approved-workspace', ...(railwayRevoked ? { railwayDisconnected: true } : {}) }),
          ...(vault === 'ready' ? {} : { workerKey: workerPublicKey }) });
      }
      if (command.action === 'vault-recovery') {
        assert.deepEqual(command.body, { action: 'initialize', encryptedHandoff });
        vaultWrites++;
        await delay(40);
        vault = 'sealed';
        return Response.json({ verified: true });
      }
      if (command.action === 'vault-recovery-file') return Response.json({ encryptedRecovery });
      if (command.action === 'marketplace-managed-status') {
        return Response.json({ state: marketplaceRevoked ? 'revoked' : linked ? 'connected' : 'unconnected', hubTeamId });
      }
      if (command.action === 'marketplace-connect-managed') {
        assert.equal(command.body.hubTeamId, hubTeamId);
        if (marketplaceRevoked) {
          if (command.body.enrollmentIntentId !== freshAuthorization) return Response.json('refused');
          marketplaceRevoked = false;
        }
        marketplaceWrites++;
        await delay(40);
        linked = reachable;
        return Response.json(linked ? 'enrolled' : 'unavailable');
      }
      if (command.action === 'marketplace-disconnect-target') {
        return linked && !marketplaceRevoked ? Response.json({ revision: 2, hubTeamId, label: 'Fixture team' }) : new Response(null, { status: 409 });
      }
      if (command.action === 'marketplace-disconnect') {
        assert.equal(command.body.revision, 2);
        marketplaceRevocations++;
        await delay(40);
        marketplaceRevoked = true;
        return Response.json('revoked');
      }
      if (command.action === 'github-connection-status') return Response.json({
        status: githubDisconnects ? 'revoked' : githubInstalled ? 'verified' : 'pending',
        ...(githubRegistered ? { slug: 'platfolio-fixture-app' } : {}),
        ...(githubInstalled ? { repositories: ['platfolio-fixtures/source-fixture'] } : {}),
      });
      if (command.action === 'github-repository-tags') {
        return githubInstalled && command.body.repository === githubFixtureRepo
          ? Response.json({ items: [githubFixtureTag], hasNext: false }) : new Response(null, { status: 404 });
      }
      if (command.action === 'github-compose-source') {
        const { repository, tag, composePath } = command.body;
        const commit = githubFixtureCommit;
        const path = 'hostingDefaultsPath' in command.body ? command.body.hostingDefaultsPath : undefined;
        githubReads++;
        return githubInstalled && repository === githubFixtureRepo && tag === githubFixtureTag && composePath === 'infra/compose.yaml'
          ? Response.json({ repository, tag, commit, composePath, text: githubFixtureCompose,
            ...(path ? { hostingDefaults: { state: 'missing', filename: path } } : {}) }) : new Response(null, { status: 422 });
      }
      if (command.action === 'github-register') {
        assert.equal(command.body.account, 'platfolio-fixtures');
        assert.equal(command.body.kind, 'organization');
        assert.equal(command.body.code, '1234567890abcdef1234');
        assert.equal(command.body.siteOrigin, env.PLATFOLIO_SITE_ORIGIN);
        githubRegistered = true;
        githubRegistrations++;
        return Response.json(true);
      }
      if (command.action === 'github-disconnect-target') return Response.json({
        resource: 'platfolio-fixtures/platfolio-fixture-app', revision: 1, installationId: 27,
        fingerprint: 'a'.repeat(64), repositories: ['platfolio-fixtures/source-fixture'],
      });
      if (command.action === 'github-disconnect') {
        assert.equal(command.body.resource, 'platfolio-fixtures/platfolio-fixture-app');
        assert.equal(command.body.revision, 1);
        assert.equal(command.body.installationId, 27);
        githubDisconnects++;
        githubRegistered = false;
        githubInstalled = false;
        return Response.json('revoked');
      }
      if (command.action === 'registry-status') return upstream.read();
      if (command.action === 'registry-upstream-attach') return upstream.attach(command.body);
      if (command.action === 'authorize') {
        railwayBegins++;
        railwayState = String(railwayBegins).repeat(43);
        return Response.json({ authorizationUrl: 'https://backboard.railway.com/oauth/auth?state=' + railwayState });
      }
      if (command.action === 'callback') {
        assert.equal(new Headers(options?.headers).get('authorization'), 'Bearer ' + env.PLATFOLIO_LAUNCH_WORKER_KEY);
        assert.equal(command.body.state, railwayState);
        railwayCallbacks++;
        railwayConnected = command.body.code === 'fixture-scope-approved';
        if (railwayConnected) {
          railwayRevoked = false;
          railwayVersion++;
        }
        return Response.json(railwayConnected);
      }
      if (command.action === 'railway-disconnect-target') {
        return railwayConnected ? Response.json({ revision: railwayVersion, resource: 'approved-workspace' })
          : new Response(null, { status: 409 });
      }
      if (command.action === 'railway-disconnect') {
        if (command.body.revision !== railwayVersion || command.body.resource !== 'approved-workspace') return Response.json('stale');
        railwayDisconnects++;
        await delay(40);
        railwayConnected = false;
        railwayRevoked = true;
        railwayVersion++;
        return Response.json('revoked');
      }
      return Response.json({ state: 'disconnected' });
    }
    throw new Error('Unexpected provider request');
  };
  const app = await boot(config, fetcher, [productGateway(config, env, fetcher)]);
  t.after(async () => { await app.stop(); await dropSchema(database!, schema); });
  const origin = `http://127.0.0.1:${String(app.address.port)}`;
  const rest = createProductClient({ baseUrl: origin + '/api/v2' });
  const handoff = await fetch(origin + '/api/v1/setup');
  assert.equal(handoff.status, 200);
  assert.equal(handoff.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await handoff.json(), { smtpRequired: true, smtpConfigured: false, temporaryPasswordActive: true });
  assert.equal((await rest.GET('/setup', { headers: strangerHeaders })).response.status, 403);
  assert.equal((await rest.GET('/setup', { headers: ownerHeaders })).data?.currentStep, 'change_password');
  temporaryPasswordActive = false;
  const retired = await fetch(origin + '/api/v1/setup');
  assert.equal(retired.status, 200);
  assert.deepEqual(await retired.json(), { smtpRequired: true, smtpConfigured: false, temporaryPasswordActive: false });
  assert.equal((await rest.GET('/setup', { headers: ownerHeaders })).data?.currentStep, 'verify_mail');
  assert.equal((await rest.GET('/teams', { headers: ownerHeaders })).response.status, 503);
  assert.equal((await rest.GET('/setup/mail', { headers: strangerHeaders })).response.status, 403);
  const read = await rest.GET('/setup/mail', { headers: ownerHeaders });
  assert.deepEqual(read.data, { state: 'unconfigured' });
  assert.ok(read.response.headers.get('etag'));
  const save = () => rest.PUT('/setup/mail', { headers: ownerHeaders, body: input, params: {
    header: { 'Idempotency-Key': 'verify-fixture-relay' },
  } });
  const [first, second] = await Promise.all([save(), save()]);
  assert.equal(first.response.status, 202, JSON.stringify(first.error));
  assert.ok(first.data);
  assert.equal(second.data?.id, first.data.id);
  const path = { operationId: first.data.id };
  assert.equal((await rest.GET('/operations/{operationId}', { headers: strangerHeaders, params: { path } })).response.status, 404);
  const result = () => rest.GET('/operations/{operationId}', { headers: ownerHeaders, params: { path } });
  for (let attempt = 0; attempt < 25 && (await result()).data?.state !== 'succeeded'; attempt++) await delay(20);
  assert.equal((await result()).data?.state, 'succeeded');
  assert.equal(providerWrites, 1);
  assert.doesNotMatch(JSON.stringify((await result()).data), /test-password|provider-password/);
  const saved = (await rest.GET('/setup/mail', { headers: ownerHeaders })).data;
  assert.deepEqual(saved, { state: 'ready', host: input.host, port: input.port, username: input.username, from: input.from, transport: 'tls' });
  assert.equal((await rest.GET('/setup', { headers: ownerHeaders })).data?.currentStep, 'prepare_vault');
  assert.equal((await rest.GET('/teams', { headers: ownerHeaders })).response.status, 200);
  const updateStatus = () => rest.GET('/workspace-updates', { headers: ownerHeaders });
  assert.deepEqual((await updateStatus()).data, { deploymentControl: 'unverified', status: 'unverified' });
  assert.equal((await rest.GET('/setup/vault', { headers: ownerHeaders })).data?.workerPublicKey, workerPublicKey);
  assert.equal((await rest.GET('/setup/vault', { headers: strangerHeaders })).data?.workerPublicKey, undefined);
  const initialize = (headers: typeof ownerHeaders, handoff = encryptedHandoff) => rest.POST('/setup/vault/recovery', {
    headers, params: { header: { 'Idempotency-Key': 'initialize-fixture-vault' } },
    body: { action: 'initialize', encryptedHandoff: handoff },
  });
  assert.equal((await initialize(strangerHeaders)).response.status, 403);
  assert.equal((await initialize(ownerHeaders, 'plaintext-recovery-data')).response.status, 400);
  const [init, retry] = await Promise.all([initialize(ownerHeaders), initialize(ownerHeaders)]);
  assert.equal(init.response.status, 202, JSON.stringify(init.error));
  assert.ok(init.data);
  assert.equal(retry.data?.id, init.data.id);
  const recoveryPath = { operationId: init.data.id };
  const recovery = (headers: typeof ownerHeaders, operationId = recoveryPath.operationId) => rest.GET('/setup/vault/recovery/{operationId}', {
    headers, params: { path: { operationId } },
  });
  assert.equal((await recovery(strangerHeaders)).response.status, 403);
  assert.equal((await recovery(headers(owner, 'machine-fixture'))).response.status, 403);
  assert.equal((await recovery(ownerHeaders, path.operationId)).response.status, 404);
  const operation = () => rest.GET('/operations/{operationId}', { headers: ownerHeaders, params: { path: recoveryPath } });
  for (let attempt = 0; attempt < 25 && (await operation()).data?.state !== 'succeeded'; attempt++) await delay(20);
  const completed = (await operation()).data;
  assert.equal(completed?.state, 'succeeded');
  assert.doesNotMatch(JSON.stringify(completed), /Zml4dHVyZQ/);
  assert.equal(vaultWrites, 1);
  const artifact = await recovery(ownerHeaders);
  assert.deepEqual(artifact.data, { encryptedRecovery });
  assert.equal(artifact.response.headers.get('cache-control'), 'no-store');
  assert.equal((await rest.GET('/setup/vault', { headers: strangerHeaders })).data?.recovery, undefined);
  assert.deepEqual((await rest.GET('/setup/vault', { headers: ownerHeaders })).data, { state: 'sealed', autoUnseal: true });
  vault = 'unreachable';
  const starting = await rest.GET('/setup/vault', { headers: ownerHeaders });
  assert.deepEqual(starting.data, { state: 'degraded', autoUnseal: true,
    evidence: { source: 'worker', freshness: 'current', result: 'pending', reference: 'vault-unavailable' } });
  vault = 'setup-required';
  const needsWorkerAccess = await rest.GET('/setup/vault', { headers: ownerHeaders });
  assert.equal(needsWorkerAccess.data?.evidence?.reference, 'vault-worker-access');
  assert.equal(needsWorkerAccess.data?.workerPublicKey, workerPublicKey);
  assert.ok(needsWorkerAccess.data?.recovery);
  vault = 'ready';
  assert.deepEqual((await rest.GET('/setup/vault', { headers: ownerHeaders })).data, { state: 'ready', autoUnseal: true,
    recovery: { rel: 'download', href: 'https://api.fixture.test/api/v2/setup/vault/recovery/' + init.data.id } });
  assert.equal((await rest.GET('/setup', { headers: ownerHeaders })).data?.currentStep, 'connect_services');

  const select = (marketplace: boolean, key: string) => rest.PUT('/setup', { headers: ownerHeaders,
    params: { header: { 'Idempotency-Key': key } }, body: { registry: 'included', marketplace } });
  assert.equal((await select(false, 'save-skip-marketplace')).data?.currentStep, 'ready');
  assert.equal((await select(true, 'save-skip-marketplace')).response.status, 409);
  assert.equal((await select(true, 'save-connect-marketplace')).data?.currentStep, 'connect_services');
  const team = { teamId: env.PLATFOLIO_LAUNCH_TEAM };
  const enroll = (key: string, id = hubTeamId, headers = ownerHeaders) => rest.POST('/teams/{teamId}/marketplace-connection', { headers,
    params: { path: team, header: { 'Idempotency-Key': key } }, body: { hubTeamId: id, enable: true } });
  assert.equal((await enroll('stranger-marketplace', hubTeamId, strangerHeaders)).response.status, 404);
  assert.equal((await enroll('wrong-team-marketplace', 'other-hub-team')).response.status, 422);
  const unavailable = await enroll('marketplace-unavailable');
  assert.ok(unavailable.data);
  async function waitForOperation(operationId: string, expected: string) {
    const read = () => rest.GET('/operations/{operationId}', { headers: ownerHeaders, params: { path: { operationId } } });
    for (let attempt = 0; attempt < 25 && (await read()).data?.state !== expected; attempt++) await delay(20);
    assert.equal((await read()).data?.state, expected);
  }
  await waitForOperation(unavailable.data.id, 'uncertain');
  assert.equal((await rest.GET('/setup', { headers: ownerHeaders })).data?.marketplace, 'failed');
  reachable = true;
  const [link, replay] = await Promise.all([enroll('marketplace-retry'), enroll('marketplace-retry')]);
  assert.ok(link.data);
  assert.equal(replay.data?.id, link.data.id);
  await waitForOperation(link.data.id, 'succeeded');
  const connection = await rest.GET('/teams/{teamId}/marketplace-connection', { headers: ownerHeaders, params: { path: team } });
  assert.deepEqual(connection.data, { state: 'connected', hubTeamId });
  const directory = await rest.GET('/teams/{teamId}/connections/{connectionId}', { headers: ownerHeaders,
    params: { path: { ...team, connectionId: 'marketplace' } } });
  assert.deepEqual(directory.data, { id: 'marketplace', integrationId: 'marketplace', teamId: team.teamId,
    label: 'Platfolio marketplace', status: 'verified', allowedResources: [hubTeamId] });
  assert.equal(marketplaceWrites, 2);
  assert.equal((await rest.GET('/setup', { headers: ownerHeaders })).data?.currentStep, 'ready');

  const railwayPath = { ...team, connectionId: 'railway' };
  const readRailway = () => rest.GET('/teams/{teamId}/connections/{connectionId}', { headers: ownerHeaders, params: { path: railwayPath } });
  assert.equal((await readRailway()).data?.status, 'pending');
  assert.deepEqual((await readRailway()).data?.allowedResources, ['approved-workspace']);
  const startRailway = (headers = ownerHeaders, resource?: string) => rest.POST('/teams/{teamId}/connections', { headers,
    params: { path: team, header: { 'Idempotency-Key': 'spoke-railway-first-connect' } },
    body: { integrationId: 'railway', label: 'Railway', continuation: 'connection-detail', ...(resource ? { resource } : {}) },
  });
  assert.equal((await startRailway(strangerHeaders)).response.status, 404);
  assert.equal((await startRailway(headers(owner, 'machine-fixture'))).response.status, 403);
  assert.equal((await startRailway(ownerHeaders, 'other-workspace')).response.status, 422);
  const start = await startRailway();
  assert.ok(start.data, JSON.stringify(start.error));
  assert.deepEqual((await startRailway()).data, start.data);
  assert.equal(railwayBegins, 1);
  const returned = (state: string, code: string, path = RAILWAY_AUTHORIZATION_CALLBACK) => fetch(
    origin + path + '?' + new URLSearchParams({ state, code, iss: 'https://backboard.railway.com' }), { redirect: 'manual' });
  assert.equal((await returned('other-state', 'fixture-scope-approved')).status, 404);
  assert.equal(railwayCallbacks, 0);
  const wrong = await returned(railwayState, 'wrong-workspace');
  assert.equal(wrong.status, 303);
  const workspaceSlug = new URL(wrong.headers.get('location')!).pathname.split('/')[3];
  assert.ok(workspaceSlug);
  const destination = env.PLATFOLIO_SITE_ORIGIN + '/dashboard/teams/' + workspaceSlug + '/connections/railway';
  assert.equal(wrong.headers.get('location'), destination + '?railway=retry');
  assert.equal((await returned(railwayState, 'fixture-scope-approved')).status, 404);
  assert.equal((await readRailway()).data?.status, 'pending');
  const reconnect = (key = randomUUID()) => rest.POST('/teams/{teamId}/connections/{connectionId}/reauthorization', { headers: ownerHeaders,
    params: { path: railwayPath, header: { 'Idempotency-Key': key } }, body: { continuation: 'connection-detail' },
  });
  const expired = await reconnect();
  assert.ok(expired.data, JSON.stringify(expired.error));
  const expiryTime = Date.parse(expired.data.expiresAt);
  const clock = t.mock.method(Date, 'now', () => expiryTime + 1);
  try {
    const lateReturn = await returned(railwayState, 'fixture-scope-approved', '/api/v2/callbacks/integrations/railway');
    assert.equal(lateReturn.status, 303);
    assert.equal(lateReturn.headers.get('location'), destination + '?railway=expired');
    assert.equal((await returned(railwayState, 'fixture-scope-approved')).status, 404);
  } finally { clock.mock.restore(); }
  assert.equal(railwayCallbacks, 1, 'the worker never receives an expired authorization code');
  assert.equal((await readRailway()).data?.status, 'pending');
  const consent = await reconnect();
  assert.ok(consent.data, JSON.stringify(consent.error));
  assert.equal((await returned(railwayState, 'fixture-scope-approved', '/api/v2/callbacks/integrations/railway')).headers.get('location'),
    destination + '?railway=connected');
  assert.equal((await readRailway()).data?.status, 'verified');
  assert.equal(railwayCallbacks, 2);

  const mcp = new Client({ name: 'private-setup-fixture', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  t.after(() => mcp.close());
  const mcpToken = signToken(identity, { subject: owner, audience: env.PLATFOLIO_API_ORIGIN + '/mcp',
    scope: 'platfolio.user setup:read setup:plan connect:read connect:plan plan:read registry:read apps:write' });
  await mcp.connect(new StreamableHTTPClientTransport(new URL('/mcp', `http://127.0.0.1:${String(app.address.port)}`), {
    requestInit: { headers: { Authorization: 'Bearer ' + mcpToken } },
  }));
  assert.deepEqual((await updateStatus()).data, { deploymentControl: 'unverified', status: 'unverified' });
  const observed = await mcp.callTool({ name: 'platfolio_get_marketplace_connection', arguments: team });
  assert.deepEqual(observed.structuredContent, { ok: true, result: connection.data });
  const railwayObserved = await mcp.callTool({ name: 'platfolio_get_connection', arguments: railwayPath });
  const railwayResult = railwayObserved.structuredContent as { ok?: boolean; result?: { status?: string } } | undefined;
  assert.equal(railwayResult?.ok, true);
  assert.equal(railwayResult?.result?.status, 'verified');
  const starter = await app.ctx.store.createInstance({ teamId: team.teamId, name: 'starter-web', template: 'starter-web', provider: 'railway' });
  assert.ok(starter.ok);
  const railwayInput = { action: 'disconnect' as const, connectionId: 'railway' };
  const railwayPreview = (key: string, headers = ownerHeaders) => rest.POST('/teams/{teamId}/connection-plans', {
    headers, params: { path: team, header: { 'Idempotency-Key': key } }, body: railwayInput,
  });
  assert.equal((await railwayPreview(randomUUID(), strangerHeaders)).response.status, 404);
  const railwayKey = randomUUID();
  const reviewed = (await railwayPreview(railwayKey)).data;
  assert.ok(reviewed);
  assert.ok(reviewed.changes.includes('App: starter-web'));
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_connection_change',
    arguments: { ...team, requestKey: railwayKey, input: railwayInput } })).structuredContent, { ok: true, result: reviewed });
  const railwayParams = { path: { planId: reviewed.id }, header: { 'Idempotency-Key': randomUUID() } };
  const railwayApproval = (await rest.POST('/plans/{planId}/approvals', {
    headers: ownerHeaders, params: railwayParams, body: { digest: reviewed.digest },
  })).data;
  assert.ok(railwayApproval);
  const removeRailway = () => rest.POST('/plans/{planId}/applications', {
    headers: ownerHeaders, params: railwayParams, body: { digest: reviewed.digest, approvalId: railwayApproval.id },
  });
  assert.ok((await reconnect()).data);
  const [removal, repeatedRemoval] = await Promise.all([removeRailway(), removeRailway()]);
  assert.equal(removal.response.status, 202, JSON.stringify(removal.error));
  assert.deepEqual(repeatedRemoval.data, removal.data);
  assert.equal(railwayDisconnects, 1);
  assert.equal((await returned(railwayState, 'fixture-scope-approved')).status, 404);
  assert.equal((await readRailway()).data?.status, 'revoked');
  assert.deepEqual(await app.ctx.store.getInstance(starter.value.id), starter);
  assert.ok((await reconnect()).data);
  assert.equal((await returned(railwayState, 'fixture-scope-approved')).headers.get('location'), destination + '?railway=connected');
  assert.deepEqual((await removeRailway()).data, removal.data);
  assert.equal((await readRailway()).data?.status, 'verified');
  assert.equal(railwayDisconnects, 1);
  const githubPath = { ...team, connectionId: 'github' };
  const readGithub = () => rest.GET('/teams/{teamId}/connections/{connectionId}', { headers: ownerHeaders, params: { path: githubPath } });
  const startGithub = (key: string, headers = ownerHeaders, resource = 'organization:platfolio-fixtures') =>
    rest.POST('/teams/{teamId}/connections', { headers, params: { path: team, header: { 'Idempotency-Key': key } },
      body: { integrationId: 'github', label: 'GitHub', continuation: 'connection-detail', resource } });
  assert.equal((await readGithub()).data?.status, 'pending');
  assert.equal((await startGithub(randomUUID(), strangerHeaders)).response.status, 404);
  assert.equal((await startGithub(randomUUID(), headers(owner, 'machine-fixture'))).response.status, 403);
  assert.equal((await startGithub(randomUUID(), ownerHeaders, 'organization:bad/account')).response.status, 422);
  const githubKey = randomUUID();
  const registration = (await startGithub(githubKey)).data;
  assert.ok(registration);
  assert.deepEqual((await startGithub(githubKey)).data, registration);
  assert.deepEqual((await startGithub(randomUUID())).data, registration);
  assert.equal((await startGithub(githubKey, ownerHeaders, 'personal:another-account')).response.status, 409);
  const githubTarget = new URL(registration.href);
  assert.equal(githubTarget.origin + githubTarget.pathname, 'https://github.com/organizations/platfolio-fixtures/settings/apps/new');
  const githubState = githubTarget.searchParams.get('state')!;
  const githubCallback = (state: string) => fetch(origin + '/api/v2/callbacks/integrations/github?' +
    new URLSearchParams({ state, code: '1234567890abcdef1234' }), { redirect: 'manual' });
  assert.equal((await githubCallback('x'.repeat(43))).status, 404);
  const githubReturn = await githubCallback(githubState);
  assert.equal(githubReturn.status, 303);
  assert.match(githubReturn.headers.get('location') ?? '', /^https:\/\/site\.fixture\.test\/dashboard\/teams\/[^/]+\/connections\/github\?github=registered$/);
  assert.equal((await githubCallback(githubState)).status, 404);
  assert.equal(githubRegistrations, 1);
  assert.equal((await readGithub()).data?.status, 'pending');
  const githubReconnect = await rest.POST('/teams/{teamId}/connections/{connectionId}/reauthorization', {
    headers: ownerHeaders, params: { path: githubPath, header: { 'Idempotency-Key': randomUUID() } },
    body: { continuation: 'connection-detail' } });
  assert.equal(githubReconnect.data?.href, 'https://github.com/apps/platfolio-fixture-app/installations/new');
  githubInstalled = true;
  const github = (await readGithub()).data;
  assert.equal(github?.status, 'verified');
  assert.deepEqual(github?.allowedResources, ['platfolio-fixtures/source-fixture']);
  const mcpGithub = (await mcp.callTool({ name: 'platfolio_get_connection', arguments: githubPath })).structuredContent as
    { result?: typeof github } | undefined;
  assert.deepEqual(mcpGithub, { ok: true, result: { ...github, evidence: {
    ...github?.evidence, observedAt: mcpGithub?.result?.evidence?.observedAt } } });
  const tagParams = { path: team, query: { repository: githubFixtureRepo } };
  const tags = await rest.GET('/teams/{teamId}/connections/github/tags', { headers: ownerHeaders, params: tagParams });
  assert.deepEqual(tags.data, { items: [githubFixtureTag] });
  assert.equal((await rest.GET('/teams/{teamId}/connections/github/tags', { headers: strangerHeaders, params: tagParams })).response.status, 404);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_list_github_repository_tags',
    arguments: { ...team, repository: githubFixtureRepo } })).structuredContent, { ok: true, result: tags.data });
  const importKey = randomUUID();
  const importedInput = { slug: 'compose-from-github', displayName: 'Compose from GitHub',
    source: { kind: 'compose' as const, repository: githubFixtureRepo, tag: githubFixtureTag,
      composePath: 'infra/compose.yaml', connectionId: 'github' } };
  const importCompose = (authorization = ownerHeaders) => rest.POST('/teams/{teamId}/apps', {
    headers: authorization, params: { path: team, header: { 'Idempotency-Key': importKey } }, body: importedInput,
  });
  assert.equal((await importCompose(strangerHeaders)).response.status, 404);
  assert.equal(githubReads, 0);
  const imported = await importCompose();
  assert.equal(imported.response.status, 202, JSON.stringify(imported.error));
  const importedApp = imported.data?.scope.appId;
  assert.ok(importedApp);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_prepare_app_draft', arguments: {
    ...team, requestKey: importKey, input: importedInput,
  } })).structuredContent, { ok: true, result: imported.data });
  assert.equal(githubReads, 1);
  const importedDefinition = (await rest.GET('/teams/{teamId}/apps/{appId}/deployment-definition',
    { headers: ownerHeaders, params: { path: { ...team, appId: importedApp } } })).data;
  assert.equal(importedDefinition?.sourceKind, 'compose');
  assert.equal(importedDefinition?.compose?.commit, githubFixtureCommit);
  assert.equal(importedDefinition?.compose?.tag, githubFixtureTag);
  assert.equal(importedDefinition?.compose?.filename, 'infra/compose.yaml');
  assert.equal(importedDefinition?.compose?.repository, githubFixtureRepo);
  assert.doesNotMatch(JSON.stringify(importedDefinition), /Selected GitHub file/);
  const importedSource = (await rest.GET('/teams/{teamId}/apps/{appId}/deployment-definition/compose',
    { headers: ownerHeaders, params: { path: { ...team, appId: importedApp } } })).data;
  assert.equal(importedSource?.text, githubFixtureCompose);
  const repoRecord = { instanceId: starter.value.id, repo: 'platfolio-fixtures/source-fixture', defaultBranch: 'main',
    actionRef: 'a'.repeat(40), installedAt: new Date().toISOString() };
  assert.ok((await app.ctx.store.putRepoConnection(repoRecord)).ok);
  const githubInput = { action: 'disconnect' as const, connectionId: 'github' };
  const githubPlanKey = randomUUID();
  const previewGithub = (headers = ownerHeaders) => rest.POST('/teams/{teamId}/connection-plans', { headers,
    params: { path: team, header: { 'Idempotency-Key': githubPlanKey } }, body: githubInput });
  assert.equal((await previewGithub(strangerHeaders)).response.status, 404);
  const ghPlan = (await previewGithub()).data;
  assert.ok(ghPlan);
  assert.ok(ghPlan.changes.includes('App: starter-web uses platfolio-fixtures/source-fixture'));
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_connection_change',
    arguments: { ...team, requestKey: githubPlanKey, input: githubInput } })).structuredContent, { ok: true, result: ghPlan });
  const ghPlanParams = { path: { planId: ghPlan.id }, header: { 'Idempotency-Key': randomUUID() } };
  const ghApproval = (await rest.POST('/plans/{planId}/approvals', { headers: ownerHeaders, params: ghPlanParams,
    body: { digest: ghPlan.digest } })).data;
  assert.ok(ghApproval);
  const disconnectGithub = () => rest.POST('/plans/{planId}/applications', { headers: ownerHeaders, params: ghPlanParams,
    body: { digest: ghPlan.digest, approvalId: ghApproval.id } });
  const [disconnected, ghReplay] = await Promise.all([disconnectGithub(), disconnectGithub()]);
  assert.equal(disconnected.response.status, 202, JSON.stringify(disconnected.error));
  assert.deepEqual(ghReplay.data, disconnected.data);
  assert.equal(githubDisconnects, 1);
  assert.equal((await readGithub()).data?.status, 'revoked');
  assert.deepEqual((await importCompose()).data, imported.data);
  assert.equal(githubReads, 1);

  assert.deepEqual(await app.ctx.store.getRepoConnection(starter.value.id), { ok: true, value: repoRecord });
  const registry = await rest.GET('/teams/{teamId}/registry', { headers: ownerHeaders, params: { path: team } });
  assert.deepEqual(registry.data, { mode: 'included', status: 'pending' });
  assert.equal((await rest.GET('/teams/{teamId}/registry', { headers: strangerHeaders, params: { path: team } })).response.status, 404);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_registry', arguments: team })).structuredContent,
    { ok: true, result: registry.data });
  await verifyRegistryUpstream({ client: rest, mcp, team, owner, headers, outsider: 'unrelated-local-account', fixture: upstream, wait: waitForOperation });
  await verifyMarketplaceReenrollment({ rest, mcp, team, ownerHeaders, strangerHeaders, owner, headers, hubTeamId,
    freshAuthorization, enroll, waitForOperation, revocations: () => marketplaceRevocations });
});
