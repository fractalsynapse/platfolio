import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createIdentityFixture, dropSchema, signToken } from '@platfolio/contracts';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { productGateway } from '../src/product.ts';
import { spokeMarketplacePairing, type PendingMarketplacePairing } from '../../../packages/deployments/src/hosting/spoke-marketplace-pairing.ts';
import { customerMarketplaceConnection } from '../../../packages/deployments/src/hosting/customer-marketplace-connection.ts';
import type { MarketplaceGrant } from '../../../packages/deployments/src/hosting/customer-openbao.ts';
import { signMarketplacePairing } from '../../../packages/contracts/src/marketplace-pairing.ts';

test('an independently installed spoke pairs through a verified team owner, resumes, and revokes its marketplace grant', async (t) => {
  const identity = createIdentityFixture();
  const hub = 'https://hub.fixture.test';
  const env = { PLATFOLIO_INSTALLATION_ID: 'pairing-hub', PLATFOLIO_DEPLOY_PROFILE: 'hub',
    PLATFOLIO_API_ORIGIN: hub, PLATFOLIO_SITE_ORIGIN: hub, PLATFOLIO_IDENTITY_ISSUER: identity.issuer,
    PLATFOLIO_IDENTITY_AUDIENCE: identity.audience, PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs',
    PLATFOLIO_HUB_BOOTSTRAP_KEY: randomBytes(32).toString('base64url'), HOST: '127.0.0.1', PORT: '0' };
  const database = process.env.PLATFOLIO_DB_URL;
  const schema = 'ci_pairing_' + randomUUID().replaceAll('-', '');
  if (database) {
    process.env.PLATFOLIO_DB_SCHEMA = schema;
    process.env.PLATFOLIO_DB_MIGRATE = 'true';
  }
  const config = configFromEnv(env);
  const keys: typeof fetch = async () => Response.json({ keys: [identity.jwk] });
  const app = await boot(config, keys, [productGateway(config, env, keys)]);
  t.after(async () => { await app.stop(); if (database) await dropSchema(database, schema); });
  const owner = await app.ctx.store.resolvePerson({ issuer: identity.issuer, subject: 'pairing-owner' });
  assert.ok(owner.ok);
  const team = await app.ctx.store.seedInstallationTeam({ id: 'team-pairing', personId: owner.value.person.id, name: 'pairing', displayName: 'Pairing' });
  assert.ok(team.ok);
  const spokeId = randomUUID();
  let grant: MarketplaceGrant | undefined;
  let pairing: PendingMarketplacePairing | undefined;
  let grantVersion = 0;
  let pairingVersion = 0;
  let loseRedemption = true;
  const local = 'http://127.0.0.1:' + app.address.port;
  const request: typeof fetch = async (resource, init) => {
    const url = new URL(String(resource));
    assert.equal(url.origin, hub);
    const response = await fetch(new URL(url.pathname + url.search, local), init);
    if (url.pathname.endsWith('/redemption') && loseRedemption &&
          ((await response.clone().json().catch(() => null)) as { state?: string } | null)?.state === 'connected') {
      loseRedemption = false;
      throw new Error('response lost after hub committed');
    }
    return response;
  };
  const vault = {
    status: async () => 'ready' as const,
    readMarketplacePairing: async () => ({ pairing, version: pairingVersion }),
    readMarketplaceGrant: async () => ({ grant, version: grantVersion }),
    async writeMarketplacePairing(value: PendingMarketplacePairing, expected: number) {
      assert.equal(pairingVersion++, expected);
      pairing = value;
    },
    async writeMarketplaceGrant(value: MarketplaceGrant, expected: number) {
      assert.equal(grantVersion++, expected);
      grant = value;
    },
  };
  const pairingWorker = () => spokeMarketplacePairing({ hub, hubSite: hub, spokeId, workspaceName: 'Private rehearsal', vault, request });
  const worker = () => customerMarketplaceConnection(hub, vault, request, undefined, undefined, pairingWorker());
  const started = await worker().startPairing();
  assert.ok(started);
  assert.equal(new URL(started.href).searchParams.get('marketplacePairing'), started.id);
  assert.equal((await worker().managedStatus()).state, 'connecting');
  assert.ok(pairing);
  const bridge = '/api/v2/bridge/marketplace/pairings/' + started.id + '/redemption';
  const postProof = (signature: string) => request(hub + bridge, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ signature }),
  });
  assert.equal((await postProof('0'.repeat(86))).status, 404);
  const headers = (subject: string, verified = true) => ({
    Authorization: 'Bearer ' + signToken(identity, { subject, scope: 'platfolio.user',
      extra: { azp: 'platfolio-web', email: 'owner@example.test', email_verified: verified, auth_time: Math.floor(Date.now() / 1000) } }),
    'Content-Type': 'application/json', 'Idempotency-Key': 'fixture-approve-pairing',
  });
  const path = local + '/api/v2/teams/' + team.value.id + '/marketplace-pairings/' + started.id;
  assert.equal((await fetch(path, { headers: headers('another-user') })).status, 404);
  assert.equal((await fetch(path, { headers: headers('pairing-owner', false) })).status, 404);
  const response = await fetch(path, { headers: headers('pairing-owner') });
  assert.equal(response.status, 200);
  const { reviewDigest } = await response.json() as { reviewDigest: string };
  const approve = (digest: string) => fetch(path, {
    method: 'POST', headers: headers('pairing-owner'), body: JSON.stringify({ reviewDigest: digest }),
  });
  assert.equal((await approve('sha256:' + '0'.repeat(64))).status, 409);
  assert.equal((await approve(reviewDigest)).status, 200);
  assert.equal((await worker().managedStatus()).state, 'connecting');
  assert.equal((await worker().managedStatus()).state, 'connected');
  assert.equal((await worker().managedStatus()).hubTeamId, team.value.id);
  assert.deepEqual(await app.ctx.store.listMarketplaceInstallations(team.value.id), [{ installationId: spokeId, state: 'connected' }]);
  let readConnection: (() => ReturnType<Client['callTool']>) | undefined;
  if (database) {
    const spokeOrigin = 'https://spoke.fixture.test';
    const spokeSubject = randomUUID();
    const spokeTeamId = 'team-' + spokeSubject;
    const spokeEnv = { ...env, PLATFOLIO_INSTALLATION_ID: spokeId, PLATFOLIO_DEPLOY_PROFILE: 'spoke',
      PLATFOLIO_SITE_ORIGIN: spokeOrigin, PLATFOLIO_API_ORIGIN: spokeOrigin, PLATFOLIO_ALLOWED_ORIGINS: spokeOrigin, PLATFOLIO_HUB_BOOTSTRAP_KEY: undefined,
      PLATFOLIO_INSTALL_OWNER_SUBJECT: spokeSubject, PLATFOLIO_PRIVATE_SETUP_KEY: 'p'.repeat(43),
      PLATFOLIO_LAUNCH_TEAM: spokeTeamId, PLATFOLIO_LAUNCH_WORKER_URL: 'http://127.0.0.1:39183',
      PLATFOLIO_LAUNCH_WORKER_KEY: 'w'.repeat(43) };
    const spokeConfig = configFromEnv(spokeEnv);
    const spokeFetch: typeof fetch = async (url, init) => {
      const pathname = new URL(String(url)).pathname;
      if (pathname.endsWith('/token')) return Response.json({ access_token: 'fixture-service-access' });
      if (pathname === '/admin/realms/platfolio') {
        return Response.json({ resetPasswordAllowed: true, attributes: { 'platfolio.smtp-verified': 'true' } });
      }
      if (pathname === '/launch') {
        const command = JSON.parse(String(init?.body));
        if (command.action === 'marketplace-managed-status') return Response.json(await worker().managedStatus());
        return new Response(null, { status: 404 });
      }
      return keys(url, init);
    };
    const spokeSchema = schema + '_spoke';
    process.env.PLATFOLIO_DB_SCHEMA = spokeSchema;
    const spokeApp = await boot(spokeConfig, spokeFetch, [productGateway(spokeConfig, spokeEnv, spokeFetch)]);
    const mcp = new Client({ name: 'independent-pairing-rehearsal', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
    const transport = new StreamableHTTPClientTransport(new URL('/mcp', 'http://127.0.0.1:' + spokeApp.address.port), {
      requestInit: { headers: { Authorization: 'Bearer ' + signToken(identity, { subject: spokeSubject,
        audience: spokeOrigin + '/mcp', scope: 'setup:read platfolio.user' }) } },
    });
    t.after(async () => {
      await transport.terminateSession().catch(() => undefined);
      await mcp.close();
      await spokeApp.stop();
      await dropSchema(database, spokeSchema);
    });
    await mcp.connect(transport);
    const tools = await mcp.listTools();
    assert.equal(tools.tools.some(({ name }) => name.endsWith('marketplace_pairing')), false);
    readConnection = () => mcp.callTool({ name: 'platfolio_get_marketplace_connection', arguments: { teamId: spokeTeamId } });
    assert.deepEqual((await readConnection()).structuredContent, { ok: true, result: await worker().managedStatus() });
  }
  const target = await worker().disconnectTarget();
  assert.ok(target);
  assert.equal(await worker().disconnectManaged(target.revision, randomUUID()), 'revoked');
  assert.equal((await worker().managedStatus()).state, 'revoked');
  if (readConnection) assert.deepEqual((await readConnection()).structuredContent, { ok: true, result: await worker().managedStatus() });
  assert.equal((await postProof(signMarketplacePairing(hub, pairing.challenge, spokeId, pairing.signer.privateKey))).status, 409);
});
