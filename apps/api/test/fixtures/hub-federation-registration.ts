import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { CONTRACT_VERSION, createIdentityFixture, defaultIdentityConfig, signToken } from '@platfolio/contracts';
import { createKernel, disposeKernel } from '@platfolio/kernel';
import { buildCapabilities } from '../../../control-plane/src/capabilities.ts';
import { managedSignInRegistration, signInRegistrationPath } from '../../../control-plane/src/hub-sign-in-registration.ts';
import { hubSignInScope } from '../../../control-plane/src/hub-sign-in-service.ts';
import { productGateway } from '../../src/product.ts';
import { fixtureSpokeOrigin, seedMarketplaceLaunch } from './marketplace-launch.ts';

const loopback = (port: number) => 'http://127.0.0.1:' + port;
const hubApi = 'https://hub-api.fixture.test';

export async function verifyManagedRegistration(database: string, issuer: string, key: string, keycloak: typeof fetch,
  readClient: (clientId: string) => Promise<string>) {
  const registrar = managedSignInRegistration(key, issuer, hubApi, keycloak);
  const hubIdentity = createIdentityFixture();
  const hub = await createKernel({
    provider: 'fake', custody: 'strict', identity: defaultIdentityConfig(hubIdentity), identityKeys: [hubIdentity.jwk],
    store: { driver: 'memory' }, server: { host: '127.0.0.1', port: 0 },
    requiredServices: ['identity', 'server', 'store', 'extensions'],
    installationDeployment: { providers: [() => ({ id: 'railway', contract: CONTRACT_VERSION,
      workspace: { id: 'railway', revision: '0'.repeat(40), authorize() { throw new Error('No hosting calls in this rehearsal'); } },
    })] },
    extensions: buildCapabilities({ build: { version: null, commit: '0'.repeat(40), buildTime: new Date(0).toISOString() },
      marketplaceEnabled: true, hubSignInRegistrar: registrar,
      installation: { providerId: 'railway', returnTo: hubApi },
    }),
  });
  try {
    const { placement } = await seedMarketplaceLaunch(hub.store, hubIdentity.issuer, hubApi, key);
    const scope = { id: placement.intentId, teamId: placement.hubTeamId, personId: placement.actorId, environment: 'production' as const };
    const clientId = 'platfolio-spoke-' + scope.id + '-production';
    const owner = createIdentityFixture();
    const teamId = 'team-managed-fixture';
    const env = { PLATFOLIO_INSTALLATION_ID: placement.spokeId, PLATFOLIO_DEPLOY_PROFILE: 'spoke', PLATFOLIO_SITE_ORIGIN: fixtureSpokeOrigin,
      PLATFOLIO_API_ORIGIN: 'https://spoke-api.fixture.test', PLATFOLIO_IDENTITY_ISSUER: owner.issuer,
      PLATFOLIO_IDENTITY_AUDIENCE: owner.audience, PLATFOLIO_IDENTITY_JWKS_URI: owner.issuer + '/certs', HOST: '127.0.0.1', PORT: '0' };
    const config = { ...configFromEnv(env), customerLaunch: { teamId, siteOrigin: fixtureSpokeOrigin, workerUrl: loopback(1),
      workerKey: 'fixture-worker-key-for-managed-sign-in-only' }, spokeSignInRegistration: registrar.enrollment(scope, scope.environment) } as const;
    let hubAvailable = false;
    let receiverCalls = 0;
    const hubIngress = loopback(hub.server.address.port) + signInRegistrationPath;
    const transport: typeof fetch = async (url, init) => {
      if (url === env.PLATFOLIO_IDENTITY_JWKS_URI) return Response.json({ keys: [owner.jwk] });
      if (url === issuer + '/protocol/openid-connect/certs' || url === issuer + '/protocol/openid-connect/token') return fetch(url, init);
      assert.equal(url, hubApi + signInRegistrationPath);
      if (!hubAvailable) return new Response(null, { status: 503 });
      receiverCalls++;
      return fetch(hubIngress, init);
    };
    const missing = JSON.parse(registrar.enrollment(scope, 'staging')) as { grant: string };
    assert.equal((await fetch(hubIngress, { method: 'POST', headers: { authorization: 'Bearer ' + missing.grant } })).status, 404);

    const dbEnv = { PLATFOLIO_DB_URL: database, PLATFOLIO_DB_SCHEMA: 'managed_federation', PLATFOLIO_DB_MIGRATE: 'true' };
    const previous = Object.keys(dbEnv).map((name) => [name, process.env[name]] as const);
    const spoke = await (async () => {
      Object.assign(process.env, dbEnv);
      try { return await boot(config, transport, [productGateway(config, env, transport)]); }
      finally {
        for (const [name, value] of previous) {
          if (value === undefined) delete process.env[name];
          else process.env[name] = value;
        }
      }
    })();
    const store = spoke.ctx.store;
    const close = async () => {
      try { await spoke.stop(); }
      finally { await store.close(); }
    };
    try {
      const person = await store.resolvePerson({ issuer: owner.issuer, subject: 'owner' });
      assert.ok(person.ok);
      assert.ok((await store.seedInstallationTeam({ id: teamId, name: 'workspace', personId: person.value.person.id })).ok);
      const origin = loopback(spoke.address.port);
      const token = signToken(owner, { subject: 'owner', scope: 'platfolio.user', extra: { azp: 'platfolio-web' } });
      const auth = { authorization: 'Bearer ' + token };
      const option = async () => (await fetch(origin + '/api/v1/auth/hub')).json();
      async function enable(key: string, expected: 'succeeded' | 'failed') {
        const response = await fetch(origin + '/api/v2/identity/federation', { method: 'PUT',
          headers: { ...auth, 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify({ enabled: true }) });
        assert.equal(response.status, 202);
        const { id } = await response.json() as { id: string };
        for (let attempt = 0; attempt < 150; attempt++) {
          const operation = await fetch(origin + '/api/v2/operations/' + id, { headers: auth });
          assert.ok(operation.ok, 'Read the operation journal: HTTP ' + operation.status);
          if ((await operation.json() as { state?: string }).state === expected) return id;
          await delay(100);
        }
        assert.fail('Managed sign-in did not reach ' + expected);
      }
      assert.deepEqual(await option(), { enabled: false });
      await enable(randomUUID(), 'failed');
      assert.deepEqual(await option(), { enabled: false });
      hubAvailable = true;
      const key = randomUUID();
      const operation = await enable(key, 'succeeded');
      assert.equal(await enable(key, 'succeeded'), operation);
      assert.equal(receiverCalls, 1);
      assert.deepEqual(await option(), { enabled: true, issuer, clientId, scope: 'openid ' + hubSignInScope });
      const registeredId = await readClient(clientId);
      await enable(randomUUID(), 'succeeded');
      assert.equal(receiverCalls, 2);
      assert.equal(await readClient(clientId), registeredId);
      return { scope, clientId, registeredId, registrar, api: origin, ownerId: person.value.person.id, ownerToken: token, close };
    } catch (error) {
      await close();
      throw error;
    }
  } finally { await disposeKernel(hub); }
}
