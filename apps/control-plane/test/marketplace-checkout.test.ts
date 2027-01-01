import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createIdentityFixture, defaultIdentityConfig, developmentCycle, MarketplaceCheckoutSchema, MarketplaceOrderSchema, signToken,
  type MarketplaceCheckoutProvider, type MarketplacePaymentObservation } from '@platfolio/contracts';
import { createKernel, disposeKernel } from '@platfolio/kernel';
import { capabilitiesForRole } from '../src/routes.ts';
import { scoped } from '../src/capabilities.ts';
import { marketplaceCheckout } from '../src/marketplace-checkout.ts';

test('checkout recovers a lost session response and signed events retry paid fulfillment without a second order', async (t) => {
  const fixture = createIdentityFixture();
  const buyerTeamId = randomUUID();
  const key = randomBytes(32);
  const sign = (body: Uint8Array | string) => createHmac('sha256', key).update(body).digest('hex');
  const sessions = new Map<string, { sessionRef: string; url: string }>();
  let responseLost = true;
  let observations = 0;
  let observation: MarketplacePaymentObservation | undefined;
  const scope = 'fixture:sandbox';
  const provider: MarketplaceCheckoutProvider = {
    scope,
    async start(order, existingSessionRef) {
      let session = sessions.get(order.id);
      if (!session) {
        session = { sessionRef: `session-${order.id}`, url: `https://checkout.example.test/${order.id}` };
        sessions.set(order.id, session);
      }
      if (existingSessionRef) assert.equal(existingSessionRef, session.sessionRef);
      if (responseLost) { responseLost = false; throw new Error('local lost processor response'); }
      return session;
    },
    async read(sessionRef) {
      observations++;
      assert.ok(observation);
      assert.equal(sessionRef, observation.sessionRef);
      return observation;
    },
    async verifyEvent(body, signature) {
      if (!/^[a-f0-9]{64}$/.test(signature) || !timingSafeEqual(Buffer.from(signature), Buffer.from(sign(body)))) return;
      const { eventId, sessionRef } = JSON.parse(Buffer.from(body).toString('utf8')) as { eventId: string; sessionRef: string };
      return { scope, eventId, resource: 'session', reference: sessionRef };
    },
    async resolveEvent(event) { return { buyerTeamId, orderId: event.reference.slice('session-'.length), sessionRef: event.reference }; },
  };
  const build = { version: null, commit: '0'.repeat(40), buildTime: new Date(0).toISOString() };
  const policy = { paused: false };
  const hub = await createKernel({ provider: 'fake', identity: defaultIdentityConfig(fixture), identityKeys: [fixture.jwk],
    store: { driver: 'memory' }, server: { port: 0 }, extensions: capabilitiesForRole({ build, marketplaceEnabled: true,
      marketplaceCheckout: provider, marketplaceCheckoutPolicy: policy }, 'hub') });
  t.after(() => disposeKernel(hub));
  async function seedOwner(id: string, subject: string) {
    const person = await hub.store.resolvePerson({ issuer: fixture.issuer, subject });
    assert.ok(person.ok);
    assert.ok((await hub.store.seedInstallationTeam({ id, name: subject, personId: person.value.person.id })).ok);
    return signToken(fixture, { scope: 'platfolio.user', subject });
  }
  const buyer = await seedOwner(buyerTeamId, 'buyer');
  const sellerTeamId = randomUUID();
  const seller = await seedOwner(sellerTeamId, 'seller');
  const offerId = randomUUID();
  assert.ok((await hub.store.saveMarketplaceOfferRevision({ id: offerId, sellerTeamId, revision: 1, offer: {
    kind: 'service', service: 'development-participation', projectId: 'platfolio', title: 'Development',
    available: true, monthlyPriorityCredits: 20, price: { amountMinor: 1200, currency: 'USD' },
  } }, 'seller')).ok);

  const base = `http://127.0.0.1:${hub.server.address.port}/api/v1`;
  const market = (teamId: string) => `/teams/${teamId}/marketplace`;
  const call = (token: string, path: string, method = 'GET', payload?: object) => fetch(base + path, {
    method, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const checkoutPath = market(buyerTeamId) + '/checkout';
  const input = { requestId: randomUUID(), offerId, revision: 1, purpose: 'purchase' as const };
  assert.equal((await call(seller, checkoutPath, 'POST', input)).status, 404);
  assert.equal((await call(buyer, checkoutPath, 'POST', { ...input, amountMinor: 1 })).status, 400);
  assert.equal((await call(buyer, checkoutPath, 'POST', input)).status, 503);
  policy.paused = true;
  const pending = await hub.store.beginMarketplaceCheckout(buyerTeamId, input, 'buyer', scope);
  assert.ok(pending.ok && pending.value.state === 'order');
  const stalledOrder = market(buyerTeamId) + '/orders/' + pending.value.order.id;
  for (const [path, payload] of [[checkoutPath, input], [stalledOrder + '/reconcile', undefined]] as const) {
    const denied = await call(buyer, path, 'POST', payload);
    assert.equal(denied.status, 503);
    assert.deepEqual(await denied.json(), { error: 'checkout-paused',
      message: 'New payments are paused. If you already paid, you can still check the status of your order.' });
  }
  assert.equal((await hub.store.getMarketplaceOrder(buyerTeamId, pending.value.order.id))?.sessionRef, undefined);
  policy.paused = false;
  const retry = await Promise.all([call(buyer, checkoutPath, 'POST', input),
    call(buyer, checkoutPath, 'POST', { ...input, requestId: randomUUID() })]);
  const parsed = await Promise.all(retry.map(async (response) => {
    assert.equal(response.status, 200, await response.clone().text());
    return MarketplaceCheckoutSchema.parse(await response.json());
  }));
  const checkout = parsed[0];
  assert.ok(checkout?.state === 'order' && parsed[1]?.state === 'order');
  const { order } = checkout;
  policy.paused = true;
  assert.deepEqual(checkout, parsed[1]);
  assert.equal(sessions.size, 1);
  const sessionRef = sessions.get(order.id)!.sessionRef;
  const orderPath = market(buyerTeamId) + '/orders/' + order.id;
  assert.equal((await call(seller, orderPath)).status, 404);
  assert.equal((await call(seller, market(sellerTeamId) + '/orders/' + order.id)).status, 404);
  const notice = JSON.stringify({ eventId: 'awaiting', sessionRef, paid: true }, null, 2);
  const receive = (body: string, signature = sign(body)) => fetch(base + '/marketplace/payment-webhook', {
    method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': signature }, body,
  });
  async function until<T>(read: () => Promise<T>, ready: (value: T) => boolean) {
    for (let runs = 0; runs < 120; runs++) {
      const value = await read();
      if (ready(value)) return value;
      await sleep(50);
    }
    assert.fail('marketplace payment reconciliation did not settle');
  }
  const readOrder = async () => MarketplaceOrderSchema.parse(await (await call(buyer, orderPath)).json());
  assert.equal((await receive(notice + '\n', sign(notice))).status, 401);
  assert.equal(observations, 0);
  observation = { status: 'awaiting-payment', orderId: order.id, sessionRef };
  assert.equal((await receive(notice)).status, 204, 'signed but unconfirmed event only triggers read-back');
  await until(async () => observations, (count) => count === 1);
  assert.equal((await readOrder()).payment, 'awaiting-payment');

  observation = { status: 'paid', orderId: order.id, sessionRef, paymentRef: `payment-${order.id}`,
    amountMinor: 1200, currency: 'USD', paidAt: new Date().toISOString() };
  assert.equal((await call(buyer, orderPath + '/reconcile', 'POST')).status, 200);
  assert.equal((await readOrder()).payment, 'awaiting-payment');
  const fulfill = hub.store.fulfillMarketplaceOrder.bind(hub.store);
  hub.store.fulfillMarketplaceOrder = async () => { throw new Error('local fulfillment interruption'); };
  const paidNotice = JSON.stringify({ eventId: 'paid', sessionRef });
  const settled = await Promise.all([receive(paidNotice), receive(paidNotice), receive(paidNotice)]);
  assert.deepEqual(settled.map(({ status }) => status), [204, 204, 204]);
  const paid = await until(readOrder, ({ payment }) => payment === 'paid');
  assert.deepEqual(paid.fulfillment, { state: 'pending' });
  hub.store.fulfillMarketplaceOrder = fulfill;
  const delivered = await until(readOrder, ({ fulfillment }) => fulfillment.state === 'fulfilled');
  assert.equal(delivered.fulfillment.state, 'fulfilled');
  assert.equal(observations, 4);
  assert.equal((await hub.store.recentAuditForTargets([order.id], 15)).filter(({ action }) => action === 'marketplace.order.fulfilled').length, 1);
  assert.equal((await call(buyer, orderPath + '/reconcile', 'POST')).status, 200);
  policy.paused = false;
  const entitled = MarketplaceCheckoutSchema.parse(await (await call(buyer, checkoutPath, 'POST', { ...input, requestId: randomUUID() })).json());
  assert.equal(entitled.state, 'entitled');
  assert.equal(sessions.size, 1);
});

test('the legacy pilot holds one order while the sandbox coverage pilot admits its two exact offers', async t => {
  const fixture = createIdentityFixture();
  const approval = { buyerTeamId: randomUUID(), sellerTeamId: randomUUID(), offerId: randomUUID(), revision: 1, amountMinor: 100 };
  const started = new Set<string>();
  const scope = 'fixture:bounded-pilot';
  const provider: MarketplaceCheckoutProvider = {
    scope,
    async start(order) {
      started.add(order.id);
      return { sessionRef: `session-${order.id}`, url: 'https://checkout.example.test/' + order.id };
    },
    async read() { assert.fail('Unexpected Stripe read'); },
    async verifyEvent() { return undefined; },
    async resolveEvent() { return undefined; },
  };
  const build = { version: null, commit: '0'.repeat(40), buildTime: new Date(0).toISOString() };
  const hub = await createKernel({ provider: 'fake', identity: defaultIdentityConfig(fixture), identityKeys: [fixture.jwk],
    store: { driver: 'memory' }, server: { port: 0 }, extensions: capabilitiesForRole({ build, marketplaceEnabled: true,
      marketplaceCheckout: provider, marketplaceCheckoutPolicy: { paused: false, pilot: approval } }, 'hub') });
  t.after(() => disposeKernel(hub));
  const monthlyBuyerTeamId = randomUUID();
  for (const [id, subject] of [[approval.buyerTeamId, 'buyer'], [approval.sellerTeamId, 'seller'], [monthlyBuyerTeamId, 'monthly-buyer']] as const) {
    const person = await hub.store.resolvePerson({ issuer: fixture.issuer, subject });
    assert.ok(person.ok);
    assert.ok((await hub.store.seedInstallationTeam({ id, name: subject, personId: person.value.person.id })).ok);
  }
  const platform = await hub.store.createMarketplacePlatform(approval.sellerTeamId, {
    slug: 'paid-release', title: 'Paid release', variant: 'shared-service',
  });
  assert.ok(platform.ok);
  assert.ok((await hub.store.saveMarketplaceOfferRevision({ id: approval.offerId, sellerTeamId: approval.sellerTeamId, revision: 1,
    offer: { kind: 'release', title: 'Paid release', available: true, price: { amountMinor: 100, currency: 'USD' }, maintenanceDays: 30,
      release: { platformId: platform.value.id, version: '1.0.0', descriptorDigest: 'a'.repeat(64) } } }, 'seller')).ok);

  const checkout = (teamId: string, subject: string, revision = 1) => fetch(
    `http://127.0.0.1:${hub.server.address.port}/api/v1/teams/${teamId}/marketplace/checkout`, {
      method: 'POST', headers: { authorization: 'Bearer ' + signToken(fixture, { scope: 'platfolio.user', subject }),
        'content-type': 'application/json' },
      body: JSON.stringify({ requestId: randomUUID(), offerId: approval.offerId, revision, purpose: 'purchase' }),
    });
  assert.equal((await checkout(approval.sellerTeamId, 'seller')).status, 503);
  assert.equal((await checkout(approval.buyerTeamId, 'buyer', 2)).status, 503);
  assert.equal(started.size, 0);
  const responses = await Promise.all([checkout(approval.buyerTeamId, 'buyer'), checkout(approval.buyerTeamId, 'buyer')]);
  const [first, repeated] = await Promise.all(responses.map(async response => {
    assert.equal(response.status, 200, await response.clone().text());
    return MarketplaceCheckoutSchema.parse(await response.json());
  }));
  assert.ok(first?.state === 'order');
  assert.deepEqual(repeated, first);
  assert.equal(started.size, 1);
  assert.ok((await hub.store.recordMarketplacePayment(approval.buyerTeamId, first.order.id, {
    orderId: first.order.id, sessionRef: `session-${first.order.id}`, status: 'expired',
  })).ok);
  assert.equal((await checkout(approval.buyerTeamId, 'buyer')).status, 503);
  assert.equal(started.size, 1);

  const oneTime = { offerId: randomUUID(), revision: 1, amountMinor: 100, buyerTeamId: approval.buyerTeamId };
  const monthly = { ...oneTime, offerId: randomUUID(), buyerTeamId: monthlyBuyerTeamId };
  const published = await hub.store.createMarketplacePlatform(approval.sellerTeamId, {
    slug: 'coverage-release', title: 'Coverage release', variant: 'shared-service',
  });
  assert.ok(published.ok);
  const terms = { kind: 'release' as const, title: 'Maintenance coverage', available: true, maintenanceDays: 30,
    price: { amountMinor: 100, currency: 'USD' },
    release: { platformId: published.value.id, version: '1.0.0', descriptorDigest: 'b'.repeat(64) } };
  for (const [offer, policyOffer] of [[terms, oneTime], [{ ...terms, coverageInterval: 'month' as const }, monthly]] as const) {
    assert.ok((await hub.store.saveMarketplaceOfferRevision({ id: policyOffer.offerId, sellerTeamId: approval.sellerTeamId,
      revision: policyOffer.revision, offer }, 'seller')).ok);
  }
  const coveragePilot = { kind: 'sandbox_coverage' as const, sellerTeamId: approval.sellerTeamId,
    oneTime: { ...oneTime, amountMinor: 99 }, monthly };
  const coverageCheckout = marketplaceCheckout(scoped, true, provider, undefined, undefined, undefined, { paused: false, coveragePilot });
  const buyCoverage = (offerId: string, teamId = approval.buyerTeamId, revision = 1, purpose: 'purchase' | 'renew-maintenance' = 'purchase') =>
    coverageCheckout.begin(hub.store, teamId, 'buyer', { requestId: randomUUID(), offerId, revision, purpose });
  assert.equal((await buyCoverage(oneTime.offerId)).status, 503, 'changed price');
  coveragePilot.oneTime = oneTime;
  assert.equal((await buyCoverage(oneTime.offerId, approval.sellerTeamId)).status, 503, 'wrong buyer');
  assert.equal((await buyCoverage(oneTime.offerId, approval.buyerTeamId, 2)).status, 503, 'wrong revision');
  assert.equal((await buyCoverage(approval.offerId)).status, 503, 'unapproved offer');
  assert.equal((await buyCoverage(monthly.offerId, approval.buyerTeamId)).status, 503, 'buyer scoped to the other offer');
  assert.equal((await buyCoverage(monthly.offerId, monthlyBuyerTeamId, 1, 'renew-maintenance')).status, 503, 'manual monthly renewal');
  assert.equal(started.size, 1);

  for (const offer of [oneTime, monthly]) {
    const response = await buyCoverage(offer.offerId, offer.buyerTeamId);
    assert.equal(response.status, 200, JSON.stringify(response.body));
    const result = MarketplaceCheckoutSchema.parse(response.body);
    assert.ok(result.state === 'order' && result.checkoutUrl);
    assert.equal(result.order.quote.id, offer.offerId);
    assert.ok((await hub.store.recordMarketplacePayment(offer.buyerTeamId, result.order.id, {
      orderId: result.order.id, sessionRef: `session-${result.order.id}`, status: 'expired',
    })).ok);
  }
  assert.equal(started.size, 3, 'both approved sandbox orders can start after the legacy pilot was used');

  const firstPartyRelease = { ...approval, kind: 'first_party_release' as const, buyerTeamId: monthlyBuyerTeamId,
    offerId: randomUUID() };
  const firstPartyQuote = { id: firstPartyRelease.offerId, sellerTeamId: firstPartyRelease.sellerTeamId,
    revision: 1, offer: { ...terms, releaseAccessOnly: true as const } };
  assert.ok((await hub.store.saveMarketplaceOfferRevision(firstPartyQuote, 'seller')).ok);
  const catalog = { kind: 'marketplace' as const, sellerTeamId: approval.sellerTeamId, priorityCredits: {
    projectId: 'platfolio', cutoverMonth: '2026-09', checkoutPilot: {
      buyerTeamId: monthlyBuyerTeamId, paidCreditQuantity: 2, startsAt: '2026-09-02T18:00:00Z', endsAt: '2026-09-02T18:30:00Z',
    },
  } };
  const guardedCatalog = marketplaceCheckout(scoped, true, provider, undefined, undefined, undefined, { paused: false, catalog });
  for (const [offerId, purpose] of [[firstPartyQuote.id, 'purchase'], [monthly.offerId, 'purchase'], [oneTime.offerId, 'renew-maintenance']] as const) {
    assert.equal((await guardedCatalog.begin(hub.store, monthlyBuyerTeamId, 'buyer', {
      requestId: randomUUID(), offerId, revision: 1, purpose,
    })).status, 503);
  }
  assert.equal(guardedCatalog.canStartQuote(monthlyBuyerTeamId, firstPartyQuote), false);
  assert.equal(started.size, 3, 'the subscription pilot blocks unrelated purchases before Stripe is called');

  const { cycleStart, cycleEnd } = developmentCycle(new Date());
  let at = new Date(Date.parse(cycleStart) - 1);
  const { buyerTeamId: _buyer, ...monthlyCoverageOffer } = monthly;
  const policy = { paused: false, catalog: { ...catalog, priorityCredits: { ...catalog.priorityCredits, checkoutPilot: {
    ...catalog.priorityCredits.checkoutPilot, startsAt: cycleStart, endsAt: cycleEnd, monthlyCoverageOffer,
  } } } };
  const subscriptions = marketplaceCheckout(scoped, true, provider, undefined, () => at, undefined, policy);
  const monthlyQuote = await hub.store.getMarketplaceOffer(monthly.offerId);
  assert.ok(monthlyQuote);
  const buyMonthly = (teamId = monthlyBuyerTeamId, offerId = monthly.offerId, revision = monthly.revision,
    purpose: 'purchase' | 'renew-maintenance' = 'purchase') => subscriptions.begin(hub.store, teamId, 'buyer',
    { requestId: randomUUID(), offerId, revision, purpose });
  assert.equal(subscriptions.canStartQuote(monthlyBuyerTeamId, monthlyQuote), false, 'before opening');
  assert.equal((await buyMonthly()).status, 503);
  at = new Date(cycleStart);
  assert.equal(subscriptions.canStartQuote(monthlyBuyerTeamId, monthlyQuote), true, 'opening is inclusive');
  assert.equal(subscriptions.canStartQuote(approval.buyerTeamId, monthlyQuote), false);
  assert.equal(subscriptions.canStartQuote(monthlyBuyerTeamId, { ...monthlyQuote,
    offer: { ...terms, coverageInterval: 'month', price: { ...terms.price, amountMinor: 99 } } }), false, 'changed price');
  assert.equal((await buyMonthly(approval.buyerTeamId)).status, 503, 'other buyer');
  assert.equal((await buyMonthly(monthlyBuyerTeamId, firstPartyQuote.id)).status, 503, 'one-time offer');
  assert.equal((await buyMonthly(monthlyBuyerTeamId, monthly.offerId, 2)).status, 503, 'other revision');
  assert.equal((await buyMonthly(monthlyBuyerTeamId, monthly.offerId, 1, 'renew-maintenance')).status, 503);
  policy.paused = true;
  assert.equal((await buyMonthly()).status, 503, 'pause takes precedence');
  policy.paused = false;
  assert.equal(started.size, 3);
  const monthlyResponse = await buyMonthly();
  assert.equal(monthlyResponse.status, 200, JSON.stringify(monthlyResponse.body));
  const monthlyResult = MarketplaceCheckoutSchema.parse(monthlyResponse.body);
  assert.ok(monthlyResult.state === 'order' && monthlyResult.checkoutUrl);
  assert.deepEqual((await buyMonthly()).body, monthlyResponse.body, 'retry reuses the same order');
  assert.equal(started.size, 4);
  at = new Date(cycleEnd);
  assert.equal(subscriptions.canStartQuote(monthlyBuyerTeamId, monthlyQuote), false, 'closing is exclusive');
  assert.equal((await buyMonthly()).status, 503, 'cannot reopen the link after closing');
  assert.ok((await hub.store.recordMarketplacePayment(monthlyBuyerTeamId, monthlyResult.order.id, {
    orderId: monthlyResult.order.id, sessionRef: `session-${monthlyResult.order.id}`, status: 'expired',
  })).ok);

  const firstPartyPolicy = { paused: true, firstPartyRelease };
  const checkoutRelease = marketplaceCheckout(scoped, true, provider, undefined, undefined, undefined, firstPartyPolicy);
  const buyRelease = (teamId = monthlyBuyerTeamId, revision = 1, offerId = firstPartyRelease.offerId) =>
    checkoutRelease.begin(hub.store, teamId, 'buyer', { requestId: randomUUID(), offerId, revision, purpose: 'purchase' });
  assert.equal((await buyRelease()).status, 503, 'paused');
  firstPartyPolicy.paused = false;
  assert.equal((await buyRelease(approval.buyerTeamId)).status, 503, 'wrong buyer');
  assert.equal((await buyRelease(monthlyBuyerTeamId, 2)).status, 503, 'wrong revision');
  assert.equal((await buyRelease(monthlyBuyerTeamId, 1, monthly.offerId)).status, 503, 'different offer');
  assert.equal(checkoutRelease.canStartQuote(monthlyBuyerTeamId, { ...firstPartyQuote, offer: terms }), false, 'coverage excluded');
  assert.equal(checkoutRelease.canStartQuote(monthlyBuyerTeamId, { ...firstPartyQuote,
    offer: { ...firstPartyQuote.offer, price: { ...terms.price, amountMinor: 99 } } }), false, 'wrong price');
  assert.equal(started.size, 4);
  const newOrder = await buyRelease();
  assert.equal(newOrder.status, 200, JSON.stringify(newOrder.body));
  const result = MarketplaceCheckoutSchema.parse(newOrder.body);
  assert.ok(result.state === 'order' && result.checkoutUrl);
  assert.notEqual(result.order.id, first.order.id);
  assert.deepEqual((await buyRelease()).body, newOrder.body, 'resume the same checkout');
  assert.equal(started.size, 5);
  assert.equal(await hub.store.reserveMarketplacePilotOrder(scope, first.order.id), true);
  assert.equal(await hub.store.reserveMarketplacePilotOrder(scope, result.order.id), false);
});
