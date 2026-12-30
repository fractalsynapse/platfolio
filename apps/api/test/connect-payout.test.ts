import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { components } from '@platfolio/api-contract/product-types';
import { createIdentityFixture, dropSchema, signToken } from '@platfolio/contracts';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { productGateway } from '../src/product.ts';

const database = process.env.PLATFOLIO_DB_URL;

test('the product gateway links only the matching sale to a paid payout and keeps replay read-only', { skip: !database }, async t => {
  const identity = createIdentityFixture();
  const sellerTeam = randomUUID();
  const platformAccount = 'acct_PlatformFixture';
  const connectedAccount = 'acct_ConnectedFixture';
  const signingSecret = 'whsec_ConnectFixture';
  const merchant = { name: 'Fixture publisher', supportUrl: 'https://seller.example.test/support' };
  const site = 'https://hub.example.test';
  const env = {
    PLATFOLIO_DEPLOY_PROFILE: 'hub', PLATFOLIO_INSTALLATION_ID: 'payout-fixture',
    PLATFOLIO_SITE_ORIGIN: site, PLATFOLIO_ALLOWED_ORIGINS: site, PLATFOLIO_API_ORIGIN: 'https://api.hub.example.test',
    PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs', HOST: '127.0.0.1', PORT: '0',
    PLATFOLIO_STRIPE_MODE: 'sandbox', PLATFOLIO_STRIPE_ACCOUNT: platformAccount, PLATFOLIO_STRIPE_CHECKOUT: 'paused',
    PLATFOLIO_STRIPE_KEY: 'sk_test_PayoutFixture', PLATFOLIO_STRIPE_WEBHOOK_SECRET: 'whsec_PlatformFixture',
    PLATFOLIO_STRIPE_CONNECT_PILOT: JSON.stringify({ teamId: sellerTeam, account: connectedAccount, supportUrl: merchant.supportUrl }),
    PLATFOLIO_STRIPE_CONNECT_WEBHOOK_SECRET: signingSecret,
  };
  let payoutPaid = false;
  const ledgerTime = 1_790_000_000;
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.origin === new URL(identity.issuer).origin) return Response.json({ keys: [identity.jwk] });
    assert.equal(url.origin, 'https://api.stripe.com');
    assert.equal(init?.method ?? 'GET', 'GET');
    const [, , kind, id] = url.pathname.split('/');
    const platformRead = kind === 'account' || kind === 'application_fees';
    assert.equal(new Headers(init?.headers).get('Stripe-Account'), platformRead ? null : connectedAccount);
    if (kind === 'account') return Response.json({ id: platformAccount });
    if (kind === 'payment_intents' && id) {
      const sale = id.slice(3);
      return Response.json({ id, latest_charge: { id: 'ch_' + sale, livemode: false, currency: 'usd',
        disputed: false, amount_refunded: 0, balance_transaction: 'txn_' + sale } });
    }
    if (kind === 'application_fees') {
      const charge = url.searchParams.get('charge')!;
      return Response.json({ has_more: false, data: [{ id: 'fee_' + charge.slice(3), account: connectedAccount,
        charge, currency: 'usd', livemode: false, amount: 50, amount_refunded: 0 }] });
    }
    if (kind === 'payouts') {
      assert.equal(url.searchParams.get('status'), 'paid');
      return Response.json({ data: payoutPaid ? [{ id: 'po_Fixture', status: 'paid', automatic: true, currency: 'usd' }] : [] });
    }
    if (kind === 'balance_transactions' && id) {
      return Response.json({ id, source: 'ch_' + id.slice(4), created: ledgerTime, currency: 'usd',
        status: 'available', amount: 500, net: 405, fee_details: [{ type: 'stripe_fee', amount: 45 }] });
    }
    if (kind === 'balance_transactions') {
      assert.equal(url.searchParams.get('payout'), 'po_Fixture');
      assert.equal(url.searchParams.get('created'), String(ledgerTime));
      return Response.json({ has_more: false, data: [{ id: 'txn_Target', source: 'ch_Target' },
        { id: 'txn_Control', source: 'ch_Unrelated' }] });
    }
    assert.fail('Unexpected provider request ' + url.pathname);
  };
  const config = configFromEnv(env);
  const schema = 'connect_payout_' + randomUUID().replaceAll('-', '');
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
  const app = instance = await boot(config, request, [productGateway(config, env, request)]);
  const { store } = app.ctx;
  const base = `http://127.0.0.1:${app.address.port}/api/v2`;
  async function team(id: string, subject: string) {
    const person = await store.resolvePerson({ issuer: identity.issuer, subject });
    assert.ok(person.ok);
    assert.ok((await store.seedInstallationTeam({ id, name: subject, personId: person.value.person.id })).ok);
    return signToken(identity, { subject, scope: 'platfolio.user', extra: { azp: 'platfolio-web' } });
  }
  const seller = await team(sellerTeam, 'payout-seller');
  const scope = `stripe:sandbox:${platformAccount}:${connectedAccount}`;
  assert.ok(await store.setMarketplaceSellerScope(sellerTeam, scope, true));
  const platform = await store.createMarketplacePlatform(sellerTeam, { slug: 'payout-fixture', title: 'Fixture service', variant: 'hosted-application' });
  assert.ok(platform.ok);
  const offerId = randomUUID();
  assert.ok((await store.saveMarketplaceOfferRevision({ id: offerId, sellerTeamId: sellerTeam, revision: 1,
    offer: { kind: 'service-delivery', title: 'Fixture service', available: true, connectedSeller: merchant,
      price: { amountMinor: 500, currency: 'USD' }, projectId: platform.value.id, deliveryUrl: `${site}/service` } },
  'payout-seller')).ok);
  async function priorSale(ref: string) {
    const buyerTeam = randomUUID();
    const buyer = await team(buyerTeam, `payout-buyer-${ref.toLowerCase()}`);
    const sale = await store.beginMarketplaceCheckoutWithSeller(buyerTeam, { offerId, revision: 1, purpose: 'purchase', requestId: randomUUID() },
      'fixture', undefined, { teamId: sellerTeam, scope });
    assert.ok(sale.ok && sale.value.state === 'order');
    const orderId = sale.value.order.id;
    const sessionRef = 'cs_test_' + ref;
    assert.ok((await store.recordMarketplaceCheckoutSession(buyerTeam, orderId, sessionRef)).ok);
    assert.ok((await store.recordMarketplacePayment(buyerTeam, orderId, { orderId, sessionRef, status: 'paid',
      amountMinor: 500, currency: 'USD', paidAt: new Date().toISOString(), paymentRef: 'pi_' + ref })).ok);
    return { orderId, buyerTeam, buyer };
  }
  const target = await priorSale('Target');
  const control = await priorSale('Control');
  const sellerPath = `${base}/teams/${sellerTeam}/seller/settlements`;
  async function settlements(orderId: string) {
    const response = await fetch(`${sellerPath}?orderId=${orderId}`, { headers: { Authorization: 'Bearer ' + seller } });
    assert.equal(response.status, 200);
    const page = await response.json() as components['schemas']['SettlementPage'];
    assert.ok(page.items.every(entry => entry.orderId === orderId));
    assert.equal(page.items.filter(entry => entry.kind === 'sale').length, 1);
    return page.items.filter(entry => entry.kind === 'payout').map(({ observedAt: _, ...entry }) => entry);
  }
  assert.equal((await fetch(sellerPath, { headers: { Authorization: 'Bearer ' + target.buyer } })).status, 404);
  assert.deepEqual(await settlements(target.orderId), []);
  const before = await store.getMarketplaceOrder(target.buyerTeam, target.orderId);
  const queue = t.mock.method(store, 'enqueueMarketplacePaymentEvent');
  function notify(account = connectedAccount, secret = signingSecret) {
    const body = JSON.stringify({ id: 'evt_PayoutFixture', object: 'event', account, livemode: false, type: 'payout.paid',
      data: { object: { id: 'po_Fixture', object: 'payout', amount: 405, currency: 'usd', status: 'paid' } } });
    const time = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', secret).update(`${time}.`).update(body).digest('hex');
    return fetch(`${base}/webhooks/stripe-connect`, { method: 'POST', body, headers: {
      'Content-Type': 'application/json', 'Stripe-Signature': `t=${time},v1=${signature}` } });
  }
  assert.equal((await notify('acct_Other')).status, 401);
  assert.equal((await notify(connectedAccount, env.PLATFOLIO_STRIPE_WEBHOOK_SECRET)).status, 401);
  const accepted = await notify();
  assert.equal(accepted.status, 200);
  assert.deepEqual(await accepted.json(), { accepted: true });
  assert.deepEqual(await settlements(target.orderId), []);
  payoutPaid = true;
  const expected = [{ id: `${target.orderId}-payout`, orderId: target.orderId, kind: 'payout', state: 'paid',
    amount: { amountMinor: 405, currency: 'usd' } }];
  assert.deepEqual(await settlements(target.orderId), expected);
  assert.deepEqual(await settlements(control.orderId), []);
  const replay = await Promise.all([notify(), notify()]);
  assert.deepEqual(replay.map(response => response.status), [200, 200]);
  assert.deepEqual(await settlements(target.orderId), expected);
  assert.deepEqual(await settlements(control.orderId), []);
  assert.deepEqual(await store.getMarketplaceOrder(target.buyerTeam, target.orderId), before);
  assert.equal(queue.mock.callCount(), 0);
});
