import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createIdentityFixture, dropSchema, signToken } from '@platfolio/contracts';
import { createProductClient } from '@platfolio/ui/sdk';
import { projectCommerceOrder } from '../src/commerce-orders.ts';
import { productGateway } from '../src/product.ts';

const database = process.env.PLATFOLIO_DB_URL;

test('published live monthly offers use a reusable catalog price and preserve the same receipt across signed renewals', { skip: !database }, async t => {
  const issuer = createIdentityFixture();
  const sellerTeam = randomUUID(), buyerTeam = randomUUID();
  const siteOrigin = 'https://hub.example.test';
  const account = 'acct_CoverageFixture';
  const stripeSecret = 'whsec_CoverageFixture';
  const scope = 'stripe:live:' + account;
  const prices = { id: 'price_Coverage', livemode: true, currency: 'usd', billing_scheme: 'per_unit', unit_amount: 1000,
    recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' } };
  const sessionRef = 'cs_live_Coverage', subscriptionRef = 'sub_Coverage';
  const listingId = 'coverage-fixture-platform';
  const productId = 'prod_platfolio_' + listingId;
  let catalogProduct: object | undefined;
  let catalogPrice: object | undefined;
  let creates = 0;
  const start = Math.floor(Date.now() / 1000) - 60;
  const period = 30 * 24 * 3600;
  let expires = start + period;
  let renews = true;
  let writes = 0;
  let sessionCompleted = false;
  let metadata: Record<string, string> | undefined;
  const invoices = new Map<string, { start: number; end: number; paid: boolean; refunded: boolean }>();
  const env = {
    PLATFOLIO_DEPLOY_PROFILE: 'hub', PLATFOLIO_INSTALLATION_ID: 'coverage-fixture',
    PLATFOLIO_ALLOWED_ORIGINS: siteOrigin, PLATFOLIO_SITE_ORIGIN: siteOrigin, PLATFOLIO_API_ORIGIN: 'https://api.hub.example.test',
    PLATFOLIO_IDENTITY_ISSUER: issuer.issuer, PLATFOLIO_IDENTITY_AUDIENCE: issuer.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: issuer.issuer + '/certs',
    PLATFOLIO_STRIPE_MODE: 'live', PLATFOLIO_STRIPE_ACCOUNT: account, PLATFOLIO_STRIPE_CHECKOUT: 'open',
    PLATFOLIO_STRIPE_KEY: 'rk_live_CoverageFixture', PLATFOLIO_STRIPE_WEBHOOK_SECRET: stripeSecret,
    PLATFOLIO_MARKETPLACE_PUBLISHER_TEAM: sellerTeam,
    PLATFOLIO_STRIPE_RELEASE_PILOT: JSON.stringify({ kind: 'marketplace', sellerTeamId: sellerTeam }),
    HOST: '127.0.0.1', PORT: '0',
  };
  const config = configFromEnv(env);
  const provider: typeof fetch = async (input, options) => {
    const url = new URL(String(input));
    if (url.origin === new URL(issuer.issuer).origin) return Response.json({ keys: [issuer.jwk] });
    assert.equal(url.origin, 'https://api.stripe.com');
    assert.equal(new Headers(options?.headers).get('Stripe-Account'), null);
    const { pathname } = url;
    if (pathname === '/v1/account') return Response.json({ id: account });
    const form = options?.body instanceof URLSearchParams ? options.body : undefined;
    if (pathname === '/v1/products/search') return Response.json({ has_more: false, data: [] });
    if (pathname === '/v1/products/' + productId) return Response.json(catalogProduct);
    if (pathname === '/v1/products') {
      if (!form) return Response.json({ has_more: false, data: catalogProduct ? [catalogProduct] : [] });
      assert.equal(form.get('metadata[platfolio_platform]'), listingId);
      creates++;
      catalogProduct = { id: productId, active: true, livemode: true, metadata: { platfolio_platform: listingId } };
      return Response.json(catalogProduct);
    }
    if (pathname === '/v1/prices') {
      if (!form) return Response.json({ has_more: false, data: catalogPrice ? [catalogPrice] : [] });
      assert.equal(form.get('product'), productId);
      assert.equal(form.get('recurring[interval]'), 'month');
      assert.equal(form.get('unit_amount'), '1000');
      creates++;
      catalogPrice = { ...prices, lookup_key: form.get('lookup_key'), active: true, product: productId, type: 'recurring' };
      return Response.json(catalogPrice);
    }
    if (pathname === '/v1/checkout/sessions' && options?.body instanceof URLSearchParams) {
      const body = options.body;
      assert.equal(body.get('mode'), 'subscription');
      assert.equal(body.get('line_items[0][price]'), prices.id);
      assert.equal(body.has('line_items[0][price_data][unit_amount]'), false);
      assert.equal(body.has('payment_intent_data[capture_method]'), false);
      metadata = Object.fromEntries([...body].flatMap(([key, value]) => {
        const name = /^subscription_data\[metadata\]\[([^\]]+)\]$/.exec(key)?.[1];
        return name ? [[name, value]] : [];
      }));
      assert.equal(metadata.platfolio_coverage, 'monthly');
      assert.equal(metadata.platfolio_scope, scope);
    }
    if (pathname.startsWith('/v1/checkout/sessions')) {
      const { platfolio_coverage: _purpose, ...checkout } = metadata!;
      const result = { id: sessionRef, livemode: true, object: 'checkout.session', client_reference_id: checkout.platfolio_order,
        subscription: sessionCompleted ? subscriptionRef : null, mode: 'subscription', payment_status: sessionCompleted ? 'paid' : 'unpaid',
        status: sessionCompleted ? 'complete' : 'open', url: 'https://checkout.stripe.com/fixture', amount_total: 1000, amount_subtotal: 1000,
        currency: 'usd', total_details: { amount_discount: 0, amount_tax: 0, amount_shipping: 0 }, metadata: checkout };
      return Response.json(pathname === '/v1/checkout/sessions' && !options?.body ? { has_more: false, data: [result] } : result);
    }
    if (pathname === '/v1/subscriptions/' + subscriptionRef) {
      if (options?.body instanceof URLSearchParams) {
        assert.equal(options.body.get('cancel_at_period_end'), 'true');
        assert.match(new Headers(options.headers).get('Idempotency-Key')!, /^platfolio-coverage-stop-/);
        renews = false;
        writes++;
      }
      return Response.json({ id: subscriptionRef, livemode: true, metadata, cancel_at_period_end: !renews, status: 'active',
        items: { has_more: false, data: [{ quantity: 1, price: prices, current_period_start: expires - period, current_period_end: expires }] } });
    }
    if (pathname.startsWith('/v1/invoices/')) {
      const id = pathname.split('/').at(-1)!;
      const row = invoices.get(id)!;
      return Response.json({ id, livemode: true, collection_method: 'charge_automatically', total: 1000, currency: 'usd',
        status: row.paid ? 'paid' : 'open', amount_paid: row.paid ? 1000 : 0,
        status_transitions: { paid_at: row.paid ? row.start : null }, hosted_invoice_url: 'https://invoice.stripe.com/fixture',
        parent: { subscription_details: { subscription: subscriptionRef, metadata } },
        lines: { has_more: false, data: [{ amount: 1000, quantity: 1, period: { start: row.start, end: row.end },
          parent: { subscription_item_details: { proration: false } }, pricing: { price_details: { price: prices.id } } }] } });
    }
    if (pathname === '/v1/invoice_payments') {
      const id = url.searchParams.get('invoice') ?? 'in_' + url.searchParams.get('payment[payment_intent]')!.slice(3);
      return Response.json({ has_more: false, data: [{ invoice: id, amount_paid: 1000, status: 'paid', currency: 'usd',
        livemode: true, payment: { type: 'payment_intent', payment_intent: 'pi_' + id.slice(3) } }] });
    }
    if (pathname.startsWith('/v1/payment_intents/')) {
      const id = pathname.split('/').at(-1)!;
      return Response.json({ id, livemode: true, status: 'succeeded', currency: 'usd', amount_received: 1000, latest_charge:
        { id: 'ch_' + id.slice(3), livemode: true, paid: true, captured: true, status: 'succeeded',
          currency: 'usd', amount_captured: 1000, payment_intent: id } });
    }
    if (pathname === '/v1/refunds') {
      const charge = url.searchParams.get('charge')!;
      return Response.json({ has_more: false, data: invoices.get('in_' + charge.slice(3))!.refunded
        ? [{ status: 'succeeded', amount: 1000, charge, currency: 'usd' }] : [] });
    }
    assert.fail('Unexpected fixture request ' + url.pathname);
  };

  const schema = 'coverage_' + randomUUID().replaceAll('-', '');
  const priorSchema = process.env.PLATFOLIO_DB_SCHEMA, priorMigrate = process.env.PLATFOLIO_DB_MIGRATE;
  process.env.PLATFOLIO_DB_SCHEMA = schema;
  process.env.PLATFOLIO_DB_MIGRATE = 'true';
  let app: Awaited<ReturnType<typeof boot>> | undefined;
  t.after(async () => {
    await app?.stop();
    if (priorSchema === undefined) delete process.env.PLATFOLIO_DB_SCHEMA;
    else process.env.PLATFOLIO_DB_SCHEMA = priorSchema;
    if (priorMigrate === undefined) delete process.env.PLATFOLIO_DB_MIGRATE;
    else process.env.PLATFOLIO_DB_MIGRATE = priorMigrate;
    await dropSchema(database!, schema);
  });
  app = await boot(config, provider, [productGateway(config, env, provider)]);
  const origin = 'http://127.0.0.1:' + app.address.port;
  const store = app.ctx.store;
  const auth = async (teamId: string, subject: string) => {
    const person = await store.resolvePerson({ issuer: issuer.issuer, subject });
    assert.ok(person.ok);
    assert.ok((await store.seedInstallationTeam({ id: teamId, name: subject, personId: person.value.person.id })).ok);
    return { Authorization: 'Bearer ' + signToken(issuer, { subject, scope: 'platfolio.user', extra: { azp: 'platfolio-web' } }) };
  };
  const seller = await auth(sellerTeam, 'seller-fixture');
  const buyer = await auth(buyerTeam, 'buyer-fixture');
  const image = 'registry.fixture.test/releases/coverage-fixture-platform/0.1.0/web:release@sha256:' + 'a'.repeat(64);
  const release = { platformId: listingId, version: '0.1.0', installer: 'compose-bundle@1', images: [image],
    bundle: { compose: 'services: {}', inventory: 'variables: []', offer: 'maintenance' as const,
      deployment: { configuration: 'platform: {}', services: { web: image } } } };
  assert.equal(await store.recoverMarketplaceCatalogRelease({
    platform: { id: listingId, publisherTeamId: sellerTeam, slug: 'coverage-fixture', title: 'Maintenance', variant: 'hosted-application' },
    descriptor: release, summary: 'Reviewed immutable release', sourceCommit: 'b'.repeat(40),
  }), 'created');
  const api = createProductClient({ baseUrl: origin + '/api/v2' });
  const sellerScope = { path: { teamId: sellerTeam }, header: { 'Idempotency-Key': randomUUID() } };
  const sellerOffers = await api.GET('/teams/{teamId}/offers', { headers: seller, params: { path: sellerScope.path } });
  assert.equal(sellerOffers.response.status, 200, JSON.stringify(sellerOffers.error));
  assert.equal(sellerOffers.data?.firstPartyOfferAuthoring, 'release_and_maintenance');
  const unrelatedBuyerOffers = await api.GET('/teams/{teamId}/offers', { headers: buyer, params: { path: sellerScope.path } });
  assert.equal(unrelatedBuyerOffers.response.status, 404);
  const publicOffers = await api.GET('/platforms/{listingId}/offers', { params: { path: { listingId } } });
  assert.equal(publicOffers.response.status, 200, JSON.stringify(publicOffers.error));
  assert.equal(publicOffers.data?.firstPartyOfferAuthoring, undefined);
  const draft = await api.POST('/teams/{teamId}/offers', { headers: seller, params: sellerScope, body: {
    listingId, kind: 'release', benefit: 'maintenance_coverage', interval: 'month', terms: 'Monthly coverage',
    price: { amountMinor: 1000, currency: 'usd' },
  } });
  assert.equal(draft.response.status, 201, JSON.stringify(draft.error));
  const offerId = draft.data!.id;
  const plan = await api.POST('/teams/{teamId}/offer-plans', { headers: seller,
    params: { ...sellerScope, header: { 'Idempotency-Key': randomUUID() } },
    body: { offerId, revision: draft.data!.revision, action: 'activate' } });
  assert.equal(plan.response.status, 201, JSON.stringify(plan.error));
  const activate = { path: { planId: plan.data!.id }, header: { 'Idempotency-Key': randomUUID() } };
  const digestOffer = plan.data!.digest;
  const approval = await api.POST('/plans/{planId}/approvals', { headers: seller, params: activate, body: { digest: digestOffer } });
  assert.equal(approval.response.status, 200, JSON.stringify(approval.error));
  const active = await api.POST('/plans/{planId}/applications', { headers: seller, params: activate,
    body: { digest: digestOffer, approvalId: approval.data!.id } });
  assert.equal(active.response.status, 202, JSON.stringify(active.error));
  assert.equal(creates, 2);
  const quote = await api.GET('/teams/{teamId}/offers/{offerId}/quote', { headers: buyer, params: { path: { teamId: buyerTeam, offerId } } });
  assert.equal(quote.response.status, 200, JSON.stringify(quote.error));
  const selected = await api.POST('/teams/{teamId}/orders', {
    headers: buyer, params: { path: { teamId: buyerTeam }, header: { 'Idempotency-Key': randomUUID() } }, body: {
      offerId, offerRevision: quote.data!.offerRevision, initialReleaseId: quote.data!.initialReleaseId!, expectedPrice: quote.data!.price,
    },
  });
  assert.equal(selected.response.status, 200, JSON.stringify(selected.error));
  assert.equal(creates, 2);
  const orderId = selected.data!.id;
  const path = { teamId: buyerTeam, orderId };
  const read = () => api.GET('/teams/{teamId}/orders/{orderId}', { headers: buyer, params: { path } });
  async function until(check: (data: Awaited<ReturnType<typeof read>>['data']) => boolean) {
    let result = await read();
    for (let count = 0; count < 80 && !check(result.data); count++) {
      await sleep(100);
      result = await read();
    }
    assert.equal(result.response.status, 200, JSON.stringify(result.error));
    assert.ok(check(result.data), JSON.stringify(result.data));
    return result.data!;
  }
  const deliver = (id: string, type: string, object: object, wrongAccount = false, tamper = false) => {
    const body = JSON.stringify({ id: 'evt_' + id, object: 'event', type, livemode: true,
      ...(wrongAccount ? { account: 'acct_WrongAccount' } : {}), data: { object } }, null, 2);
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', stripeSecret).update(timestamp + '.' + body).digest('hex');
    return fetch(origin + '/api/v2/webhooks/stripe', { method: 'POST', body: tamper ? body + '\n' : body,
      headers: { 'Content-Type': 'application/json', 'Stripe-Signature': 't=' + timestamp + ',v1=' + signature } });
  };

  sessionCompleted = true;
  invoices.set('in_Initial', { start, end: expires, paid: true, refunded: false });
  assert.equal((await deliver('Wrong', 'invoice.paid', { id: 'in_Initial' }, true)).status, 401);
  assert.equal((await deliver('Tampered', 'invoice.paid', { id: 'in_Initial' }, false, true)).status, 401);
  assert.equal((await read()).data?.state, 'checkout_open');
  assert.equal((await deliver('Initial', 'invoice.paid', { id: 'in_Initial' })).status, 200);
  const first = await until(data => !!data?.receiptId);
  assert.equal(first.renewal?.paidThrough, new Date(expires * 1000).toISOString());
  assert.equal((await deliver('Initial', 'invoice.paid', { id: 'in_Initial' })).status, 200);

  invoices.set('in_Renewal', { start: expires, end: expires + period, paid: false, refunded: false });
  assert.equal((await deliver('Failed', 'invoice.payment_failed', { id: 'in_Renewal' })).status, 200);
  await sleep(1200);
  assert.equal((await read()).data?.renewal?.paidThrough, first.renewal?.paidThrough);
  const pending = await api.GET('/teams/{teamId}/orders/{orderId}/invoices', { headers: buyer, params: { path } });
  assert.equal(pending.data?.items.find(row => row.id === 'in_Renewal')?.state, 'open');
  expires += period;
  invoices.get('in_Renewal')!.paid = true;
  assert.equal((await deliver('Renewed', 'invoice.paid', { id: 'in_Renewal' })).status, 200);
  const renewed = await until(data => data?.renewal?.paidThrough === new Date(expires * 1000).toISOString());
  assert.equal(renewed.receiptId, first.receiptId);
  assert.equal((await api.GET('/teams/{teamId}/orders/{orderId}/invoices', { headers: seller, params: { path } })).response.status, 404);

  const reviewed = await api.POST('/teams/{teamId}/orders/{orderId}/renewal-plans', {
    headers: buyer, params: { path, header: { 'Idempotency-Key': randomUUID() } }, body: { action: 'stop_renewal' },
  });
  assert.equal(reviewed.response.status, 201, JSON.stringify(reviewed.error));
  const { id: planId, digest } = reviewed.data!;
  const review = { path: { planId }, header: { 'Idempotency-Key': randomUUID() } };
  const approved = await api.POST('/plans/{planId}/approvals', { headers: buyer, params: review, body: { digest } });
  assert.equal(approved.response.status, 200, JSON.stringify(approved.error));
  const apply = () => api.POST('/plans/{planId}/applications', { headers: buyer, params: review, body: { digest, approvalId: approved.data!.id } });
  assert.equal((await apply()).response.status, 202);
  assert.equal((await apply()).response.status, 202);
  assert.equal(writes, 1);
  assert.equal((await read()).data?.renewal?.state, 'ending');

  invoices.get('in_Renewal')!.refunded = true;
  assert.equal((await deliver('Refund', 'charge.refunded', { id: 'ch_Renewal', payment_intent: 'pi_Renewal' })).status, 200);
  const refunded = await until(data => data?.renewal?.paidThrough === first.renewal?.paidThrough);
  assert.equal(refunded.receiptId, first.receiptId);
  assert.equal(refunded.renewal?.state, 'ending');

  const saved = await store.getMarketplaceOrder(buyerTeam, orderId);
  assert.ok(saved && refunded.renewal?.paidThrough);
  const boundary = Date.parse(refunded.renewal.paidThrough);
  let at = boundary - 1;
  const clock = t.mock.method(Date, 'now', () => at);
  try {
    const beforeExpiry = projectCommerceOrder(saved);
    at = boundary;
    const afterExpiry = projectCommerceOrder(saved);
    assert.equal(beforeExpiry.coverage?.state, 'active');
    assert.deepEqual(afterExpiry.coverage, { ...beforeExpiry.coverage, state: 'expired' });
    assert.equal(beforeExpiry.receiptId, first.receiptId);
    assert.equal(afterExpiry.receiptId, first.receiptId);
  } finally {
    clock.mock.restore();
  }
});
