import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createIdentityFixture, developmentCycle, developmentUnitPrice, dropSchema, signToken } from '@platfolio/contracts';
import { createProductClient } from '@platfolio/ui/sdk';
import { productGateway } from '../src/product.ts';

const database = process.env.PLATFOLIO_DB_URL;
test('a first-party browser reviews and retries exact development renewal terms', { skip: !database }, async (t) => {
  const issuer = createIdentityFixture();
  const projectId = 'platfolio';
  const subscriptionId = randomUUID();
  const teamId = randomUUID();
  const account = 'acct_Fixture';
  const scope = 'stripe:sandbox:' + account;
  const simulated = new Date(developmentCycle(new Date()).cycleEnd);
  const { cycleStart, cycleEnd } = developmentCycle(simulated);
  const base = { stripePriceId: 'price_UnitFixture', unitQuantity: 1,
    plan: { id: 'unit-fixture', title: 'Priority credits', currency: 'USD' as const, amountMinor: 50, monthlyCredits: 1 } };
  const env = {
    PLATFOLIO_DEPLOY_PROFILE: 'hub', PLATFOLIO_INSTALLATION_ID: 'hub-fixture',
    PLATFOLIO_ALLOWED_ORIGINS: 'https://hub.example.test', PLATFOLIO_SITE_ORIGIN: 'https://hub.example.test', PLATFOLIO_API_ORIGIN: 'https://api.hub.example.test',
    PLATFOLIO_IDENTITY_ISSUER: issuer.issuer, PLATFOLIO_IDENTITY_AUDIENCE: issuer.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: issuer.issuer + '/certs',
    PLATFOLIO_STRIPE_MODE: 'sandbox', PLATFOLIO_STRIPE_ACCOUNT: account,
    PLATFOLIO_STRIPE_KEY: 'sk_test_Fixture', PLATFOLIO_STRIPE_WEBHOOK_SECRET: 'whsec_Fixture',
    PLATFOLIO_DEVELOPMENT_SUBSCRIPTIONS: JSON.stringify({ projectId, prices: [base], testClockTeamId: teamId }),
    HOST: '127.0.0.1', PORT: '0',
  };
  const config = configFromEnv(env);
  let quantity = 50;
  let renews = true;
  let writes = 0;
  let loseResponse = true;
  const price = { id: base.stripePriceId, active: true, livemode: false, currency: 'usd', unit_amount: 50,
    billing_scheme: 'per_unit', recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' } };
  const provider: typeof fetch = async (value, options) => {
    const url = new URL(String(value));
    if (url.origin === issuer.issuer || url.href === issuer.issuer + '/certs') return Response.json({ keys: [issuer.jwk] });
    assert.equal(url.origin, 'https://api.stripe.com');
    if (url.pathname === '/v1/account') return Response.json({ id: account });
    if (url.pathname === '/v1/prices/' + base.stripePriceId) return Response.json(price);
    assert.equal(url.pathname, '/v1/subscriptions/sub_Fixture');
    if (options?.body instanceof URLSearchParams) {
      writes++;
      const form = options.body;
      assert.equal(form.get('proration_behavior'), 'none');
      assert.match(new Headers(options.headers).get('idempotency-key') ?? '', /^platfolio-renewal-/);
      renews = form.get('cancel_at_period_end') === 'false';
      if (renews) quantity = Number(form.get('items[0][quantity]'));
      if (loseResponse) { loseResponse = false; throw new Error('Provider committed the update before the response was lost'); }
    }
    return Response.json({
      id: 'sub_Fixture', livemode: false, status: 'active', cancel_at_period_end: !renews,
      ...(url.searchParams.getAll('expand[]').includes('test_clock') ? { test_clock: {
        id: 'clock_Fixture', object: 'test_helpers.test_clock', livemode: false,
        frozen_time: simulated.getTime() / 1000, status: 'ready',
      } } : {}),
      metadata: { platfolio_development: subscriptionId, platfolio_scope: scope },
      items: { has_more: false, data: [{ id: 'si_Fixture', quantity, price,
        current_period_end: Date.parse(cycleEnd) / 1000 }] },
    });
  };
  const schema = 'development_renewal_' + randomUUID().replaceAll('-', '');
  const priorSchema = process.env.PLATFOLIO_DB_SCHEMA;
  const priorMigrate = process.env.PLATFOLIO_DB_MIGRATE;
  if (database) {
    process.env.PLATFOLIO_DB_SCHEMA = schema;
    process.env.PLATFOLIO_DB_MIGRATE = 'true';
  }
  let instance: Awaited<ReturnType<typeof boot>> | undefined;
  t.after(async () => {
    await instance?.stop();
    if (database) {
      if (priorSchema === undefined) delete process.env.PLATFOLIO_DB_SCHEMA;
      else process.env.PLATFOLIO_DB_SCHEMA = priorSchema;
      if (priorMigrate === undefined) delete process.env.PLATFOLIO_DB_MIGRATE;
      else process.env.PLATFOLIO_DB_MIGRATE = priorMigrate;
      await dropSchema(database, schema);
    }
  });
  const app = instance = await boot(config, provider, [productGateway(config, env, provider)]);
  const store = app.ctx.store;
  const person = await store.resolvePerson({ issuer: issuer.issuer, subject: 'renewal-owner' });
  assert.ok(person.ok);
  assert.ok((await store.seedInstallationTeam({ id: teamId, personId: person.value.person.id, name: 'renewal-fixture' })).ok);
  const paid = developmentUnitPrice(base, quantity);
  await store.recordDevelopmentSubscription({
    id: subscriptionId, teamId, projectId, scope, createdAt: cycleStart, startsAt: cycleStart,
    next: paid, renews: true, status: 'active', subscriptionRef: 'sub_Fixture', quantityTerms: [{ startsAt: cycleStart, quantity }],
  });
  await store.recordDevelopmentPeriod({ subscriptionId, scope, invoiceRef: 'in_Fixture',
    cycleStart, cycleEnd, payment: 'paid', netPaidCredits: 50, price: paid });

  const api = createProductClient({ baseUrl: 'http://127.0.0.1:' + app.address.port + '/api/v2' });
  const auth = (subject: string, azp = 'platfolio-web') =>
    ({ Authorization: 'Bearer ' + signToken(issuer, { subject, scope: 'platfolio.user', extra: { azp } }) });
  const owner = auth('renewal-owner');
  const status = () => api.GET('/teams/{teamId}/subscriptions', { headers: owner, params: { path: { teamId } } });
  const preview = (action: 'change_next_quantity' | 'stop_renewal' | 'resume_renewal', revision: number, units: number,
    headers = owner, key = randomUUID()) => api.POST('/teams/{teamId}/subscriptions/{subscriptionId}/plans', {
    headers, params: { path: { teamId, subscriptionId }, header: { 'Idempotency-Key': key } },
    body: {
      action, effectiveAt: cycleEnd, expectedRevision: revision,
      ...(action === 'stop_renewal' ? {} : { offerId: 'development-' + projectId, offerRevision: 1, paidCreditQuantity: units,
        expectedPrice: { currency: 'usd', amountMinor: units * 50 } }),
    },
  });
  const prepare = async (action: 'change_next_quantity' | 'stop_renewal' | 'resume_renewal', revision: number, units: number) => {
    const reviewed = await preview(action, revision, units);
    assert.equal(reviewed.response.status, 201, JSON.stringify(reviewed.error));
    const { id, digest } = reviewed.data!;
    const params = { path: { planId: id }, header: { 'Idempotency-Key': randomUUID() } };
    const approved = await api.POST('/plans/{planId}/approvals', { headers: owner, params, body: { digest } });
    assert.equal(approved.response.status, 200, JSON.stringify(approved.error));
    return () => api.POST('/plans/{planId}/applications', { headers: owner, params, body: { digest, approvalId: approved.data!.id } });
  };

  const simulatedStatus = (await status()).data?.items[0];
  assert.equal(simulatedStatus?.capacity, 50);
  assert.equal(simulatedStatus?.cycleId, cycleStart.slice(0, 7));
  assert.equal((await preview('change_next_quantity', 0, 80, auth('another-person'))).response.status, 404);
  const revise = await prepare('change_next_quantity', 0, 75);
  assert.equal(writes, 0);
  assert.equal((await revise()).response.status, 503);
  assert.equal((await revise()).response.status, 202);
  assert.equal((await revise()).response.status, 202);
  assert.equal(writes, 1);
  assert.equal((await status()).data?.items[0]?.capacity, 50);
  assert.equal((await status()).data?.items[0]?.nextCapacity, 75);
  assert.equal((await preview('change_next_quantity', 0, 80)).response.status, 409);
  const stop = await prepare('stop_renewal', 1, 0);
  assert.equal((await stop()).response.status, 202);
  assert.equal((await status()).data?.items[0]?.status, 'ending');
  assert.equal((await status()).data?.items[0]?.capacity, 50);
  const resume = await prepare('resume_renewal', 2, 60);
  assert.equal((await resume()).response.status, 202);
  assert.equal((await status()).data?.items[0]?.nextCapacity, 60);
  assert.equal((await status()).data?.items[0]?.capacity, 50);
  assert.equal(writes, 3);
});
