import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { createIdentityFixture, defaultIdentityConfig, MarketplaceCheckoutSchema, MarketplaceOrderSchema,
  MarketplaceOfferRevisionSchema, MarketplaceSellerSaleSchema, MarketplaceSellerSchema, marketplacePlatformDescriptorDigest,
  signToken } from '@platfolio/contracts';
import { createKernel, disposeKernel } from '@platfolio/kernel';
import { capabilitiesForRole } from '../src/routes.ts';
import { stripeCheckout, stripeCheckoutConfig } from '../src/stripe-checkout.ts';
import { stripeConnect } from '../src/stripe-connect.ts';
import { marketplaceCheckout } from '../src/marketplace-checkout.ts';
import { scoped } from '../src/capabilities.ts';

test('sandbox Connect scopes checkout and webhooks to the seller, then reconciles payout and partial and full refunds', async t => {
  const identity = createIdentityFixture();
  const sellerTeam = randomUUID();
  const buyerTeam = randomUUID();
  const otherTeam = randomUUID();
  const merchant = { name: 'Fixture publisher', supportUrl: 'https://seller.example.test/support' };
  const platformAccount = 'acct_platform';
  const connectedAccount = 'acct_seller';
  const signingSecret = 'whsec_connected';
  const config = stripeCheckoutConfig({ PLATFOLIO_STRIPE_MODE: 'sandbox', PLATFOLIO_STRIPE_ACCOUNT: platformAccount,
    PLATFOLIO_STRIPE_KEY: 'rk_test_fixture', PLATFOLIO_STRIPE_WEBHOOK_SECRET: 'whsec_platform',
    PLATFOLIO_STRIPE_CONNECT_PILOT: JSON.stringify({ teamId: sellerTeam, account: connectedAccount, supportUrl: merchant.supportUrl }),
    PLATFOLIO_STRIPE_CONNECT_WEBHOOK_SECRET: signingSecret }, 'http://localhost:5173');
  assert.ok(config);
  let cards = 'pending';
  let payment = false;
  let refunded = 0;
  let disputed = false;
  let returnedFee = 0;
  let feeRefunds = 0;
  let sessionRequests = 0;
  let metadata: Record<string, string>;
  const paidAt = Math.floor(Date.now() / 1000);
  const session = () => ({ object: 'checkout.session', id: 'cs_test_connect', livemode: false, mode: 'payment',
    status: payment ? 'complete' : 'open', payment_status: payment ? 'paid' : 'unpaid', currency: 'usd',
    amount_subtotal: 2000, amount_total: 2000, total_details: { amount_discount: 0, amount_shipping: 0, amount_tax: 0 },
    client_reference_id: metadata.platfolio_order, url: 'https://checkout.stripe.com/c/pay/sandbox-test', metadata,
    line_items: { has_more: false, data: [{ quantity: 1, amount_total: 2000, currency: 'usd',
      price: { unit_amount: 2000, currency: 'usd', type: 'one_time' } }] },
    payment_intent: { id: 'pi_connect', livemode: false, status: 'succeeded', currency: 'usd', amount_received: 2000,
      capture_method: 'automatic', application_fee_amount: 200, latest_charge: { id: 'ch_connect', livemode: false,
        currency: 'usd', paid: true, captured: true, amount_captured: 2000, status: 'succeeded', created: paidAt, payment_intent: 'pi_connect' } },
  });
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    const path = url.pathname;
    const onPlatform = path === '/v1/account' || path.startsWith('/v2/') || path.startsWith('/v1/application_fees');
    assert.equal(headers.get('stripe-account'), onPlatform ? null : connectedAccount, path);
    if (path === '/v1/account') return Response.json({ id: platformAccount });
    if (path === '/v2/core/accounts/' + connectedAccount) {
      assert.deepEqual([...url.searchParams], [
        ['include[0]', 'defaults'], ['include[1]', 'identity'], ['include[2]', 'configuration.merchant'],
      ]);
      return Response.json({ id: connectedAccount, livemode: false,
        dashboard: 'full', identity: { country: 'US' }, display_name: merchant.name, defaults: { currency: 'usd',
          responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe', requirements_collector: 'stripe' } },
        configuration: { merchant: { capabilities: { card_payments: { status: cards }, stripe_balance: { payouts: { status: 'active' } } } } },
      });
    }
    if (path === '/v2/core/account_links') {
      const request = JSON.parse(String(init?.body));
      const returnUrl = 'http://localhost:5173/dashboard/teams/seller/connections';
      assert.deepEqual(request, { account: connectedAccount, use_case: { type: 'account_onboarding',
        account_onboarding: { return_url: returnUrl, refresh_url: returnUrl } } });
      return Response.json({ account: connectedAccount, livemode: false, url: 'https://connect.stripe.com/setup/s/fixture' });
    }
    if (path === '/v1/checkout/sessions' && init?.method === 'POST') {
      sessionRequests++;
      const body = new URLSearchParams(String(init.body));
      assert.equal(body.get('payment_intent_data[application_fee_amount]'), '200');
      metadata = Object.fromEntries([...body].filter(([key]) => key.startsWith('metadata[')).map(([key, value]) => [key.slice(9, -1), value]));
      assert.equal(headers.get('idempotency-key'), 'platfolio-checkout-' + metadata.platfolio_order);
      return Response.json(session());
    }
    if (path === '/v1/checkout/sessions') return Response.json({ has_more: false, data: [{ ...session(), payment_intent: 'pi_connect' }] });
    if (path === '/v1/checkout/sessions/cs_test_connect') return Response.json(session());
    if (path === '/v1/refunds') return Response.json({ has_more: false, data: refunded ? [{ amount: refunded,
      status: 'succeeded', charge: 'ch_connect', currency: 'usd' }] : [] });
    if (path === '/v1/payment_intents/pi_connect') return Response.json({ id: 'pi_connect', latest_charge: {
      id: 'ch_connect', livemode: false, disputed, amount_refunded: refunded, currency: 'usd', balance_transaction: 'txn_connect' } });
    if (path === '/v1/application_fees') return Response.json({ has_more: false, data: [{ id: 'fee_connect',
      account: connectedAccount, charge: 'ch_connect', currency: 'usd', livemode: false, amount: 200, amount_refunded: returnedFee }] });
    if (path === '/v1/application_fees/fee_connect/refunds') {
      const amount = Number(new URLSearchParams(String(init?.body)).get('amount'));
      assert.equal(headers.get('idempotency-key'), `platfolio-connect-refund-fee_connect-${returnedFee}-${returnedFee + amount}`);
      feeRefunds++;
      returnedFee += amount;
      return Response.json({ id: 'fr_connect', fee: 'fee_connect', amount });
    }
    if (path === '/v1/balance_transactions/txn_connect') return Response.json({ id: 'txn_connect', source: 'ch_connect',
      created: 1_790_000_000, currency: 'usd', status: 'available', amount: 2000, net: 1712, fee_details: [{ type: 'stripe_fee', amount: 88 }] });
    if (path === '/v1/payouts') return Response.json({ data: [{ id: 'po_connect', status: 'paid', automatic: true, currency: 'usd' }] });
    if (path === '/v1/balance_transactions') {
      assert.equal(url.searchParams.get('payout'), 'po_connect');
      assert.equal(url.searchParams.get('created'), '1790000000');
      assert.equal(url.searchParams.has('source'), false);
      if (!url.searchParams.has('starting_after')) {
        return Response.json({ has_more: true, data: [{ id: 'txn_previous', source: 'ch_other' }] });
      }
      assert.equal(url.searchParams.get('starting_after'), 'txn_previous');
      return Response.json({ has_more: false, data: [{ id: 'txn_connect', source: 'ch_connect' }] });
    }
    assert.fail('Unexpected Stripe test request ' + path);
  };
  const connect = stripeConnect(config, transport);
  assert.ok(connect);
  const build = { version: null, commit: '0'.repeat(40), buildTime: new Date(0).toISOString() };
  const hub = await createKernel({ provider: 'fake', identity: defaultIdentityConfig(identity), identityKeys: [identity.jwk],
    store: { driver: 'memory' }, server: { port: 0 }, extensions: capabilitiesForRole({ build, marketplaceEnabled: true, invitationOrigin: config.siteOrigin,
      marketplaceCheckout: stripeCheckout(config, transport), marketplaceConnect: connect }, 'hub') });
  t.after(() => disposeKernel(hub));
  async function owner(teamId: string, subject: string) {
    const person = await hub.store.resolvePerson({ issuer: identity.issuer, subject });
    assert.ok(person.ok);
    assert.ok((await hub.store.seedInstallationTeam({ id: teamId, name: subject, personId: person.value.person.id })).ok);
    return signToken(identity, { scope: 'platfolio.user', subject });
  }
  const seller = await owner(sellerTeam, 'seller');
  const buyer = await owner(buyerTeam, 'buyer');
  const other = await owner(otherTeam, 'other');
  const api = `http://127.0.0.1:${hub.server.address.port}/api/v1`;
  const sellerPath = `/teams/${sellerTeam}/marketplace/seller`;
  const request = (token: string, path: string, method = 'GET', payload?: object) => fetch(api + path, {
    method, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  assert.equal((await request(other, sellerPath + '/onboard', 'POST')).status, 404);
  assert.equal(MarketplaceSellerSchema.parse(await (await request(seller, sellerPath)).json()).state, 'not-connected');
  assert.equal((await request(seller, sellerPath + '/onboard', 'POST')).status, 200);
  assert.equal(MarketplaceSellerSchema.parse(await (await request(seller, sellerPath)).json()).state, 'onboarding');
  const platform = await hub.store.createMarketplacePlatform(sellerTeam, { slug: 'connect-pilot', title: 'Pilot', variant: 'hosted-application' });
  assert.ok(platform.ok);
  const descriptor = { platformId: platform.value.id, version: '0.2.0', installer: 'compose-bundle@1',
    images: [`ghcr.io/platfolio-fixtures/demo@sha256:${'a'.repeat(64)}`],
    bundle: { compose: 'services: {}', inventory: 'variables: []', offer: 'maintenance' as const } };
  assert.equal(await hub.store.publishMarketplacePlatformRelease(sellerTeam, descriptor), 'created');
  const offerId = randomUUID();
  const offerPath = `/teams/${sellerTeam}/marketplace/offers/${offerId}/revisions/1`;
  const offer = { kind: 'release', title: 'Hosted pilot', available: true, price: { amountMinor: 2000, currency: 'USD' },
    maintenanceDays: 30, connectedSeller: merchant, release: { platformId: platform.value.id, version: descriptor.version,
      descriptorDigest: marketplacePlatformDescriptorDigest(descriptor) } };
  assert.equal((await request(seller, offerPath, 'PUT', offer)).status, 409);
  cards = 'active';
  assert.equal((await request(seller, offerPath, 'PUT', { ...offer, connectedSeller: { ...merchant, name: 'Other Merchant' } })).status, 409);
  assert.equal((await request(seller, offerPath, 'PUT', offer)).status, 200);
  const publicOffers = MarketplaceOfferRevisionSchema.array().parse(await (await fetch(api + `/marketplace/projects/${platform.value.id}/offers`)).json());
  const publicOffer = publicOffers[0]?.offer;
  assert.ok(publicOffer?.kind === 'release');
  assert.deepEqual(publicOffer.connectedSeller, merchant);
  const spokeOffers = z.object({ offers: MarketplaceOfferRevisionSchema.array() }).parse(
    await (await fetch(api + `/marketplace/platforms/${platform.value.id}/purchase`)).json());
  assert.equal(spokeOffers.offers[0]?.id, offerId);
  const spokeOffer = spokeOffers.offers[0]?.offer;
  assert.ok(spokeOffer?.kind === 'release');
  assert.equal(spokeOffer.connectedSeller, undefined, 'older spokes follow the same offer to the hub');
  const begin = (token: string, team: string, requestId = randomUUID()) => request(token, `/teams/${team}/marketplace/checkout`, 'POST',
    { requestId, offerId, revision: 1, purpose: 'purchase' });
  await t.test('the scoped service pilot only starts the reviewed sandbox buyer and connected offer', async () => {
    const serviceId = randomUUID();
    const service = MarketplaceOfferRevisionSchema.parse({ id: serviceId, sellerTeamId: sellerTeam, revision: 1,
      offer: { kind: 'service-delivery', title: 'Staging service', available: true, connectedSeller: merchant,
        price: { currency: 'USD', amountMinor: 500 }, projectId: platform.value.id, deliveryUrl: 'https://seller.example.test/receipt' } });
    assert.ok((await hub.store.saveMarketplaceOfferRevision(service, 'seller')).ok);
    const connectPilot = { kind: 'sandbox_connect' as const, buyerTeamId: buyerTeam, sellerTeamId: sellerTeam, offerId: serviceId,
      revision: 1, amountMinor: 500 };
    const env = { PLATFOLIO_STRIPE_MODE: 'sandbox', PLATFOLIO_STRIPE_ACCOUNT: platformAccount,
      PLATFOLIO_STRIPE_KEY: 'rk_test_fixture', PLATFOLIO_STRIPE_WEBHOOK_SECRET: 'whsec_platform',
      PLATFOLIO_STRIPE_CONNECT_PILOT: JSON.stringify({ teamId: sellerTeam, account: connectedAccount, supportUrl: merchant.supportUrl }),
      PLATFOLIO_STRIPE_CONNECT_WEBHOOK_SECRET: signingSecret, PLATFOLIO_STRIPE_RELEASE_PILOT: JSON.stringify(connectPilot) };
    assert.deepEqual(stripeCheckoutConfig(env, config.siteOrigin)?.checkout, { paused: true, connectPilot });
    assert.throws(() => stripeCheckoutConfig({ ...env, PLATFOLIO_STRIPE_CONNECT_PILOT: '' }, config.siteOrigin), /configured Connect seller/);
    assert.throws(() => stripeCheckoutConfig({ ...env, PLATFOLIO_STRIPE_MODE: 'live', PLATFOLIO_STRIPE_KEY: 'rk_live_fixture',
      PLATFOLIO_STRIPE_CONNECT_PILOT: '' }, 'https://example.test'), /valid Stripe release pilot/);
    const checkoutConfig = stripeCheckoutConfig({ ...env, PLATFOLIO_STRIPE_CHECKOUT: 'open' }, config.siteOrigin);
    assert.ok(checkoutConfig?.checkout);
    let starts = 0;
    const processor = { ...connect, provider: { ...connect.provider, async start(order: Parameters<typeof connect.provider.start>[0]) {
      assert.equal(order.quote.offer.kind, 'service-delivery');
      assert.equal(order.connectFeeMinor, 50);
      starts++;
      return { sessionRef: 'cs_test_service', url: 'https://checkout.stripe.com/c/pay/sandbox-service' };
    } } };
    const checkout = marketplaceCheckout(scoped, true, stripeCheckout(config, transport), undefined, undefined, processor, checkoutConfig.checkout);
    const makeRequest = (buyerId: string, quoteId = serviceId, revision = 1) => checkout.begin(hub.store, buyerId, 'buyer',
      { requestId: randomUUID(), offerId: quoteId, revision, purpose: 'purchase' });
    assert.equal(checkout.canStartQuote(buyerTeam, service), true);
    assert.equal(checkout.canStartQuote(otherTeam, service), false);
    assert.equal(checkout.canStartQuote(buyerTeam, { ...service, offer: { ...service.offer, price: { currency: 'USD', amountMinor: 499 } } }), false);
    assert.equal((await makeRequest(otherTeam)).status, 503);
    assert.equal((await makeRequest(buyerTeam, offerId)).status, 503);
    assert.equal((await makeRequest(buyerTeam, serviceId, 2)).status, 503);
    assert.equal(starts, 0);
    const accepted = await makeRequest(buyerTeam);
    assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
    const result = MarketplaceCheckoutSchema.parse(accepted.body);
    assert.ok(result.state === 'order');
    assert.equal((await hub.store.getMarketplaceOrder(buyerTeam, result.order.id))?.providerScope, connect.provider.scope);
    assert.equal(starts, 1);
  });

  const requestId = randomUUID();
  cards = 'restricted';
  assert.equal((await begin(buyer, buyerTeam, requestId)).status, 409);
  assert.equal(sessionRequests, 0);
  cards = 'active';
  const checkout = MarketplaceCheckoutSchema.parse(await (await begin(buyer, buyerTeam, requestId)).json());
  assert.ok(checkout.state === 'order');
  assert.equal(checkout.order.connectFeeMinor, 200);
  assert.deepEqual(MarketplaceCheckoutSchema.parse(await (await begin(buyer, buyerTeam, requestId)).json()), checkout);
  assert.equal(sessionRequests, 1);
  const orderPath = `/teams/${buyerTeam}/marketplace/orders/${checkout.order.id}`;
  assert.equal((await request(seller, orderPath)).status, 404);
  const receive = (id: string, type: string, account = connectedAccount, secret = signingSecret) => {
    const body = JSON.stringify({ id, object: 'event', type, account, livemode: false, data: {
      object: type.startsWith('checkout') ? { id: 'cs_test_connect' } : { id: 're_connect', payment_intent: 'pi_connect' },
    } });
    const time = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', secret).update(time + '.').update(body).digest('hex');
    return fetch(api + '/marketplace/connect-webhook', { method: 'POST', body,
      headers: { 'content-type': 'application/json', 'stripe-signature': `t=${time},v1=${signature}` } });
  };
  assert.equal((await receive('evt_wrong', 'checkout.session.completed', 'acct_other')).status, 401);
  assert.equal((await receive('evt_bad', 'checkout.session.completed', connectedAccount, 'whsec_platform')).status, 401);
  payment = true;
  const paid = await Promise.all([1, 2].map(() => receive('evt_paid', 'checkout.session.completed')));
  assert.deepEqual(paid.map(response => response.status), [204, 204]);
  async function eventually<T>(read: () => Promise<T>, done: (value: T) => boolean) {
    for (let i = 0; i < 100; i++) {
      const value = await read();
      if (done(value)) return value;
      await sleep(50);
    }
    assert.fail('Connect reconciliation did not converge');
  }
  const readOrder = async () => MarketplaceOrderSchema.parse(await (await request(buyer, orderPath)).json());
  const delivered = await eventually(readOrder, order => order.fulfillment.state === 'fulfilled');
  assert.ok(delivered.fulfillment.state === 'fulfilled' && delivered.fulfillment.receipt);
  const sales = async () => MarketplaceSellerSaleSchema.array().parse(await (await request(seller, sellerPath + '/orders')).json());
  const sale = (await sales())[0];
  assert.equal(sale?.settlement?.payoutRef, 'po_connect');
  assert.equal(sale?.settlement?.sellerNetMinor, 1712);
  assert.equal(sale?.settlement?.stripeFeeMinor, 88);
  assert.deepEqual(await (await request(other, `/teams/${otherTeam}/marketplace/seller/orders`)).json(), []);
  assert.equal((await request(other, sellerPath + '/orders')).status, 404);
  assert.equal((await request(seller, sellerPath, 'DELETE')).status, 200);
  assert.equal((await begin(other, otherTeam)).status, 409);
  disputed = true;
  refunded = 500;
  assert.equal((await receive('evt_partial', 'refund.updated')).status, 204);
  await eventually(async () => returnedFee, amount => amount === 50);
  assert.equal((await readOrder()).payment, 'partially-refunded');
  assert.equal((await sales())[0]?.settlement?.disputed, true);
  refunded = 2000;
  await Promise.all([receive('evt_refunded', 'charge.refunded'), receive('evt_late', 'checkout.session.completed'),
    receive('evt_refunded', 'charge.refunded')]);
  await eventually(async () => returnedFee, amount => amount === 200);
  const final = await readOrder();
  assert.equal(final.payment, 'refunded');
  assert.deepEqual(final.fulfillment, delivered.fulfillment);
  assert.equal((await sales())[0]?.settlement?.returnedFeeMinor, 200);
  assert.equal(feeRefunds, 2);
  assert.equal((await hub.store.recentAuditForTargets([checkout.order.id], 20)).filter(row => row.action === 'marketplace.order.fulfilled').length, 1);
});
