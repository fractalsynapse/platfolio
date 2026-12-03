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
});
