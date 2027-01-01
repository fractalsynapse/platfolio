import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { MarketplaceOrder } from '@platfolio/contracts';
import { stripeCheckout, stripeCheckoutConfig } from '../src/stripe-checkout.ts';

const mode = 'sandbox' as const;
const config = { mode, account: 'acct_fixture', apiKey: 'rk_test_fixture', webhookSecret: 'whsec_fixture', siteOrigin: 'http://localhost:5173' };
const scope = 'stripe:sandbox:acct_fixture';
const order: MarketplaceOrder = {
  id: randomUUID(), buyerTeamId: 'team-buyer', purpose: 'purchase', createdAt: '2026-11-30T00:00:00.000Z',
  payment: 'awaiting-payment', fulfillment: { state: 'pending' },
  quote: { id: randomUUID(), sellerTeamId: 'team-seller', revision: 1, offer: {
    kind: 'release', title: 'Maintenance', available: true, price: { amountMinor: 1000, currency: 'USD' },
    release: { platformId: 'fixture.portal', descriptorDigest: 'a'.repeat(64), version: '1.0.0' }, maintenanceDays: 30,
  } },
};
const timestamp = 1796083200;
const checkout = {
  object: 'checkout.session', id: 'cs_test_fixture', client_reference_id: order.id, status: 'complete', mode: 'payment',
  livemode: false, payment_status: 'paid', currency: 'usd', amount_subtotal: 1000, amount_total: 1000,
  total_details: { amount_discount: 0, amount_shipping: 0, amount_tax: 0 },
  metadata: { platfolio_scope: scope, platfolio_order: order.id, platfolio_buyer: order.buyerTeamId,
    platfolio_offer: order.quote.id, platfolio_revision: '1' },
  line_items: { has_more: false, data: [
    { quantity: 1, amount_total: 1000, currency: 'usd', price: { currency: 'usd', unit_amount: 1000, type: 'one_time' } },
  ] },
  payment_intent: { id: 'pi_fixture', livemode: false, status: 'succeeded', currency: 'usd', amount_received: 1000,
    capture_method: 'automatic', latest_charge: { id: 'ch_fixture', livemode: false, currency: 'usd', paid: true,
      captured: true, amount_captured: 1000, status: 'succeeded', created: timestamp, payment_intent: 'pi_fixture' } },
};

function sign(body: Uint8Array, time = timestamp) {
  return 't=' + time + ',v1=' + createHmac('sha256', config.webhookSecret).update(time + '.').update(body).digest('hex');
}

test('the Stripe adapter verifies original bytes, timestamp, account and mode before queueing a reference', async () => {
  const provider = stripeCheckout(config, fetch, () => timestamp * 1000);
  const event = { id: 'evt_fixture', object: 'event', account: config.account, livemode: false, type: 'checkout.session.completed',
    data: { object: { id: checkout.id } } };
  const original = Buffer.from(JSON.stringify(event, null, 2));
  assert.deepEqual(await provider.verifyEvent(original, sign(original)),
    { scope, eventId: 'evt_fixture', resource: 'session', reference: checkout.id });
  assert.equal(await provider.verifyEvent(Buffer.from(JSON.stringify(event)), sign(original)), undefined);
  assert.equal(await provider.verifyEvent(original, sign(original, timestamp - 301)), undefined);
  for (const changed of [{ ...event, account: 'acct_other' }, { ...event, livemode: true }]) {
    const body = Buffer.from(JSON.stringify(changed));
    assert.equal(await provider.verifyEvent(body, sign(body)), undefined);
  }
  const irrelevant = Buffer.from(JSON.stringify({ ...event, type: 'customer.created' }));
  assert.equal(await provider.verifyEvent(irrelevant, sign(irrelevant)), null);
});

test('Stripe checkout rejects mismatched totals, separates delayed payment, and reads actual refund state', async () => {
  let observed: object = checkout;
  let refunds: object[] = [];
  const transport: typeof fetch = async (input) => {
    const { pathname } = new URL(String(input));
    if (pathname === '/v1/account') return Response.json({ id: config.account });
    if (pathname.startsWith('/v1/checkout/sessions/')) return Response.json(observed);
    assert.equal(pathname, '/v1/refunds');
    return Response.json({ has_more: false, data: refunds });
  };
  const provider = stripeCheckout(config, transport);
  observed = { ...checkout, amount_total: 999 };
  await assert.rejects(() => provider.read(checkout.id, order), /differs/);
  observed = { ...checkout, payment_status: 'unpaid', payment_intent: { ...checkout.payment_intent, status: 'processing' } };
  assert.equal((await provider.read(checkout.id, order)).status, 'awaiting-payment');
  observed = { ...checkout, payment_status: 'unpaid', payment_intent: { ...checkout.payment_intent, status: 'requires_payment_method' } };
  assert.equal((await provider.read(checkout.id, order)).status, 'failed');
  observed = checkout;
  assert.equal((await provider.read(checkout.id, order)).status, 'paid');
  refunds = [{ status: 'succeeded', amount: 1000, charge: 'ch_fixture', currency: 'usd' }];
  const refunded = await provider.read(checkout.id, order);
  assert.equal(refunded.status, 'refunded');
  assert.ok('paidAt' in refunded);
  assert.equal(refunded.paidAt, new Date(timestamp * 1000).toISOString());
});

test('only monthly coverage for the approved sandbox buyer uses the verified test-clock customer', async () => {
  const approved = { ...config, development: {
    projectId: 'fixture', prices: [], testClockTeamId: 'other-buyer', testClockCustomerId: 'cus_development',
    coverageTestClock: { buyerTeamId: order.buyerTeamId, customerId: 'cus_coverage' },
  } };
  const release = order.quote.offer;
  assert.equal(release.kind, 'release');
  const monthly: MarketplaceOrder = { ...order, quote: { ...order.quote, offer: { ...release, coverageInterval: 'month' } } };
  const requests: string[] = [];
  const customerRefs: (string | null)[] = [];
  let verifiedClock = 'clock_coverage';
  const transport: typeof fetch = async (input, request) => {
    const path = new URL(String(input)).pathname;
    requests.push(path);
    if (path === '/v1/account') return Response.json({ id: config.account });
    if (path === '/v1/customers/cus_coverage') {
      return Response.json({ id: 'cus_coverage', livemode: false, test_clock: 'clock_coverage' });
    }
    if (path === '/v1/test_helpers/test_clocks/clock_coverage') {
      return Response.json({ id: verifiedClock, object: 'test_helpers.test_clock', livemode: false, status: 'ready', frozen_time: timestamp });
    }
    assert.equal(path, '/v1/checkout/sessions');
    assert.ok(request?.body instanceof URLSearchParams);
    const body = request.body;
    customerRefs.push(body.get('customer'));
    return Response.json({ ...checkout, mode: body.get('mode'), status: 'open', payment_status: 'unpaid', payment_intent: null,
      metadata: { ...checkout.metadata, platfolio_buyer: body.get('metadata[platfolio_buyer]') },
      url: 'https://checkout.stripe.com/pay/fixture' });
  };
  const provider = stripeCheckout(approved, transport, () => Date.parse(order.createdAt));
  await provider.start(monthly);
  await provider.start({ ...monthly, buyerTeamId: 'other-buyer' });
  await provider.start(order);
  assert.deepEqual(customerRefs, ['cus_coverage', null, null]);
  assert.deepEqual(requests, ['/v1/account', '/v1/customers/cus_coverage', '/v1/test_helpers/test_clocks/clock_coverage',
    '/v1/checkout/sessions', '/v1/checkout/sessions', '/v1/checkout/sessions']);
  verifiedClock = 'clock_unexpected';
  await assert.rejects(() => provider.start(monthly), /reviewed sandbox test clock changed/);
  assert.equal(customerRefs.length, 3);
});

test('an uncertain Stripe checkout past the idempotency window is never posted again', async () => {
  const calls: unknown[] = [];
  const transport: typeof fetch = async (input, request) => {
    calls.push(request?.method);
    return Response.json(String(input).endsWith('/account') ? { id: config.account } : { data: [], has_more: false });
  };
  const provider = stripeCheckout(config, transport, () => timestamp * 1000);
  await assert.rejects(() => provider.start(order), /outside its idempotency window/);
  assert.deepEqual(calls, ['GET', 'GET']);
  assert.throws(() => stripeCheckoutConfig({
    PLATFOLIO_STRIPE_MODE: 'live', PLATFOLIO_STRIPE_ACCOUNT: config.account,
    PLATFOLIO_STRIPE_KEY: config.apiKey, PLATFOLIO_STRIPE_WEBHOOK_SECRET: config.webhookSecret,
  }, 'https://example.test'), /mode-matched/);
});

test('the exact monthly sandbox order provisions and retries its own Stripe clock customer', async () => {
  const offer = order.quote.offer;
  assert.equal(offer.kind, 'release');
  const monthly: MarketplaceOrder = { ...order, quote: { ...order.quote, offer: {
    ...offer, coverageInterval: 'month', price: { currency: 'USD', amountMinor: 100 },
  } } };
  const stripeConfig = { ...config, checkout: { paused: false, coveragePilot: {
    kind: 'sandbox_coverage' as const, sellerTeamId: order.quote.sellerTeamId,
    oneTime: { offerId: randomUUID(), revision: 1, amountMinor: 100, buyerTeamId: 'one-time-buyer' },
    monthly: { offerId: order.quote.id, revision: 1, amountMinor: 100, buyerTeamId: order.buyerTeamId },
  } } };
  const writes: { key: string | null; body: string }[] = [];
  const frozenTime = Date.parse(order.createdAt) / 1000;
  const transport: typeof fetch = async (input, request) => {
    const path = new URL(String(input)).pathname;
    if (path === '/v1/account') return Response.json({ id: config.account });
    assert.ok(request?.body instanceof URLSearchParams);
    const body = request.body;
    writes.push({ key: new Headers(request.headers).get('idempotency-key'), body: body.toString() });
    if (path === '/v1/test_helpers/test_clocks') {
      assert.equal(body.get('frozen_time'), String(frozenTime));
      return Response.json({ id: 'clock_coverage', object: 'test_helpers.test_clock', livemode: false, status: 'ready', frozen_time: frozenTime });
    }
    if (path === '/v1/customers') {
      assert.equal(body.get('test_clock'), 'clock_coverage');
      assert.equal(body.get('metadata[platfolio_order]'), order.id);
      return Response.json({ id: 'cus_coverage', livemode: false, test_clock: 'clock_coverage' });
    }
    assert.equal(path, '/v1/checkout/sessions');
    const buyer = body.get('metadata[platfolio_buyer]');
    assert.equal(body.get('customer'), buyer === order.buyerTeamId ? 'cus_coverage' : null);
    return Response.json({ ...checkout, mode: 'subscription', amount_subtotal: 100, amount_total: 100, status: 'open',
      payment_status: 'unpaid', payment_intent: null, metadata: { ...checkout.metadata, platfolio_buyer: buyer },
      url: 'https://checkout.stripe.com/pay/fixture' });
  };
  const provider = stripeCheckout(stripeConfig, transport, () => frozenTime * 1000);
  await provider.start(monthly);
  await provider.start(monthly);
  assert.deepEqual(writes.slice(0, 3).map(write => write.key), [
    'platfolio-coverage-clock-' + order.id, 'platfolio-coverage-customer-' + order.id, 'platfolio-checkout-' + order.id,
  ]);
  assert.deepEqual(writes.slice(0, 3), writes.slice(3));
  await provider.start({ ...monthly, buyerTeamId: 'another-buyer' });
  assert.equal(writes.length, 7, 'unscoped orders do not provision a sandbox customer or clock');
});

test('live mode stays paused by default and only opens a restricted, bounded release pilot', () => {
  const site = 'https://example.test';
  const env = { PLATFOLIO_STRIPE_MODE: 'live', PLATFOLIO_STRIPE_ACCOUNT: config.account,
    PLATFOLIO_STRIPE_KEY: 'rk_live_fixture', PLATFOLIO_STRIPE_WEBHOOK_SECRET: config.webhookSecret };
  assert.deepEqual(stripeCheckoutConfig(env, site)?.checkout, { paused: true });
  assert.throws(() => stripeCheckoutConfig({ ...env, PLATFOLIO_STRIPE_KEY: 'sk_live_fixture' }, site), /restricted key/);
  const open = { ...env, PLATFOLIO_STRIPE_CHECKOUT: 'open' };
  assert.throws(() => stripeCheckoutConfig(open, site), /approved release pilot/);
  const approval = { buyerTeamId: 'buyer', sellerTeamId: 'seller', offerId: order.quote.id, revision: 1, amountMinor: 100 };
  assert.throws(() => stripeCheckoutConfig({ ...open,
    PLATFOLIO_STRIPE_RELEASE_PILOT: JSON.stringify({ ...approval, amountMinor: 101 }) }, site), /valid Stripe release pilot/);
  assert.deepEqual(stripeCheckoutConfig({ ...open, PLATFOLIO_STRIPE_RELEASE_PILOT: JSON.stringify(approval) }, site)?.checkout,
    { paused: false, pilot: approval });

  const firstPartyRelease = { kind: 'first_party_release', ...approval };
  const firstParty = { ...env, PLATFOLIO_MARKETPLACE_PUBLISHER_TEAM: approval.sellerTeamId,
    PLATFOLIO_STRIPE_RELEASE_PILOT: JSON.stringify(firstPartyRelease) };
  assert.deepEqual(stripeCheckoutConfig(firstParty, site)?.checkout, { paused: true, firstPartyRelease });
  assert.deepEqual(stripeCheckoutConfig({ ...firstParty, PLATFOLIO_STRIPE_MODE: 'sandbox',
    PLATFOLIO_STRIPE_KEY: config.apiKey }, site)?.checkout, { paused: true, firstPartyRelease });
  assert.deepEqual(stripeCheckoutConfig({ ...firstParty, PLATFOLIO_STRIPE_CHECKOUT: 'open' }, site)?.checkout,
    { paused: false, firstPartyRelease });
  assert.throws(() => stripeCheckoutConfig({ ...firstParty, PLATFOLIO_MARKETPLACE_PUBLISHER_TEAM: 'other-seller' }, site),
    /configured publisher/);

  const { offerId, revision, amountMinor } = approval;
  const coveragePilot = { kind: 'sandbox_coverage', sellerTeamId: 'seller',
    oneTime: { offerId, revision, amountMinor, buyerTeamId: 'one-time-buyer' },
    monthly: { offerId: '066b3f56-ff3a-4af2-ad79-fc404101d0d4', revision, amountMinor, buyerTeamId: 'monthly-buyer' } };
  const coverageEnvironment = { ...env, PLATFOLIO_STRIPE_MODE: 'sandbox',
    PLATFOLIO_STRIPE_KEY: config.apiKey, PLATFOLIO_STRIPE_RELEASE_PILOT: JSON.stringify(coveragePilot) };
  assert.deepEqual(stripeCheckoutConfig(coverageEnvironment, site)?.checkout, { paused: true, coveragePilot });
  assert.deepEqual(stripeCheckoutConfig({ ...coverageEnvironment, PLATFOLIO_STRIPE_CHECKOUT: 'open' }, site)?.checkout,
    { paused: false, coveragePilot });
  assert.throws(() => stripeCheckoutConfig({ ...open, PLATFOLIO_STRIPE_RELEASE_PILOT: JSON.stringify(coveragePilot) }, site), /valid Stripe release pilot/);
  assert.throws(() => stripeCheckoutConfig({ ...coverageEnvironment,
    PLATFOLIO_STRIPE_RELEASE_PILOT: JSON.stringify({ ...coveragePilot, monthly: coveragePilot.oneTime }) }, site), /valid Stripe release pilot/);
});

test('a subscription checkout pilot retains its team, credit quantity, window, and optional exact maintenance offer', () => {
  const checkoutPilot = {
    buyerTeamId: 'buyer', paidCreditQuantity: 2, startsAt: '2026-09-02T18:00:00Z', endsAt: '2026-09-02T18:30:00Z',
  };
  const catalog = { kind: 'marketplace', sellerTeamId: 'seller',
    priorityCredits: { projectId: 'platfolio', cutoverMonth: '2026-09', checkoutPilot } };
  const env = { PLATFOLIO_STRIPE_MODE: 'live', PLATFOLIO_STRIPE_ACCOUNT: config.account,
    PLATFOLIO_STRIPE_KEY: 'rk_live_fixture', PLATFOLIO_STRIPE_WEBHOOK_SECRET: config.webhookSecret,
    PLATFOLIO_MARKETPLACE_PUBLISHER_TEAM: 'seller' };
  const load = (value: object, checkout = 'paused') => stripeCheckoutConfig({
    ...env, PLATFOLIO_STRIPE_RELEASE_PILOT: JSON.stringify(value), PLATFOLIO_STRIPE_CHECKOUT: checkout,
  }, 'https://example.test')?.checkout;
  assert.deepEqual(load(catalog), { paused: true, catalog });
  assert.deepEqual(load(catalog, 'open'), { paused: false, catalog });
  const monthlyCoverageOffer = { offerId: '066b3f56-ff3a-4af2-ad79-fc404101d0d4', revision: 2, amountMinor: 100 };
  const combined = { ...catalog, priorityCredits: { ...catalog.priorityCredits,
    checkoutPilot: { ...checkoutPilot, monthlyCoverageOffer } } };
  assert.deepEqual(load(combined), { paused: true, catalog: combined });
  assert.deepEqual(load(combined, 'open'), { paused: false, catalog: combined });
  for (const rejected of [
    { buyerTeamId: 'seller' }, { paidCreditQuantity: 0 }, { endsAt: checkoutPilot.startsAt },
    { endsAt: '2026-10-01T18:30:00Z' }, { endsAt: '2026-09-02T18:30:00+02:00' },
    { monthlyCoverageOffer: { ...monthlyCoverageOffer, amountMinor: 101 } },
    { monthlyCoverageOffer: { ...monthlyCoverageOffer, buyerTeamId: 'other-team' } },
  ]) {
    assert.throws(() => load({ ...catalog, priorityCredits: { ...catalog.priorityCredits,
      checkoutPilot: { ...checkoutPilot, ...rejected } } }), /valid Stripe release pilot/);
  }
});
