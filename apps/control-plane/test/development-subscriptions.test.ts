import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import {
  createIdentityFixture, defaultIdentityConfig, developmentContributorCards, DevelopmentContributorCardSchema,
  DevelopmentProgramSchema, ProposalBallotSchema, ProposalRankingSchema, signToken, TeamDevelopmentSubscriptionSchema, type DevelopmentPrice,
} from '@platfolio/contracts';
import { createKernel, disposeKernel } from '@platfolio/kernel';
import { capabilitiesForRole } from '../src/routes.ts';
import { stripeCheckout, type StripeCheckoutConfig } from '../src/stripe-checkout.ts';
import { stripeDevelopment } from '../src/stripe-development.ts';

const plan = (count: number): DevelopmentPrice => ({
  stripePriceId: 'price_Fixture' + count,
  plan: { id: 'credits-' + count + '-v1', title: count + ' priority credits', currency: 'USD', amountMinor: 100 * count, monthlyCredits: count },
});
const tiers = [plan(10), plan(50)];

test('signed invoices fund one scoped cycle, while renewal changes, refunds and cancellation preserve other cycles', async (t) => {
  const fixture = createIdentityFixture();
  const teamId = randomUUID();
  const config: StripeCheckoutConfig = {
    account: 'acct_Fixture', mode: 'sandbox', apiKey: 'sk_test_Fixture', webhookSecret: 'whsec_Fixture',
    siteOrigin: 'http://127.0.0.1:4321', development: { projectId: 'platfolio', prices: tiers, testClockTeamId: teamId },
  };
  const scope = 'stripe:sandbox:' + config.account;
  let current = new Date('2027-01-13T00:00:00.000Z');
  const clock = () => current.getTime();
  const instant = (value: string) => Date.parse(value) / 1000;
  const feb = '2027-02-01T00:00:00.000Z';
  const mar = '2027-03-01T00:00:00.000Z';
  const apr = '2027-04-01T00:00:00.000Z';
  const requestId = randomUUID();
  const meta = { platfolio_development: requestId, platfolio_scope: scope };
  let builds = 0;
  let checkoutCompleted = false;
  let lostCheckoutResponse = true;
  let cancel = false;
  let processorPrice = tiers[0]!;
  let processorStatus = 'active';
  let frozenTime: number | undefined;
  let clockStatus = 'ready';
  let clockReads = 0;
  const invoiceData = new Map<string, { price: DevelopmentPrice; start: string; end: string; paid: boolean; refunded: boolean }>();
  const stripePrice = (price: DevelopmentPrice) => ({
    id: price.stripePriceId, active: true, livemode: false, currency: 'usd', unit_amount: price.plan.amountMinor,
    billing_scheme: 'per_unit', recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' },
  });
  const session = () => ({
    id: 'cs_test_Fixture', object: 'checkout.session', livemode: false, client_reference_id: requestId, metadata: meta,
    status: checkoutCompleted ? 'complete' : 'open', mode: 'subscription', payment_status: 'no_payment_required',
    subscription: checkoutCompleted ? 'sub_Fixture' : null, url: 'https://checkout.stripe.com/c/pay/cs_test_Fixture',
  });
  const subscription = () => ({
    id: 'sub_Fixture', livemode: false, metadata: meta, status: processorStatus, cancel_at_period_end: cancel,
    items: { has_more: false, data: [{ id: 'si_Fixture', quantity: 1,
      current_period_end: instant(clock() < Date.parse(mar) ? mar : apr), price: stripePrice(processorPrice) }] },
  });
  const api: typeof fetch = async (value, init) => {
    const url = new URL(String(value));
    const form = init?.body instanceof URLSearchParams ? init.body : undefined;
    if (url.pathname === '/v1/account') return Response.json({ id: config.account });
    if (url.pathname.startsWith('/v1/prices/')) {
      const selected = tiers.find(({ stripePriceId }) => url.pathname.endsWith('/' + stripePriceId));
      assert.ok(selected);
      return Response.json(stripePrice(selected));
    }
    if (url.pathname === '/v1/checkout/sessions' && form) {
      assert.equal(new Headers(init?.headers).get('idempotency-key'), 'platfolio-development-' + requestId);
      assert.equal(form.get('subscription_data[billing_cycle_anchor]'), String(instant(feb)));
      assert.equal(form.get('subscription_data[proration_behavior]'), 'none');
      assert.equal(form.get('line_items[0][price]'), tiers[0]?.stripePriceId);
      assert.equal(new URL(form.get('success_url')!).pathname, '/dashboard/development/' + teamId);
      builds = 1;
      if (lostCheckoutResponse) { lostCheckoutResponse = false; throw new Error('Lost response after creating the session'); }
      return Response.json(session());
    }
    if (url.pathname === '/v1/checkout/sessions/cs_test_Fixture') return Response.json(session());
    if (url.pathname === '/v1/checkout/sessions') return Response.json({ has_more: false, data: [] });
    if (url.pathname === '/v1/subscriptions/sub_Fixture') {
      if (url.searchParams.get('expand[]') === 'test_clock') {
        clockReads++;
        return Response.json({ ...subscription(), test_clock: frozenTime === undefined ? null : {
          id: 'clock_Fixture', object: 'test_helpers.test_clock', livemode: false, frozen_time: frozenTime, status: clockStatus,
        } });
      }
      if (form) {
        assert.equal(form.get('proration_behavior'), 'none');
        cancel = form.get('cancel_at_period_end') === 'true';
        if (!cancel) {
          const selected = tiers.find((tier) => tier.stripePriceId === form.get('items[0][price]'));
          assert.ok(selected);
          processorPrice = selected;
        }
      }
      return Response.json(subscription());
    }
    if (url.pathname.startsWith('/v1/invoices/in_')) {
      const suffix = url.pathname.split('in_').at(-1)!;
      const row = invoiceData.get(suffix)!;
      return Response.json({
        id: 'in_' + suffix, livemode: false, status: row.paid ? 'paid' : 'open', currency: 'usd',
        total: row.price.plan.amountMinor, amount_paid: row.paid ? row.price.plan.amountMinor : 0,
        parent: { subscription_details: { subscription: 'sub_Fixture', metadata: meta } },
        lines: { has_more: false, data: [{ quantity: 1, amount: row.price.plan.amountMinor,
          period: { start: instant(row.start), end: instant(row.end) },
          parent: { subscription_item_details: { proration: false } },
          pricing: { price_details: { price: row.price.stripePriceId } },
        }] },
      });
    }
    if (url.pathname === '/v1/invoice_payments') {
      const invoiceRef = url.searchParams.get('invoice');
      const suffix = invoiceRef?.slice(3) ?? url.searchParams.get('payment[payment_intent]')?.slice(3);
      const row = invoiceData.get(suffix ?? '');
      assert.ok(row?.paid);
      return Response.json({ has_more: false, data: [{ invoice: 'in_' + suffix, livemode: false, status: 'paid',
        currency: 'usd', amount_paid: row.price.plan.amountMinor, payment: { type: 'payment_intent', payment_intent: 'pi_' + suffix } }] });
    }
    if (url.pathname.startsWith('/v1/payment_intents/pi_')) {
      const suffix = url.pathname.split('pi_').at(-1)!;
      const row = invoiceData.get(suffix)!;
      const amount = row.price.plan.amountMinor;
      return Response.json({ id: 'pi_' + suffix, livemode: false, status: 'succeeded', amount_received: amount, currency: 'usd',
        latest_charge: { id: 'ch_' + suffix, livemode: false, paid: true, captured: true, status: 'succeeded',
          currency: 'usd', amount_captured: amount, payment_intent: 'pi_' + suffix },
      });
    }
    if (url.pathname === '/v1/refunds') {
      const charge = url.searchParams.get('charge')!;
      const row = invoiceData.get(charge.slice(3))!;
      return Response.json({ has_more: false, data: row.refunded ? [{
        charge, status: 'succeeded', amount: row.price.plan.amountMinor, currency: 'usd',
      }] : [] });
    }
    throw new Error('Unexpected test processor path ' + url.pathname);
  };
  const hub = await createKernel({ provider: 'fake', identity: defaultIdentityConfig(fixture), identityKeys: [fixture.jwk],
    store: { driver: 'memory' }, server: { port: 0 }, extensions: capabilitiesForRole({
      build: { version: null, commit: '0'.repeat(40), buildTime: new Date(0).toISOString() },
      now: () => current, marketplaceEnabled: true, marketplaceCheckout: stripeCheckout(config, api, clock),
      developmentSubscriptions: stripeDevelopment(config, api, clock),
      support: { role: 'hub', id: 'platfolio', title: 'Platfolio', team: 'dev-team', hubOrigin: config.siteOrigin,
        hubApiOrigin: config.siteOrigin, intakeOrigin: config.siteOrigin, allowedOrigins: [config.siteOrigin], publisherDigest: '0'.repeat(64) },
    }, 'hub') });
  t.after(() => disposeKernel(hub));
  async function actor(subject: string, role?: 'member' | 'owner') {
    const person = await hub.store.resolvePerson({ issuer: fixture.issuer, subject });
    assert.ok(person.ok);
    if (role === 'owner') assert.ok((await hub.store.seedInstallationTeam({ id: teamId, name: 'dev-team', personId: person.value.person.id })).ok);
    if (role === 'member') assert.ok((await hub.store.putTeamMember({ teamId, personId: person.value.person.id, role })).ok);
    return signToken(fixture, { subject, scope: 'platfolio.user' });
  }
  const owner = await actor('owner', 'owner');
  const member = await actor('member', 'member');
  const outsider = await actor('outsider');
  const base = `http://127.0.0.1:${hub.server.address.port}/api/v1`;
  const program = '/marketplace/development';
  const path = '/teams/' + teamId + program;
  const call = (token: string, route: string, method = 'GET', body?: object) => fetch(base + route, {
    method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const listen = (type: string, object: object, eventId: string, signed = true) => {
    const body = JSON.stringify({ id: 'evt_' + eventId, object: 'event', type, livemode: false, data: { object } });
    const epoch = String(Math.floor(clock() / 1000));
    const digest = createHmac('sha256', config.webhookSecret).update(epoch + '.' + body).digest('hex');
    return fetch(base + '/marketplace/payment-webhook', { method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': 't=' + epoch + ',v1=' + (signed ? digest : '0'.repeat(64)) }, body });
  };
  const state = async () => {
    const response = await call(owner, path);
    assert.equal(response.status, 200, await response.clone().text());
    return TeamDevelopmentSubscriptionSchema.parse(await response.json());
  };
  async function until<T>(read: () => Promise<T>, matches: (value: T) => boolean) {
    for (let attempt = 0; attempt < 70; attempt++) {
      const value = await read();
      if (matches(value)) return value;
      await wait(50);
    }
    assert.fail('Development subscription state did not settle');
  }

  assert.equal((await call('', program)).status, 401);
  assert.equal(DevelopmentProgramSchema.parse(await (await call(member, program)).json()).personalCredits, 1);
  assert.equal(DevelopmentProgramSchema.parse(await (await call(outsider, program)).json()).personalCredits, 1);
  assert.equal((await call(member, path)).status, 403);
  assert.equal((await call(outsider, path)).status, 404);
  const selection = { requestId, planId: tiers[0]!.plan.id };
  assert.equal((await call(member, path, 'POST', selection)).status, 403);
  assert.equal((await call(owner, path, 'POST', selection)).status, 503);
  const started = await call(owner, path, 'POST', selection);
  assert.equal(started.status, 200, await started.clone().text());
  assert.ok(TeamDevelopmentSubscriptionSchema.parse(await started.json()).checkoutUrl);
  assert.equal(builds, 1);

  checkoutCompleted = true;
  assert.equal((await listen('checkout.session.completed', { id: 'cs_test_Fixture' }, 'Checkout')).status, 204);
  await until(state, (record) => record.status === 'scheduled');
  assert.equal((await state()).paidCapacity, 0);
  frozenTime = instant('2027-02-01T01:00:00.000Z');
  invoiceData.set('February', { price: tiers[0]!, start: feb, end: mar, paid: true, refunded: false });
  const event = () => listen('invoice.paid', { id: 'in_February' }, 'February');
  assert.equal((await listen('invoice.paid', { id: 'in_February' }, 'Unsigned', false)).status, 401);
  assert.equal((await state()).paidCapacity, 0);
  assert.deepEqual((await Promise.all([event(), event(), event()])).map(({ status }) => status), [204, 204, 204]);
  await until(state, (record) => record.paidCapacity === 10);
  assert.equal((await hub.store.getDevelopmentPeriod(teamId, 'platfolio', feb))?.invoiceRef, 'in_February');

  const proposalId = randomUUID();
  await hub.store.saveSupportProposal('platfolio', {
    id: proposalId, title: 'Rehearse a proposal vote', summary: 'Use the paid sandbox invoice.',
    status: 'proposed', publishedAt: current.toISOString(),
  });
  const teamVotes = '/teams/' + teamId + '/support/votes';
  const jan = '2027-01-01T00:00:00.000Z';
  const readsBeforeDenied = clockReads;
  assert.equal((await call(member, teamVotes)).status, 403);
  assert.equal((await call(outsider, teamVotes)).status, 404);
  assert.equal(clockReads, readsBeforeDenied);
  const personal = ProposalBallotSchema.parse(await (await call(owner, '/support/votes')).json());
  assert.equal(personal.cycleStart, jan);
  const otherTeamId = randomUUID();
  const person = await hub.store.resolvePerson({ issuer: fixture.issuer, subject: 'owner' });
  assert.ok(person.ok);
  assert.ok((await hub.store.seedInstallationTeam({ id: otherTeamId, name: 'other-team', personId: person.value.person.id })).ok);
  assert.equal(ProposalBallotSchema.parse(await (await call(owner, '/teams/' + otherTeamId + '/support/votes')).json()).cycleStart, jan);
  assert.equal(clockReads, readsBeforeDenied);
  const simulatedBallot = ProposalBallotSchema.parse(await (await call(owner, teamVotes)).json());
  assert.equal(simulatedBallot.cycleStart, feb);
  assert.equal(simulatedBallot.available, 10);
  const vote = { cycleStart: feb, revision: simulatedBallot.revision, allocations: [{ proposalId, credits: 10 }] };
  clockStatus = 'advancing';
  assert.equal((await call(owner, teamVotes, 'PUT', vote)).status, 503);
  clockStatus = 'ready';
  assert.equal((await call(owner, teamVotes, 'PUT', { ...vote, cycleStart: jan })).status, 409);
  assert.equal(ProposalBallotSchema.parse(await (await call(owner, teamVotes, 'PUT', vote)).json()).available, 0);
  assert.equal((await state()).allocatedCredits, 10);
  assert.equal(await hub.store.getDevelopmentAllocatedCredits(scope, 'in_February'), 10);
  const ranking = ProposalRankingSchema.parse(await (await call('', '/support/ranking')).json());
  assert.equal(ranking.cycleStart, jan);
  assert.equal(ranking.proposals[0]?.credits, 0);
  assert.equal(ProposalBallotSchema.parse(await (await call(owner, teamVotes, 'PUT', { ...vote, revision: 1, allocations: [] })).json()).available, 10);
  current = new Date('2027-02-01T01:00:00.000Z');
  frozenTime = undefined;

  const profile = { description: 'A staging test studio' };
  const preview = await call(owner, path + '/contributor', 'PUT', { action: 'preview', profile });
  assert.equal(DevelopmentContributorCardSchema.parse((await preview.json() as { card: unknown }).card).level, 5);
  const cards = async () => DevelopmentContributorCardSchema.array().parse(await (await call('', program + '/contributors')).json());
  assert.deepEqual(await cards(), []);
  assert.equal((await call(member, path + '/contributor', 'PUT', { action: 'publish', profile })).status, 403);
  assert.equal((await call(owner, path + '/contributor', 'PUT', { action: 'publish', profile })).status, 200);
  assert.equal((await cards())[0]?.name, 'dev-team');
  const cardBeforeSpending = await cards();
  assert.ok((await hub.store.putDevelopmentAllocation(teamId, 'platfolio', current.toISOString(),
    { id: randomUUID(), credits: 3, state: 'active' })).ok);
  assert.equal((await state()).availableCredits, 7);
  assert.equal((await state()).allocatedCredits, 3);
  assert.deepEqual(await cards(), cardBeforeSpending);

  const changed = await call(owner, path, 'PATCH', { action: 'change-plan', planId: tiers[1]!.plan.id });
  assert.equal(changed.status, 200, await changed.clone().text());
  assert.equal((await state()).paidCapacity, 10);
  assert.equal((await state()).nextPlan?.monthlyCredits, 50);

  current = new Date('2027-03-01T01:00:00.000Z');
  processorStatus = 'past_due';
  invoiceData.set('March', { price: tiers[1]!, start: mar, end: apr, paid: false, refunded: false });
  assert.equal((await listen('invoice.payment_failed', { id: 'in_March' }, 'Failed')).status, 204);
  await until(state, (record) => record.status === 'past-due');
  assert.equal((await state()).availableCredits, 0);
  assert.deepEqual(await cards(), []);
  processorStatus = 'active';
  invoiceData.get('March')!.paid = true;
  assert.equal((await listen('invoice.paid', { id: 'in_March' }, 'March')).status, 204);
  await until(state, (record) => record.paidCapacity === 50);

  assert.equal((await call(owner, path, 'PATCH', { action: 'cancel-renewal' })).status, 200);
  assert.equal((await state()).renews, false);
  assert.equal((await state()).paidCapacity, 50);
  invoiceData.get('March')!.refunded = true;
  assert.equal((await listen('charge.refunded', { id: 'ch_March', payment_intent: 'pi_March' }, 'Refund')).status, 204);
  await until(state, (record) => record.paidCapacity === 0);
  assert.equal((await hub.store.getDevelopmentPeriod(teamId, 'platfolio', feb))?.payment, 'paid');
  assert.deepEqual(await cards(), []);
  assert.equal(DevelopmentProgramSchema.parse(await (await call(owner, program)).json()).personalCredits, 1);
  assert.equal((await call(owner, path + '/contributor', 'PUT', { action: 'withdraw', profile })).status, 200);
  assert.equal((await state()).optedIn, false);
});

test('contributor ranking uses all five levels and equal credit capacities share a level', () => {
  const entries = [10, 20, 30, 50, 40, 50].map((credits, index) => ({
    teamId: String(index), name: 'team-' + index, credits, profile: { description: '' },
  }));
  const cards = developmentContributorCards(entries);
  assert.deepEqual(cards.map(({ card }) => card.level), [5, 5, 4, 3, 2, 1]);
  assert.deepEqual(cards.map(({ card }) => card.name), ['team-3', 'team-5', 'team-4', 'team-2', 'team-1', 'team-0']);
  assert.equal(cards.some(({ card }) => 'credits' in card), false);
});
