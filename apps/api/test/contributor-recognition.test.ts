import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createIdentityFixture, developmentCycle, developmentUnitPrice, dropSchema, signToken } from '@platfolio/contracts';
import { createProductClient } from '@platfolio/ui/sdk';
import { productGateway } from '../src/product.ts';

const database = process.env.PLATFOLIO_DB_URL;
test('public recognition uses refunded invoice balances and explicit team consent', { skip: !database }, async t => {
  const issuer = createIdentityFixture();
  const projectId = 'platfolio';
  const site = 'https://hub.example.test';
  const env = {
    PLATFOLIO_DEPLOY_PROFILE: 'hub', PLATFOLIO_INSTALLATION_ID: 'contributor-fixture',
    PLATFOLIO_SITE_ORIGIN: site, PLATFOLIO_API_ORIGIN: 'https://api.hub.example.test',
    PLATFOLIO_IDENTITY_ISSUER: issuer.issuer, PLATFOLIO_IDENTITY_AUDIENCE: issuer.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: issuer.issuer + '/certs', PLATFOLIO_STRIPE_MODE: 'off',
    PLATFOLIO_SUPPORT_PROJECT: JSON.stringify({ id: projectId, title: 'Platfolio', team: 'publisher-fixture',
      hubOrigin: site, hubApiOrigin: site, intakeOrigin: site, allowedOrigins: [site], contributorThresholds: [25, 50, 100] }),
    PLATFOLIO_SUPPORT_PUBLISHER: 'a'.repeat(64), HOST: '127.0.0.1', PORT: '0',
  };
  const schema = 'contributor_' + randomUUID().replaceAll('-', '');
  const priorSchema = process.env.PLATFOLIO_DB_SCHEMA;
  const priorMigrate = process.env.PLATFOLIO_DB_MIGRATE;
  process.env.PLATFOLIO_DB_SCHEMA = schema;
  process.env.PLATFOLIO_DB_MIGRATE = 'true';
  let instance: Awaited<ReturnType<typeof boot>> | undefined;
  t.after(async () => {
    await instance?.stop();
    if (priorSchema === undefined) delete process.env.PLATFOLIO_DB_SCHEMA;
    else process.env.PLATFOLIO_DB_SCHEMA = priorSchema;
    if (priorMigrate === undefined) delete process.env.PLATFOLIO_DB_MIGRATE;
    else process.env.PLATFOLIO_DB_MIGRATE = priorMigrate;
    await dropSchema(database!, schema);
  });
  const config = configFromEnv(env);
  const keys: typeof fetch = async () => Response.json({ keys: [issuer.jwk] });
  const app = instance = await boot(config, keys, [productGateway(config, env, keys)]);
  const api = createProductClient({ baseUrl: 'http://127.0.0.1:' + app.address.port + '/api/v2' });
  const current = developmentCycle(new Date());
  const scope = 'stripe:sandbox:fixture';
  const base = { stripePriceId: 'price_Fixture', unitQuantity: 1,
    plan: { id: 'unit', title: 'Credit', amountMinor: 50, currency: 'USD' as const, monthlyCredits: 1 } };

  async function team(label: string, units: number, authorize: boolean) {
    const handle = 'studio-' + label;
    const person = await app.ctx.store.resolvePerson({ issuer: issuer.issuer, subject: handle });
    assert.ok(person.ok);
    const teamId = randomUUID();
    assert.ok((await app.ctx.store.seedInstallationTeam({ id: teamId, personId: person.value.person.id, name: handle })).ok);
    const headers = { Authorization: 'Bearer ' + signToken(issuer, { subject: handle, scope: 'platfolio.user' }) };
    const subscriptionId = randomUUID();
    const price = developmentUnitPrice(base, Math.max(1, units));
    await app.ctx.store.recordDevelopmentSubscription({
      id: subscriptionId, scope, teamId, projectId, createdAt: current.cycleStart, startsAt: current.cycleStart, status: 'active', renews: true, next: price,
    });
    const invoice = { ...current, subscriptionId, scope, invoiceRef: 'in_' + label, payment: units ? 'paid' as const : 'unpaid' as const,
      netPaidCredits: units, price };
    await app.ctx.store.recordDevelopmentPeriod(invoice);
    const path = { teamId, projectId };
    const set = (listed: boolean, key = randomUUID()) => api.PUT('/teams/{teamId}/projects/{projectId}/contributor', {
      headers, params: { path, header: { 'Idempotency-Key': key } },
      body: { listed, ...(listed ? { profile: { handle, displayName: handle, public: true } } : {}) },
    });
    const key = randomUUID();
    if (authorize) assert.equal((await set(true, key)).response.status, 200);
    return { headers, path, invoice, set, key };
  }

  const first = await team('first', 120, true);
  const second = await team('second', 64, true);
  await team('third', 40, true);
  await team('fourth', 8, true);
  await team('private', 200, false);
  await team('unpaid', 0, true);
  const list = () => api.GET('/projects/{projectId}/contributors', { params: { path: { projectId } } });
  const initial = await list();
  assert.equal(initial.response.status, 200, JSON.stringify(initial.error));
  assert.deepEqual(initial.data?.items.map(item => item.tier), [1, 2, 3, 4]);
  for (const item of initial.data!.items) assert.deepEqual(Object.keys(item).sort(), ['profile', 'team', 'tier']);
  const forbidden = await api.GET('/teams/{teamId}/projects/{projectId}/contributor', { headers: second.headers, params: { path: first.path } });
  assert.equal(forbidden.response.status, 404);
  await app.ctx.store.recordDevelopmentPeriod({ ...first.invoice, netPaidCredits: 23 });
  assert.deepEqual((await list()).data?.items.map(({ tier }) => tier), [2, 3, 4, 4]);
  assert.equal((await first.set(false)).response.status, 200);
  const retry = await first.set(true, first.key);
  assert.equal(retry.data?.listed, false);
  assert.equal((await first.set(false, first.key)).response.status, 409);
  assert.equal((await list()).data?.items.some(item => item.team === 'studio-first'), false);
});
