import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createIdentityFixture, dropSchema, signToken } from '@platfolio/contracts';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createProductClient } from '@platfolio/ui/sdk';
import { productGateway } from '../src/product.ts';

const database = process.env.PLATFOLIO_DB_URL;

test('the exact live release pilot stays paused, then checks out once and reconciles while paused again',
  { skip: !database }, async t => {
    const identity = createIdentityFixture();
    const hub = 'https://offers.fixture.test';
    const publisherId = 'publisher-fixture';
    const buyerId = 'buyer-fixture';
    const listingId = 'release-offer-fixture';
    const schema = 'release_offers_' + randomUUID().replaceAll('-', '');
    const previousSchema = process.env.PLATFOLIO_DB_SCHEMA;
    const previousMigrate = process.env.PLATFOLIO_DB_MIGRATE;
    process.env.PLATFOLIO_DB_SCHEMA = schema;
    process.env.PLATFOLIO_DB_MIGRATE = 'true';
    let app: Awaited<ReturnType<typeof boot>> | undefined;
    t.after(async () => {
      try {
        await app?.stop();
        await dropSchema(database!, schema);
      } finally {
        if (previousSchema === undefined) delete process.env.PLATFOLIO_DB_SCHEMA;
        else process.env.PLATFOLIO_DB_SCHEMA = previousSchema;
        if (previousMigrate === undefined) delete process.env.PLATFOLIO_DB_MIGRATE;
        else process.env.PLATFOLIO_DB_MIGRATE = previousMigrate;
      }
    });

    let checkoutCreates = 0;
    let session: Record<string, unknown> | undefined;
    const stripeAccount = 'acct_Fixture';
    const stripeSecret = 'whsec_Fixture';
    const sessionId = 'cs_live_fixture';
    const paidAt = Math.floor(Date.now() / 1000);
    const provider: typeof fetch = async (target, init) => {
      const url = new URL(String(target));
      if (url.href === identity.issuer + '/certs') return Response.json({ keys: [identity.jwk] });
      assert.equal(url.origin, 'https://api.stripe.com');
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer rk_live_Fixture');
      if (url.pathname === '/v1/account') return Response.json({ id: stripeAccount });
      if (url.pathname === '/v1/checkout/sessions' && init?.method === 'POST') {
        assert.ok(init.body instanceof URLSearchParams);
        const fields = init.body;
        assert.equal(fields.get('mode'), 'payment');
        assert.equal(fields.get('line_items[0][price_data][unit_amount]'), '100');
        assert.equal(fields.get('automatic_tax[enabled]'), 'false');
        assert.equal(fields.get('adaptive_pricing[enabled]'), 'false');
        assert.equal(fields.get('metadata[platfolio_buyer]'), buyerId);
        assert.equal(fields.get('metadata[platfolio_scope]'), 'stripe:live:' + stripeAccount);
        checkoutCreates++;
        session = {
          id: sessionId, object: 'checkout.session', livemode: true, status: 'open', mode: 'payment',
          payment_status: 'unpaid', client_reference_id: fields.get('client_reference_id'), currency: 'usd',
          url: 'https://checkout.stripe.com/c/pay/' + sessionId, amount_total: 100, amount_subtotal: 100,
          total_details: { amount_discount: 0, amount_tax: 0, amount_shipping: 0 },
          metadata: Object.fromEntries([...fields].filter(([key]) => key.startsWith('metadata['))
            .map(([key, value]) => [key.slice(9, -1), value])),
        };
        return Response.json(session);
      }
      if (url.pathname === '/v1/checkout/sessions/' + sessionId && session) return Response.json(session);
      if (url.pathname === '/v1/refunds') return Response.json({ has_more: false, data: [] });
      throw new Error('Unexpected fixture provider path: ' + url.pathname);
    };
    const environment = {
      HOST: '127.0.0.1', PORT: '0', PLATFOLIO_INSTALLATION_ID: 'platfolio-hub', PLATFOLIO_DEPLOY_PROFILE: 'hub',
      PLATFOLIO_API_ORIGIN: hub, PLATFOLIO_SITE_ORIGIN: hub, PLATFOLIO_ALLOWED_ORIGINS: hub,
      PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
      PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs', PLATFOLIO_MARKETPLACE_PUBLISHER_TEAM: publisherId,
      PLATFOLIO_STRIPE_MODE: 'off', PLATFOLIO_STRIPE_CHECKOUT: 'paused',
    };
    async function start(env: NodeJS.ProcessEnv) {
      const config = configFromEnv(env);
      app = await boot(config, provider, [productGateway(config, env, provider)]);
      const baseUrl = 'http://127.0.0.1:' + app.address.port + '/api/v2';
      return { store: app.ctx.store, api: createProductClient({ baseUrl }), baseUrl };
    }
    const { store, api } = await start(environment);
    const token = (subject: string) => ({
      Authorization: 'Bearer ' + signToken(identity, { subject, scope: 'platfolio.user', extra: { azp: 'platfolio-web' } }),
    });
    for (const teamId of [publisherId, buyerId]) {
      const person = await store.resolvePerson({ issuer: identity.issuer, subject: teamId });
      assert.ok(person.ok);
      assert.ok((await store.seedInstallationTeam({ id: teamId, name: teamId, personId: person.value.person.id })).ok);
    }
    const member = await store.resolvePerson({ issuer: identity.issuer, subject: 'publisher-member' });
    assert.ok(member.ok);
    assert.ok((await store.putTeamMember({ teamId: publisherId, personId: member.value.person.id, role: 'member' })).ok);

    const image = 'registry.fixture.test/release-offer/web@sha256:' + 'a'.repeat(64);
    for (const [version, offer] of [['0.1.0', 'free'], ['0.2.0', 'maintenance']] as const) {
      assert.equal(await store.recoverMarketplaceCatalogRelease({
        platform: { id: listingId, publisherTeamId: publisherId, slug: 'release-offer-fixture',
          title: 'Published release fixture', variant: 'shared-service' },
        descriptor: { platformId: listingId, version, installer: 'compose-bundle@1', images: [image],
          bundle: { compose: 'services: {}', inventory: 'variables: []', offer,
            deployment: { configuration: 'platform: {}', services: { web: image } } } },
        sourceCommit: 'b'.repeat(40), summary: 'Published release fixture',
      }), 'created');
    }
    const releases = await api.GET('/platforms/{listingId}/releases', { params: { path: { listingId } } });
    const free = releases.data?.items.find(release => release.version === '0.1.0');
    const paid = releases.data?.items.find(release => release.version === '0.2.0');
    assert.ok(free && paid);

    const owner = token(publisherId);
    const buyer = token(buyerId);
    const publisherPath = { path: { teamId: publisherId } };
    const published = await api.GET('/teams/{teamId}/published-platforms', {
      headers: token('publisher-member'), params: publisherPath,
    });
    assert.equal(published.response.status, 200, JSON.stringify(published.error));
    assert.deepEqual(published.data?.items.map(({ id, latestReleaseId }) => ({ id, latestReleaseId })),
      [{ id: listingId, latestReleaseId: paid.id }]);
    assert.equal((await api.GET('/teams/{teamId}/published-platforms', { headers: buyer, params: publisherPath })).response.status, 404);
    assert.deepEqual((await api.GET('/teams/{teamId}/published-platforms', {
      headers: buyer, params: { path: { teamId: buyerId } },
    })).data?.items, []);
    const terms = { listingId, kind: 'release', benefit: 'release_access', interval: 'once',
      terms: 'One-time access to the reviewed release', price: { amountMinor: 100, currency: 'usd' }, releaseId: paid.id } as const;
    const write = (teamId: string, key = randomUUID()) => ({ path: { teamId }, header: { 'Idempotency-Key': key } });
    assert.equal((await api.GET('/teams/{teamId}/offers', { headers: owner, params: { path: { teamId: publisherId } } })).response.status, 200);
    assert.equal((await api.POST('/teams/{teamId}/offers', { headers: buyer, params: write(buyerId), body: terms })).response.status, 404);
    assert.equal((await api.POST('/teams/{teamId}/offers', { headers: buyer, params: write(publisherId), body: terms })).response.status, 404);
    assert.equal((await api.POST('/teams/{teamId}/offers', { headers: token('publisher-member'), params: write(publisherId), body: terms })).response.status, 404);
    assert.equal((await api.POST('/teams/{teamId}/offers', { headers: owner, params: write(publisherId),
      body: { ...terms, releaseId: free.id } })).response.status, 422);
    assert.equal((await api.POST('/teams/{teamId}/offers', { headers: owner, params: write(publisherId),
      body: { ...terms, price: { amountMinor: 101, currency: 'usd' } } })).response.status, 422);
    const { releaseId: _release, ...coverage } = terms;
    assert.equal((await api.POST('/teams/{teamId}/offers', { headers: owner, params: write(publisherId),
      body: { ...coverage, benefit: 'maintenance_coverage', interval: 'month' } })).response.status, 422);

    const draftParams = write(publisherId);
    const draft = await api.POST('/teams/{teamId}/offers', { headers: owner, params: draftParams, body: terms });
    assert.equal(draft.response.status, 201, JSON.stringify(draft.error));
    assert.equal(draft.data?.state, 'draft');
    assert.equal(draft.data?.releaseId, paid.id);
    const offerId = draft.data!.id;
    assert.deepEqual((await api.POST('/teams/{teamId}/offers', { headers: owner, params: draftParams, body: terms })).data, draft.data);
    assert.deepEqual((await api.GET('/platforms/{listingId}/offers', { params: { path: { listingId } } })).data?.items, []);
    const plan = await api.POST('/teams/{teamId}/offer-plans', { headers: owner, params: write(publisherId),
      body: { offerId, revision: draft.data!.revision, action: 'activate' } });
    assert.equal(plan.response.status, 201, JSON.stringify(plan.error));
    assert.deepEqual(plan.data?.sellerOfferReview?.offer, draft.data);
    const review = { path: { planId: plan.data!.id }, header: { 'Idempotency-Key': randomUUID() } };
    const digest = plan.data!.digest;
    assert.equal((await api.POST('/plans/{planId}/approvals', { headers: buyer, params: review, body: { digest } })).response.status, 404);
    const approval = await api.POST('/plans/{planId}/approvals', { headers: owner, params: review, body: { digest } });
    assert.equal(approval.response.status, 200, JSON.stringify(approval.error));
    const approved = { digest, approvalId: approval.data!.id };
    assert.equal((await api.POST('/plans/{planId}/applications', { headers: owner, params: review, body: approved })).response.status, 202);

    const quotePath = { path: { teamId: buyerId, offerId } };
    const checkout = { offerId, offerRevision: 2, initialReleaseId: paid.id, expectedPrice: terms.price };
    assert.equal((await api.GET('/teams/{teamId}/offers/{offerId}/quote', { headers: buyer, params: quotePath })).data?.eligibility, 'blocked');
    assert.equal((await api.POST('/teams/{teamId}/orders', { headers: buyer, params: write(buyerId), body: checkout })).response.status, 503);
    await app!.stop();
    app = undefined;
    const liveEnvironment = { ...environment, PLATFOLIO_STRIPE_MODE: 'live',
      PLATFOLIO_STRIPE_ACCOUNT: stripeAccount, PLATFOLIO_STRIPE_KEY: 'rk_live_Fixture',
      PLATFOLIO_STRIPE_WEBHOOK_SECRET: stripeSecret,
      PLATFOLIO_STRIPE_RELEASE_PILOT: JSON.stringify({ buyerTeamId: buyerId, sellerTeamId: publisherId, offerId, revision: 2, amountMinor: 100 }),
    };
    const { api: live } = await start(liveEnvironment);
    const replay = await live.POST('/plans/{planId}/applications', { headers: owner, params: review, body: approved });
    assert.equal(replay.response.status, 202, JSON.stringify(replay.error));
    assert.equal(replay.data?.id, plan.data!.id);
    const saved = await live.GET('/teams/{teamId}/offers', { headers: owner, params: { path: { teamId: publisherId } } });
    assert.equal(saved.data?.firstPartyOfferAuthoring, 'release_access_only');
    assert.deepEqual(saved.data?.items, [{ ...draft.data!, state: 'active', revision: 2 }]);
    const liveQuote = await live.GET('/teams/{teamId}/offers/{offerId}/quote', { headers: buyer, params: quotePath });
    assert.equal(liveQuote.data?.initialReleaseId, paid.id);
    assert.deepEqual(liveQuote.data?.price, terms.price);
    assert.equal(liveQuote.data?.eligibility, 'blocked');
    const denied = await live.POST('/teams/{teamId}/orders', { headers: buyer, params: write(buyerId), body: checkout });
    assert.equal(denied.response.status, 503);
    const orders = await live.GET('/teams/{teamId}/orders', { headers: buyer, params: { path: { teamId: buyerId } } });
    assert.deepEqual(orders.data?.items, []);
    assert.equal(checkoutCreates, 0);
    await app!.stop();
    app = undefined;

    const { api: open } = await start({ ...liveEnvironment, PLATFOLIO_STRIPE_CHECKOUT: 'open' });
    const sellerQuote = await open.GET('/teams/{teamId}/offers/{offerId}/quote', { headers: owner, params: { path: { teamId: publisherId, offerId } } });
    const eligible = await open.GET('/teams/{teamId}/offers/{offerId}/quote', { headers: buyer, params: quotePath });
    assert.equal(eligible.data?.eligibility, 'eligible');
    assert.equal(sellerQuote.data?.eligibility, 'blocked');
    assert.equal((await open.POST('/teams/{teamId}/orders', { headers: owner, params: write(publisherId), body: checkout })).response.status, 503);
    assert.equal((await open.POST('/teams/{teamId}/orders', { headers: buyer, params: write(buyerId),
      body: { ...checkout, offerRevision: 1 } })).response.status, 409);
    assert.equal(checkoutCreates, 0);

    const purchaseParams = write(buyerId);
    const purchase = await open.POST('/teams/{teamId}/orders', { headers: buyer, params: purchaseParams, body: checkout });
    assert.equal(purchase.response.status, 200, JSON.stringify(purchase.error));
    const orderId = purchase.data!.id;
    assert.equal(purchase.data?.checkout?.href, 'https://checkout.stripe.com/c/pay/' + sessionId);
    const retried = await open.POST('/teams/{teamId}/orders', { headers: buyer, params: purchaseParams, body: checkout });
    assert.equal(retried.data?.id, orderId);
    assert.equal(checkoutCreates, 1);
    await app!.stop();
    app = undefined;

    const { api: paused, baseUrl } = await start(liveEnvironment);
    const purchaseAfterPause = await paused.POST('/teams/{teamId}/orders', { headers: buyer, params: purchaseParams, body: checkout });
    assert.equal(purchaseAfterPause.response.status, 503);
    session = { ...session!, status: 'complete', payment_status: 'paid', url: null,
      line_items: { has_more: false, data: [{ quantity: 1, amount_total: 100, currency: 'usd',
        price: { unit_amount: 100, currency: 'usd', type: 'one_time' } }] },
      payment_intent: { id: 'pi_fixture', livemode: true, status: 'succeeded', amount_received: 100, currency: 'usd',
        capture_method: 'automatic', latest_charge: { id: 'ch_fixture', livemode: true, paid: true, captured: true,
          status: 'succeeded', amount_captured: 100, currency: 'usd', created: paidAt, payment_intent: 'pi_fixture' } } };
    function deliver(account: string, liveMode: boolean) {
      const body = JSON.stringify({ id: 'evt_fixture', object: 'event', type: 'checkout.session.completed',
        account, livemode: liveMode, data: { object: { id: sessionId } } });
      const timestamp = Math.floor(Date.now() / 1000);
      const sig = createHmac('sha256', stripeSecret).update(timestamp + '.' + body).digest('hex');
      return fetch(baseUrl + '/webhooks/stripe', { method: 'POST', body,
        headers: { 'content-type': 'application/json', 'stripe-signature': 't=' + timestamp + ',v1=' + sig } });
    }
    assert.equal((await deliver('acct_other', true)).status, 401);
    assert.equal((await deliver(stripeAccount, false)).status, 401);
    const delivered = await deliver(stripeAccount, true);
    assert.equal(delivered.status, 200);
    const orderParams = { path: { teamId: buyerId, orderId } };
    let order = (await paused.GET('/teams/{teamId}/orders/{orderId}', { headers: buyer, params: orderParams })).data;
    const deadline = Date.now() + 8_000;
    while (order?.state !== 'fulfilled' && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 100));
      order = (await paused.GET('/teams/{teamId}/orders/{orderId}', { headers: buyer, params: orderParams })).data;
    }
    assert.equal(order?.state, 'fulfilled');
    assert.ok(order.receiptId);
    assert.equal((await deliver(stripeAccount, true)).status, 200);
    assert.equal((await paused.GET('/teams/{teamId}/orders/{orderId}', { headers: buyer, params: orderParams })).data?.receiptId, order.receiptId);
    assert.equal((await paused.GET('/teams/{teamId}/orders', { headers: buyer, params: { path: { teamId: buyerId } } })).data?.items.length, 1);
    assert.equal(checkoutCreates, 1);
  });
