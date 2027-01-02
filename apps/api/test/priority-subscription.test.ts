import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createIdentityFixture, developmentCycle, dropSchema, signToken } from '@platfolio/contracts';
import { createProductClient } from '@platfolio/ui/sdk';
import { productGateway } from '../src/product.ts';

const database = process.env.PLATFOLIO_DB_URL;

test('the live priority-credit pilot funds one reviewed team and quantity after a signed invoice', { skip: !database },
  t => checkFirstInvoice(t, 'live'));

test('the Hub reconciles a first payment observed at the UTC cutoff without granting credits', { skip: !database },
  t => checkFirstInvoice(t, 'sandbox'));

test('the second project funds only its own budget and uses its own catalog prices', { skip: !database },
  t => checkFirstInvoice(t, 'sandbox', true));

async function checkFirstInvoice(t: TestContext, mode: 'live' | 'sandbox', secondary = false) {
  const live = mode === 'live';
  const simulated = !live && !secondary;
  const identity = createIdentityFixture();
  const primary = 'platfolio';
  const other = 'shared-identity';
  const projectId = secondary ? other : primary;
  const productKey = projectId.replaceAll('-', '_h');
  const account = 'acct_Fixture';
  const teamId = 'team-buyer-fixture';
  const sellerTeamId = 'team-seller-fixture';
  const scope = `stripe:${mode}:${account}`;
  const { cycleStart, cycleEnd } = developmentCycle(new Date());
  const start = Date.parse(cycleStart) / 1000;
  const end = Date.parse(cycleEnd) / 1000;
  const checkoutPilot = {
    buyerTeamId: teamId, paidCreditQuantity: 50,
    startsAt: new Date(Math.max(start * 1000, Date.now() - 60_000)).toISOString(),
    endsAt: new Date(Math.min(end * 1000, Date.now() + 10 * 60_000)).toISOString(),
  };
  const origin = 'https://hub.example.test';
  const apiOrigin = 'https://api.hub.example.test';
  const env = {
    PLATFOLIO_DEPLOY_PROFILE: 'hub', PLATFOLIO_INSTALLATION_ID: 'hub-fixture',
    PLATFOLIO_ALLOWED_ORIGINS: origin, PLATFOLIO_SITE_ORIGIN: origin, PLATFOLIO_API_ORIGIN: apiOrigin,
    PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs',
    PLATFOLIO_STRIPE_MODE: mode, PLATFOLIO_STRIPE_ACCOUNT: account, PLATFOLIO_STRIPE_CHECKOUT: 'open',
    PLATFOLIO_STRIPE_KEY: live ? 'rk_live_Fixture' : 'rk_test_Fixture', PLATFOLIO_STRIPE_WEBHOOK_SECRET: 'whsec_Fixture',
    PLATFOLIO_MARKETPLACE_PUBLISHER_TEAM: sellerTeamId,
    PLATFOLIO_STRIPE_RELEASE_PILOT: JSON.stringify({ kind: 'marketplace', sellerTeamId,
      priorityCredits: { projectId: primary, cutoverMonth: cycleStart.slice(0, 7), ...(live && { checkoutPilot }),
        ...((secondary || live) && { additionalProjects: [{ projectId: other, cutoverMonth: cycleStart.slice(0, 7) }] }) } }),
    ...(simulated && { PLATFOLIO_DEVELOPMENT_SUBSCRIPTIONS: JSON.stringify({ projectId, prices: [{
      stripePriceId: 'price_Recurring', unitQuantity: 1,
      plan: { id: 'priority-credits-v1', title: 'Priority credits', amountMinor: 50, monthlyCredits: 1, currency: 'USD' },
    }], pilot: { teamId, cutoverMonth: cycleStart.slice(0, 7) }, testClockTeamId: teamId, testClockCustomerId: 'cus_Fixture' }) }),
    PLATFOLIO_SUPPORT_PROJECT: JSON.stringify({ id: primary, title: 'Platfolio', team: 'publisher',
      hubOrigin: origin, hubApiOrigin: apiOrigin, intakeOrigin: origin, allowedOrigins: [origin] }),
    PLATFOLIO_SUPPORT_PUBLISHER: 'a'.repeat(64),
    HOST: '127.0.0.1', PORT: '0',
  };
  const catalogProduct = { id: 'prod_platfolio_priority_credits_' + productKey, livemode: live, active: true,
    metadata: { platfolio_credit_project: projectId } };
  const price = {
    id: 'price_Recurring', livemode: live, currency: 'usd', unit_amount: 50, active: true,
    product: catalogProduct.id, lookup_key: 'platfolio_priority_credits_' + productKey + '_monthly_v1',
    billing_scheme: 'per_unit', type: 'recurring',
    recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' },
  };
  const first = { ...price, id: 'price_First', lookup_key: 'platfolio_priority_credits_' + productKey + '_first_invoice_v1',
    recurring: null, type: 'one_time' };
  let paid = false;
  let created = false;
  let writes = 0;
  let intentId: string | undefined;
  let frozenTime = Math.floor(Date.now() / 1000);
  const testClock = () => ({ id: 'clock_Fixture', object: 'test_helpers.test_clock', livemode: false,
    status: 'ready', frozen_time: frozenTime });
  const metadata = () => ({ platfolio_development: intentId, platfolio_scope: scope });
  const subscription = () => ({
    id: 'sub_Fixture', livemode: live, status: paid ? 'trialing' : 'incomplete',
    cancel_at_period_end: false, metadata: metadata(), billing_cycle_anchor: end, latest_invoice: 'in_Fixture',
    items: { has_more: false, data: [{ id: 'si_Fixture', quantity: 50, price, current_period_end: end }] },
    ...(simulated && { test_clock: testClock() }),
  });
  const invoice = () => ({
    id: 'in_Fixture', livemode: live, status: paid ? 'paid' : 'open', hosted_invoice_url: 'https://invoice.stripe.com/i/fixture',
    billing_reason: 'subscription_create', total: 2500, amount_paid: paid ? 2500 : 0, currency: 'usd',
    parent: { subscription_details: { subscription: 'sub_Fixture', metadata: metadata() } },
    lines: { has_more: false, data: [
      { quantity: 50, amount: 2500, period: { start, end }, metadata: { platfolio_initial_credit_month: cycleStart },
        pricing: { price_details: { price: first.id } }, parent: { type: 'invoice_item_details' } },
      { quantity: 50, amount: 0, period: { start, end }, pricing: { price_details: { price: price.id } },
        parent: { type: 'subscription_item_details', subscription_item_details: { proration: false } } },
    ] },
  });

  const provider: typeof fetch = async (input, options) => {
    const url = new URL(String(input));
    if (url.origin === identity.issuer || url.href === identity.issuer + '/certs') return Response.json({ keys: [identity.jwk] });
    assert.equal(url.origin, 'https://api.stripe.com');
    const form = options?.body instanceof URLSearchParams ? options.body : undefined;
    switch (url.pathname) {
      case '/v1/account': return Response.json({ id: account });
      case '/v1/prices': return Response.json({ has_more: false, data: [first, price].filter(row => row.lookup_key === url.searchParams.get('lookup_keys[]')) });
      case '/v1/products/' + catalogProduct.id: return Response.json(catalogProduct);
      case '/v1/prices/' + price.id: return Response.json(price);
      case '/v1/customers/search': return Response.json({ has_more: false, data: [] });
      case '/v1/customers':
        intentId = form?.get('metadata[platfolio_development]') ?? undefined;
        assert.ok(intentId);
        return Response.json({ id: 'cus_Fixture', livemode: live, metadata: metadata() });
      case '/v1/customers/cus_Fixture': return Response.json({ id: 'cus_Fixture', livemode: false, test_clock: 'clock_Fixture' });
      case '/v1/test_helpers/test_clocks/clock_Fixture': return Response.json(testClock());
      case '/v1/subscriptions':
        if (!form) return Response.json({ has_more: false, data: created ? [subscription()] : [] });
        if (!live) intentId = form.get('metadata[platfolio_development]') ?? undefined;
        assert.ok(intentId);
        assert.equal(form.get('trial_end'), String(end));
        assert.equal(form.get('add_invoice_items[0][price]'), first.id);
        assert.equal(form.get('add_invoice_items[0][quantity]'), '50');
        assert.equal(form.get('add_invoice_items[0][period][start][timestamp]'), String(start));
        assert.equal(form.get('add_invoice_items[0][period][end][timestamp]'), String(end));
        writes++;
        created = true;
        throw new Error('Stripe committed the subscription before the response was lost');
      case '/v1/subscriptions/sub_Fixture': return Response.json(subscription());
      case '/v1/invoices': return Response.json({ has_more: false, data: [invoice()] });
      case '/v1/invoices/in_Fixture': return Response.json(invoice());
      case '/v1/invoice_payments': return Response.json({ has_more: false, data: [{
        invoice: 'in_Fixture', livemode: live, status: 'paid', currency: 'usd', amount_paid: 2500,
        payment: { type: 'payment_intent', payment_intent: 'pi_Fixture' },
      }] });
      case '/v1/payment_intents/pi_Fixture': return Response.json({
        id: 'pi_Fixture', livemode: live, status: 'succeeded', currency: 'usd', amount_received: 2500,
        latest_charge: { id: 'ch_Fixture', livemode: live, paid: true, captured: true,
          status: 'succeeded', currency: 'usd', amount_captured: 2500, payment_intent: 'pi_Fixture' },
      });
      case '/v1/refunds': return Response.json({ has_more: false, data: [] });
      default: throw new Error('Unexpected fixture endpoint ' + url.pathname);
    }
  };

  const schema = 'priority_subscription_' + randomUUID().replaceAll('-', '');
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
  const app = instance = await boot(config, provider, [productGateway(config, env, provider)]);
  const person = await app.ctx.store.resolvePerson({ issuer: identity.issuer, subject: 'credit-owner' });
  assert.ok(person.ok);
  assert.ok((await app.ctx.store.seedInstallationTeam({ id: teamId, personId: person.value.person.id, name: 'credit-buyer' })).ok);

  const baseUrl = 'http://127.0.0.1:' + app.address.port + '/api/v2';
  const api = createProductClient({ baseUrl });
  const auth = (subject: string) => ({ Authorization: 'Bearer ' + signToken(identity,
    { subject, scope: 'platfolio.user', extra: { azp: 'platfolio-web' } }) });
  const headers = auth('credit-owner');
  const teamPath = { teamId, projectId };
  const budget = () => api.GET('/teams/{teamId}/projects/{projectId}/credits', { headers, params: { path: teamPath } });
  assert.equal((await budget()).data?.usable, 100);
  const offerId = 'development-' + projectId;
  const quoteParams = { path: { teamId, offerId }, query: { paidCreditQuantity: 50 } };
  assert.equal((await api.GET('/teams/{teamId}/offers/{offerId}/quote', { headers: auth('outsider'), params: quoteParams })).response.status, 404);
  const quote = (await api.GET('/teams/{teamId}/offers/{offerId}/quote', { headers, params: quoteParams })).data;
  assert.ok(quote?.developmentCredits?.initialPayment);
  assert.equal(quote.developmentCredits.effectiveAt, cycleStart);
  assert.deepEqual(quote.developmentCredits.initialPayment, { amount: { amountMinor: 2500, currency: 'usd' },
    periodEndsAt: cycleEnd, nextRenewalAt: cycleEnd });

  assert.equal(quote.eligibility, 'eligible');
  if (live) {
    const otherTeamId = 'another-credit-buyer';
    assert.ok((await app.ctx.store.seedInstallationTeam({ id: otherTeamId, personId: person.value.person.id, name: otherTeamId })).ok);
    const tryBuyer = async (id: string, quantity: number, authorization = headers) => {
      const params = { path: { teamId: id, offerId }, query: { paidCreditQuantity: quantity } };
      const blocked = (await api.GET('/teams/{teamId}/offers/{offerId}/quote', { headers: authorization, params })).data;
      assert.equal(blocked?.eligibility, 'blocked');
      assert.ok(blocked?.developmentCredits);
      const forbidden = await api.POST('/teams/{teamId}/orders', {
        headers: authorization, params: { path: { teamId: id }, header: { 'Idempotency-Key': randomUUID() } },
        body: { offerId, paidCreditQuantity: quantity, offerRevision: blocked.offerRevision, expectedPrice: blocked.price,
          expectedCreditPeriodStart: blocked.developmentCredits.effectiveAt },
      });
      assert.equal(forbidden.response.status, 503);
    };
    await tryBuyer(otherTeamId, 50);
    await tryBuyer(teamId, 51);
    const blockedOther = await api.GET('/teams/{teamId}/offers/{offerId}/quote', {
      headers, params: { path: { teamId, offerId: 'development-' + other }, query: { paidCreditQuantity: 50 } },
    });
    assert.equal(blockedOther.data?.eligibility, 'blocked', 'a pilot cannot fund a different project');
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse(checkoutPilot.endsAt) });
    try {
      await tryBuyer(teamId, 50, auth('credit-owner'));
    } finally {
      t.mock.timers.reset();
    }
    const plan = { id: 'priority-credits-v1', title: 'Priority credits', monthlyCredits: 51, amountMinor: 2550, currency: 'USD' } as const;
    const older = {
      id: randomUUID(), teamId, projectId, scope, status: 'scheduled' as const, startsAt: cycleStart, renews: true,
      createdAt: new Date(Date.parse(checkoutPilot.startsAt) - 1).toISOString(),
      next: { stripePriceId: price.id, plan, unitQuantity: 51 },
      initialInvoice: { price: { stripePriceId: first.id, plan, unitQuantity: 51 } },
    };
    await app.ctx.store.recordDevelopmentSubscription(older);
    const differentInvoice = await api.POST('/teams/{teamId}/orders', {
      headers, params: { path: { teamId }, header: { 'Idempotency-Key': randomUUID() } },
      body: { offerId, paidCreditQuantity: 50, offerRevision: quote.offerRevision, expectedPrice: quote.price,
        expectedCreditPeriodStart: cycleStart },
    });
    assert.equal(differentInvoice.response.status, 409, 'an older invoice cannot inherit the pilot approval');
    assert.equal(writes, 0, 'out-of-scope requests never create a Stripe subscription');
    await app.ctx.store.recordDevelopmentSubscription({ ...older, status: 'canceled', renews: false });
  }

  const key = randomUUID();
  const purchase = (expectedCreditPeriodStart = cycleStart, authorization = headers) => api.POST('/teams/{teamId}/orders', {
    headers: authorization, params: { path: { teamId }, header: { 'Idempotency-Key': key } },
    body: { offerId, paidCreditQuantity: 50, offerRevision: quote.offerRevision, expectedPrice: quote.price, expectedCreditPeriodStart },
  });
  assert.equal((await purchase(cycleEnd)).response.status, 409);
  assert.equal((await purchase()).response.status, 503);
  const order = await purchase();
  assert.equal(order.response.status, 200, JSON.stringify(order.error));
  assert.equal(order.data?.checkout?.href, 'https://invoice.stripe.com/i/fixture');
  assert.equal((await purchase()).data?.id, order.data?.id);
  assert.equal(writes, 1);
  assert.equal((await budget()).data?.usable, 100);

  const proposalId = randomUUID();
  if (!simulated) assert.ok(await app.ctx.store.saveSupportProposal(projectId, {
    id: proposalId, title: 'Preserve the team balance', summary: 'Reviewed proposal', status: 'proposed', publishedAt: new Date().toISOString(),
  }));
  const ballot = () => api.GET('/teams/{teamId}/projects/{projectId}/ballot', { headers, params: { path: teamPath } });
  const beforePayment = await ballot();
  const beforeRevision = beforePayment.response.headers.get('ETag');
  assert.ok(beforeRevision);

  paid = true;
  if (simulated) frozenTime = end;
  const eventId = 'evt_FirstInvoice';
  const payload = JSON.stringify({ id: eventId, object: 'event', livemode: live, account, type: 'invoice.paid',
    data: { object: { id: 'in_Fixture' } } });
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = 't=' + timestamp + ',v1=' + createHmac('sha256', env.PLATFOLIO_STRIPE_WEBHOOK_SECRET)
    .update(timestamp + '.' + payload).digest('hex');
  const sendEvent = () => fetch(baseUrl + '/webhooks/stripe', {
    method: 'POST', body: payload, headers: { 'stripe-signature': signature, 'content-type': 'application/json' },
  });
  assert.equal((await sendEvent()).status, 200);
  if (simulated) {
    const invoices = () => api.GET('/teams/{teamId}/orders/{orderId}/invoices', {
      headers, params: { path: { teamId, orderId: order.data!.id } },
    });
    const readInvoice = async () => (await invoices()).data?.items.find(item => item.id === 'in_Fixture');
    for (let attempt = 0; attempt < 30 && (await readInvoice())?.state !== 'paid'; attempt++) await wait(100);
    const reconciled = await readInvoice();
    assert.equal(reconciled?.state, 'paid');
    assert.equal(reconciled?.creditFunding, 'reconciliation_required');
    assert.equal(reconciled?.periodStartsAt, cycleStart);
    assert.equal(reconciled?.periodEndsAt, cycleEnd);
    assert.equal(reconciled?.paymentRecovery, undefined);
    const originalBudget = await app.ctx.store.readTeamPriority({ ...teamPath, personId: person.value.person.id,
      now: new Date(end * 1000 - 1).toISOString() });
    assert.equal(originalBudget?.ballot.budget.paidCredits, 0);
    assert.equal(await app.ctx.store.getDevelopmentPeriod(teamId, projectId, cycleEnd), undefined);
    const nextBudget = (await budget()).data;
    assert.equal(nextBudget?.periodId, cycleEnd.slice(0, 7));
    assert.equal(nextBudget?.paidCredits, 0);
    assert.equal(nextBudget?.usable, 100);
    assert.equal((await sendEvent()).status, 200);
    assert.deepEqual(await readInvoice(), reconciled);

    t.mock.timers.enable({ apis: ['Date'], now: end * 1000 });
    try {
      const renewalHeaders = auth('credit-owner');
      const nextQuote = await api.GET('/teams/{teamId}/offers/{offerId}/quote', { headers: renewalHeaders, params: quoteParams });
      assert.equal(nextQuote.data?.developmentCredits?.effectiveAt, cycleEnd);
      assert.equal((await purchase(cycleStart, renewalHeaders)).response.status, 409);
      assert.equal(writes, 1);
    } finally {
      t.mock.timers.reset();
    }
    return;
  }
  for (let attempt = 0; attempt < 30 && (await budget()).data?.paidCredits !== 50; attempt++) await wait(100);
  assert.equal((await budget()).data?.usable, 150);
  assert.equal((await sendEvent()).status, 200);
  assert.equal((await budget()).data?.usable, 150);
  const paidInvoice = await app.ctx.store.getDevelopmentPeriod(teamId, projectId, cycleStart);
  assert.equal(paidInvoice?.invoiceRef, 'in_Fixture');
  assert.equal(paidInvoice?.netPaidCredits, 50);
  if (secondary) {
    assert.equal((await api.GET('/teams/{teamId}/projects/{projectId}/credits', {
      headers, params: { path: { teamId, projectId: primary } },
    })).data?.paidCredits, 0);
    const subscriptions = (projectId: string) => api.GET('/teams/{teamId}/subscriptions', {
      headers, params: { path: { teamId }, query: { projectId } },
    });
    assert.deepEqual((await subscriptions(primary)).data?.items, []);
    assert.equal((await subscriptions(other)).data?.items[0]?.capacity, 50);
    assert.equal((await subscriptions('unknown')).response.status, 404);
  }

  const afterPayment = await ballot();
  const afterRevision = afterPayment.response.headers.get('ETag');
  assert.ok(afterRevision);
  assert.notEqual(afterRevision, beforeRevision);
  const spend = (revision: string) => api.PUT('/teams/{teamId}/projects/{projectId}/ballot', {
    headers, params: { path: teamPath, header: { 'If-Match': revision, 'Idempotency-Key': randomUUID() } },
    body: { periodId: afterPayment.data!.budget.periodId, allocations: [{ proposalId, credits: 125 }],
      shortlistChanges: [{ proposalId, shortlisted: true }] },
  });
  assert.equal((await spend(beforeRevision)).response.status, 412);
  const spent = await spend(afterRevision);
  assert.equal(spent.response.status, 200, JSON.stringify(spent.error));
  assert.equal(spent.data?.budget.usable, 25);
}
