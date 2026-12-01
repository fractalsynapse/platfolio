import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createIdentityFixture, defaultIdentityConfig, MarketplaceCheckoutSchema, MarketplaceOrderSchema, signToken,
  type MarketplaceCheckoutProvider, type MarketplacePaymentObservation } from '@platfolio/contracts';
import { createKernel, disposeKernel } from '@platfolio/kernel';
import { capabilitiesForRole } from '../src/routes.ts';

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
  const hub = await createKernel({ provider: 'fake', identity: defaultIdentityConfig(fixture), identityKeys: [fixture.jwk],
    store: { driver: 'memory' }, server: { port: 0 }, extensions: capabilitiesForRole({ build, marketplaceEnabled: true, marketplaceCheckout: provider }, 'hub') });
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
  const input = { requestId: randomUUID(), offerId, revision: 1, purpose: 'purchase' };
  assert.equal((await call(seller, checkoutPath, 'POST', input)).status, 404);
  assert.equal((await call(buyer, checkoutPath, 'POST', { ...input, amountMinor: 1 })).status, 400);
  assert.equal((await call(buyer, checkoutPath, 'POST', input)).status, 503);
  const retry = await Promise.all([call(buyer, checkoutPath, 'POST', input),
    call(buyer, checkoutPath, 'POST', { ...input, requestId: randomUUID() })]);
  const parsed = await Promise.all(retry.map(async (response) => {
    assert.equal(response.status, 200, await response.clone().text());
    return MarketplaceCheckoutSchema.parse(await response.json());
  }));
  const checkout = parsed[0];
  assert.ok(checkout?.state === 'order' && parsed[1]?.state === 'order');
  const { order } = checkout;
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
  const fulfill = hub.store.fulfillMarketplaceOrder.bind(hub.store);
  hub.store.fulfillMarketplaceOrder = async () => { throw new Error('local fulfillment interruption'); };
  const paidNotice = JSON.stringify({ eventId: 'paid', sessionRef });
  const settled = await Promise.all([receive(paidNotice), receive(paidNotice), receive(paidNotice)]);
  assert.deepEqual(settled.map(({ status }) => status), [204, 204, 204]);
  const pending = await until(readOrder, ({ payment }) => payment === 'paid');
  assert.deepEqual(pending.fulfillment, { state: 'pending' });
  hub.store.fulfillMarketplaceOrder = fulfill;
  const delivered = await until(readOrder, ({ fulfillment }) => fulfillment.state === 'fulfilled');
  assert.equal(delivered.fulfillment.state, 'fulfilled');
  assert.equal(observations, 3);
  assert.equal((await hub.store.recentAuditForTargets([order.id], 15)).filter(({ action }) => action === 'marketplace.order.fulfilled').length, 1);
  const entitled = MarketplaceCheckoutSchema.parse(await (await call(buyer, checkoutPath, 'POST', { ...input, requestId: randomUUID() })).json());
  assert.equal(entitled.state, 'entitled');
  assert.equal(sessions.size, 1);
});
