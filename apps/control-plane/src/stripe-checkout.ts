import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { type MarketplaceCheckoutProvider, monthlyCoverage, type MarketplaceOrder, type MarketplacePaymentTarget } from '@platfolio/contracts';
import { CatalogCheckoutSchema, ConnectCheckoutPilotSchema, CoverageCheckoutPilotSchema, DevelopmentBillingConfigSchema,
  FirstPartyReleaseCheckoutSchema, ReleaseCheckoutPilotSchema,
  type DevelopmentBillingConfig } from '@platfolio/deployments/hosting/hub-billing-config';
import { workspacePaths } from './provider-return-paths.ts';
import type { MarketplaceCheckoutPolicy } from './marketplace-checkout-policy.ts';
import { stripeRef } from './stripe-invoice-payment.ts';
import { stripeCatalog } from './stripe-catalog.ts';

const checkoutEvents = [
  'checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed',
  'checkout.session.expired', 'charge.refunded', 'refund.created', 'refund.updated', 'refund.failed',
] as const;
export const stripeEvents = [...checkoutEvents,
  'invoice.paid', 'invoice.payment_failed', 'customer.subscription.updated', 'customer.subscription.deleted',
] as const;
export const stripeConnectEvents = [...checkoutEvents, 'charge.dispute.created', 'charge.dispute.updated',
  'charge.dispute.closed', 'charge.dispute.funds_withdrawn', 'charge.dispute.funds_reinstated'] as const;
const supported = new Set<string>(stripeEvents);
const connectedEvents = new Set<string>(stripeConnectEvents);
const apiVersion = '2025-09-30.clover';
const restartWindowMs = 23 * 60 * 60_000;

const team = z.string().regex(/^[\w-]{1,128}$/);
function developmentConfig(env: NodeJS.ProcessEnv): DevelopmentBillingConfig | undefined {
  const value = env.PLATFOLIO_DEVELOPMENT_SUBSCRIPTIONS;
  if (!value) return;
  try {
    const config = DevelopmentBillingConfigSchema.parse(JSON.parse(value));
    if (new Set(config.prices.map((p) => p.plan.id)).size === config.prices.length &&
        new Set(config.prices.map((p) => p.stripePriceId)).size === config.prices.length) return config;
  } catch { /* Report configuration without echoing its value. */ }
  throw new Error('Set valid, distinct development plan versions and Stripe monthly prices.');
}

export interface StripeCheckoutConfig {
  account: string;
  mode: 'sandbox' | 'live';
  apiKey: string;
  webhookSecret: string;
  siteOrigin: string;
  checkout?: MarketplaceCheckoutPolicy;
  development?: DevelopmentBillingConfig;
  connect?: { teamId: string; account: string; supportUrl: string; webhookSecret: string };
}

export function stripeCheckoutConfig(env: NodeJS.ProcessEnv, siteOrigin?: string): StripeCheckoutConfig | undefined {
  const mode = env.PLATFOLIO_STRIPE_MODE;
  const account = env.PLATFOLIO_STRIPE_ACCOUNT;
  const apiKey = env.PLATFOLIO_STRIPE_KEY;
  const webhookSecret = env.PLATFOLIO_STRIPE_WEBHOOK_SECRET;
  const checkoutSetting = env.PLATFOLIO_STRIPE_CHECKOUT || undefined;
  const checkoutApproval = env.PLATFOLIO_STRIPE_RELEASE_PILOT;
  if (env.PLATFOLIO_STRIPE_CONNECT_PILOT && mode !== 'sandbox') throw new Error('Connect pilot requires Stripe sandbox mode.');
  if (mode === 'off' || (!mode && !account && !apiKey && !webhookSecret)) return;
  if ((mode !== 'sandbox' && mode !== 'live') || !account || !/^acct_[A-Za-z0-9]+$/.test(account) ||
      !apiKey || !(mode === 'live' ? /^(rk|rkcs)_live_[A-Za-z0-9]+$/ : /^(sk|rk|rkcs)_test_[A-Za-z0-9]+$/).test(apiKey) ||
      !webhookSecret || !/^whsec_[A-Za-z0-9]+$/.test(webhookSecret) || !siteOrigin) {
    throw new Error('Stripe requires a mode-matched key, account, webhook signing secret, and browser origin. Live mode requires a restricted key.');
  }
  if (checkoutSetting && checkoutSetting !== 'open' && checkoutSetting !== 'paused') {
    throw new Error('Set Stripe checkout to open or paused.');
  }
  const approved = checkoutApproval ? (() => {
    try {
      const approval: unknown = JSON.parse(checkoutApproval);
      const release = ReleaseCheckoutPilotSchema.safeParse(approval);
      if (release.success) return { pilot: release.data };
      const firstPartyRelease = FirstPartyReleaseCheckoutSchema.safeParse(approval);
      if (firstPartyRelease.success && firstPartyRelease.data.sellerTeamId === env.PLATFOLIO_MARKETPLACE_PUBLISHER_TEAM) {
        return { firstPartyRelease: firstPartyRelease.data };
      }
      const catalog = CatalogCheckoutSchema.safeParse(approval);
      if (catalog.success && catalog.data.sellerTeamId === env.PLATFOLIO_MARKETPLACE_PUBLISHER_TEAM) return { catalog: catalog.data };
      if (mode === 'sandbox') {
        const coverage = CoverageCheckoutPilotSchema.safeParse(approval);
        if (coverage.success) return { coveragePilot: coverage.data };
        const connected = ConnectCheckoutPilotSchema.safeParse(approval);
        if (connected.success) return { connectPilot: connected.data };
      }
    } catch { /* Keep configuration values out of errors. */ }
    throw new Error('Set a valid Stripe release pilot, first-party release for the configured publisher, sandbox coverage pilot, or sandbox Connect pilot with an exact offer and price.');
  })() : undefined;
  if (mode === 'live' && checkoutSetting === 'open' && !approved?.pilot && !approved?.firstPartyRelease && !approved?.catalog) {
    throw new Error('Opening live Stripe checkout requires an approved release pilot or marketplace catalog.');
  }
  const checkout: MarketplaceCheckoutPolicy = {
    paused: (checkoutSetting ?? (mode === 'live' || approved?.catalog || approved?.firstPartyRelease || approved?.coveragePilot || approved?.connectPilot
      ? 'paused' : 'open')) === 'paused',
    ...approved,
  };
  const origin = new URL(siteOrigin);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  if (origin.origin !== siteOrigin || (origin.protocol !== 'https:' && !(mode === 'sandbox' && loopback && origin.protocol === 'http:')) ||
      (mode === 'live' && loopback)) throw new Error('Use an HTTPS hub browser origin, or loopback HTTP for a Stripe sandbox.');
  const legacyDevelopment = developmentConfig(env);
  const priorityCredits = checkout.catalog?.priorityCredits;
  if (legacyDevelopment && (mode !== 'sandbox' || (priorityCredits && legacyDevelopment.projectId !== priorityCredits.projectId))) {
    throw new Error('Sandbox billing history must match the configured priority-credit project.');
  }
  const development = legacyDevelopment ?? (priorityCredits ? { projectId: priorityCredits.projectId, prices: [] } : undefined);
  const connect = env.PLATFOLIO_STRIPE_CONNECT_PILOT ? (() => {
    try {
      const pilot = z.object({ teamId: team,
        account: z.string().regex(/^acct_[A-Za-z0-9]+$/), supportUrl: z.string().url() }).strict()
        .parse(JSON.parse(env.PLATFOLIO_STRIPE_CONNECT_PILOT ?? ''));
      const link = new URL(pilot.supportUrl);
      const secret = env.PLATFOLIO_STRIPE_CONNECT_WEBHOOK_SECRET;
      if (mode === 'sandbox' && pilot.account !== account && link.protocol === 'https:' && !link.username && !link.password &&
          secret && /^whsec_[A-Za-z0-9]+$/.test(secret) && (loopback || secret !== webhookSecret)) return { ...pilot, webhookSecret: secret };
    } catch { /* Keep configuration values out of errors. */ }
    throw new Error('Connect requires one approved sandbox seller, HTTPS support URL, and a separate webhook secret.');
  })() : undefined;
  if (checkout.connectPilot && checkout.connectPilot.sellerTeamId !== connect?.teamId) {
    throw new Error('The sandbox Connect checkout pilot requires the configured Connect seller.');
  }
  return { account, mode, apiKey, webhookSecret, siteOrigin, checkout, ...(development ? { development } : {}), ...(connect ? { connect } : {}) };
}

const reference = {
  session: /^cs_(test|live)_[A-Za-z0-9]+$/,
  payment: /^pi_[A-Za-z0-9]+$/,
  invoice: /^in_[A-Za-z0-9]+$/,
  subscription: /^sub_[A-Za-z0-9]+$/,
};
const metadata = z.object({ platfolio_order: z.uuid(), platfolio_buyer: z.string().min(1), platfolio_offer: z.uuid(),
  platfolio_revision: z.string(), platfolio_scope: z.string() });
const sessionSchema = z.object({
  id: z.string().regex(reference.session), object: z.literal('checkout.session'), livemode: z.boolean(),
  url: z.url().nullish(), client_reference_id: z.string().nullish(), metadata: z.record(z.string(), z.string()).nullish(),
  mode: z.string(), status: z.enum(['open', 'complete', 'expired']),
  payment_status: z.enum(['paid', 'unpaid', 'no_payment_required']),
  amount_subtotal: z.number().nullish(), amount_total: z.number().nullish(), currency: z.string().nullish(),
  total_details: z.object({ amount_discount: z.number(), amount_tax: z.number(), amount_shipping: z.number().nullish() }).nullish(),
  payment_intent: z.union([z.string(), z.object({ id: z.string().regex(reference.payment), livemode: z.boolean(), status: z.string(),
    amount_received: z.number(), currency: z.string(), capture_method: z.string(), application_fee_amount: z.number().nullish(),
    latest_charge: z.object({ id: z.string().regex(/^ch_[A-Za-z0-9]+$/), livemode: z.boolean(), paid: z.boolean(), captured: z.boolean(),
      status: z.string(), amount_captured: z.number(), currency: z.string(), created: z.number().int().positive(),
      payment_intent: z.string() }).nullish(),
  })]).nullish(),
  line_items: z.object({ has_more: z.boolean(), data: z.array(z.object({ quantity: z.number(), amount_total: z.number(),
    currency: z.string(), price: z.object({ unit_amount: z.number(), currency: z.string(), type: z.enum(['one_time', 'recurring']) }) })) }).optional(),
});
type StripeSession = z.infer<typeof sessionSchema>;
const sessionList = z.object({ data: z.array(z.unknown()), has_more: z.boolean() });
const eventSchema = z.object({ id: z.string().regex(/^evt_[A-Za-z0-9]+$/), object: z.literal('event'), type: z.string(), livemode: z.boolean(),
  account: z.string().optional(), data: z.object({ object: z.object({ id: z.string(), payment_intent: z.string().nullish() }) }) });

export function stripeConnection(config: StripeCheckoutConfig, fetchImpl: typeof fetch = fetch, account?: string) {
  let accountCheck: Promise<void> | undefined;

  async function request(path: string, body?: URLSearchParams | object, idempotency?: string): Promise<unknown> {
    const response = await fetchImpl('https://api.stripe.com/' + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(12_000),
      headers: { authorization: 'Bearer ' + config.apiKey, 'stripe-version': path.startsWith('v2/') ? '2026-11-18.endive' : apiVersion,
        ...(account ? { 'stripe-account': account } : {}),
        ...(body ? { 'content-type': body instanceof URLSearchParams ? 'application/x-www-form-urlencoded' : 'application/json' } : {}),
        ...(idempotency ? { 'idempotency-key': idempotency } : {}) },
      ...(body ? { body: body instanceof URLSearchParams ? body : JSON.stringify(body) } : {}),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Stripe API request failed with HTTP ${response.status}`);
    }
    return response.json();
  }
  const call = (path: string, body?: URLSearchParams, idempotency?: string) => request('v1/' + path, body, idempotency);
  const core = (path: string, body?: object, idempotency?: string) => request('v2/core/' + path, body, idempotency);

  async function verifyAccount() {
    accountCheck ??= call('account').then((raw) => {
      if (z.object({ id: z.string() }).parse(raw).id !== config.account) throw new Error('Stripe key belongs to a different account.');
    }).catch((error: unknown) => { accountCheck = undefined; throw error; });
    await accountCheck;
  }

  return { call, core, verifyAccount };
}

export const stripeTestClockSchema = z.object({
  id: stripeRef('clock'), object: z.literal('test_helpers.test_clock'), livemode: z.literal(false),
  frozen_time: z.number().int().min(1).max(253402300799), status: z.literal('ready'),
});

export async function verifySandboxClockCustomer(customerId: string, call: ReturnType<typeof stripeConnection>['call']) {
  const customer = z.object({ id: z.literal(customerId), livemode: z.literal(false), test_clock: stripeRef('clock') })
    .parse(await call('customers/' + customerId));
  const testClock = stripeTestClockSchema.parse(await call('test_helpers/test_clocks/' + customer.test_clock));
  if (testClock.id !== customer.test_clock) throw new Error('The reviewed sandbox test clock changed.');
  return customer.id;
}

async function createCoverageClockCustomer(order: MarketplaceOrder, call: ReturnType<typeof stripeConnection>['call']) {
  const frozenTime = Math.floor(Date.parse(order.createdAt) / 1000);
  const name = 'Platfolio coverage ' + order.id;
  const testClock = stripeTestClockSchema.parse(await call('test_helpers/test_clocks', new URLSearchParams({
    frozen_time: String(frozenTime), name,
  }), 'platfolio-coverage-clock-' + order.id));
  if (testClock.frozen_time !== frozenTime) throw new Error('Stripe returned a different coverage clock time.');
  const customer = z.object({ id: stripeRef('cus'), livemode: z.literal(false), test_clock: z.literal(testClock.id) })
    .parse(await call('customers', new URLSearchParams({
      name, test_clock: testClock.id, 'metadata[platfolio_order]': order.id,
    }), 'platfolio-coverage-customer-' + order.id));
  return customer.id;
}

export function stripeCheckout(config: StripeCheckoutConfig, fetchImpl: typeof fetch = fetch, clock: () => number = Date.now,
  connectedAccount?: string): MarketplaceCheckoutProvider {
  const live = config.mode === 'live';
  const scope = `stripe:${config.mode}:${config.account}` + (connectedAccount ? `:${connectedAccount}` : '');
  const prefix = live ? 'cs_live_' : 'cs_test_';
  const { call } = stripeConnection(config, fetchImpl, connectedAccount);
  const { verifyAccount } = stripeConnection(config, fetchImpl);
  const catalog = config.checkout?.catalog && !connectedAccount ? stripeCatalog(call, live) : undefined;

  function target(session: StripeSession): MarketplacePaymentTarget | undefined {
    const parsed = metadata.safeParse(session.metadata);
    const meta = parsed.success ? parsed.data : undefined;
    if (!meta || meta.platfolio_scope !== scope || session.client_reference_id !== meta.platfolio_order ||
        session.livemode !== live || !session.id.startsWith(prefix)) return;
    return { buyerTeamId: meta.platfolio_buyer, orderId: meta.platfolio_order, sessionRef: session.id };
  }

  function requireQuote(session: StripeSession, order: MarketplaceOrder) {
    const match = target(session);
    const { price } = order.quote.offer;
    const monthly = monthlyCoverage(order);
    if (monthly && (connectedAccount || (live && !catalog))) throw new Error('Recurring coverage requires a first-party Stripe catalog or sandbox.');
    if (!!connectedAccount !== (order.connectFeeMinor !== undefined) ||
        !match || session.mode !== (monthly ? 'subscription' : 'payment') || match.orderId !== order.id || match.buyerTeamId !== order.buyerTeamId ||
        session.metadata?.platfolio_offer !== order.quote.id || session.metadata?.platfolio_revision !== String(order.quote.revision) ||
        session.currency !== price.currency.toLowerCase() || session.amount_subtotal !== price.amountMinor ||
        session.amount_total !== price.amountMinor || session.total_details?.amount_discount !== 0 ||
        session.total_details?.amount_tax !== 0 || (session.total_details.amount_shipping ?? 0) !== 0) {
      throw new Error('Stripe session differs from the saved order.');
    }
  }

  async function retrieve(ref: string, expand = false) {
    if (!reference.session.test(ref) || !ref.startsWith(prefix)) throw new Error('Stripe session mode differs from the hub.');
    const query = new URLSearchParams();
    if (expand) { query.append('expand[]', 'line_items'); query.append('expand[]', 'payment_intent.latest_charge'); }
    const session = sessionSchema.parse(await call('checkout/sessions/' + ref + (expand ? '?' + query : '')));
    if (session.id !== ref) throw new Error('Stripe returned a different session.');
    return session;
  }

  async function recoverExpiredKey(order: MarketplaceOrder) {
    const query = new URLSearchParams({ limit: '100', 'created[gte]': String(Math.floor(Date.parse(order.createdAt) / 1000) - 60) });
    for (let page = 0; page < 5; page++) {
      const listing = sessionList.parse(await call('checkout/sessions?' + query));
      for (const item of listing.data) {
        const parsed = sessionSchema.safeParse(item);
        if (parsed.success && target(parsed.data)?.orderId === order.id) return parsed.data;
      }
      if (!listing.has_more) break;
      const last = z.object({ id: z.string().regex(reference.session) }).parse(listing.data.at(-1));
      query.set('starting_after', last.id);
    }
    throw new Error('Stripe checkout is outside its idempotency window and could not be recovered.');
  }

  return {
    scope,
    async start(order, existingSessionRef) {
      await verifyAccount();
      if (!!connectedAccount !== (order.connectFeeMinor !== undefined)) throw new Error('Stripe order account differs from the quote.');
      let session: StripeSession;
      if (existingSessionRef) session = await retrieve(existingSessionRef);
      else if (clock() - Date.parse(order.createdAt) >= restartWindowMs) session = await recoverExpiredKey(order);
      else {
        const { price, title } = order.quote.offer;
        const monthly = monthlyCoverage(order);
        if (monthly && (connectedAccount || (live && !catalog))) throw new Error('Recurring coverage requires a first-party Stripe catalog or sandbox.');
        const back = new URL(workspacePaths.marketplaceOrder(order.buyerTeamId, order.id), config.siteOrigin);
        const catalogPrice = catalog ? await catalog(order.quote) : undefined;
        const data = new URLSearchParams({
          mode: 'payment', ui_mode: 'hosted', client_reference_id: order.id,
          success_url: back.href, cancel_url: back.href,
          'payment_method_types[0]': 'card', 'payment_intent_data[capture_method]': 'automatic',
          'adaptive_pricing[enabled]': 'false', 'automatic_tax[enabled]': 'false',
          'line_items[0][quantity]': '1',
          'metadata[platfolio_order]': order.id, 'metadata[platfolio_buyer]': order.buyerTeamId,
          'metadata[platfolio_offer]': order.quote.id, 'metadata[platfolio_revision]': String(order.quote.revision), 'metadata[platfolio_scope]': scope,
        });
        if (catalogPrice) data.set('line_items[0][price]', catalogPrice);
        else {
          data.set('line_items[0][price_data][currency]', price.currency.toLowerCase());
          data.set('line_items[0][price_data][unit_amount]', String(price.amountMinor));
          data.set('line_items[0][price_data][product_data][name]', title);
        }
        if (monthly) {
          const testClock = config.development?.coverageTestClock;
          if (testClock?.buyerTeamId === order.buyerTeamId) {
            data.set('customer', await verifySandboxClockCustomer(testClock.customerId, call));
          } else {
            const pilot = config.checkout?.coveragePilot;
            const approved = pilot?.monthly;
            if (pilot && approved && order.buyerTeamId === approved.buyerTeamId && order.quote.sellerTeamId === pilot.sellerTeamId &&
                order.quote.id === approved.offerId && order.quote.revision === approved.revision &&
                price.currency === 'USD' && price.amountMinor === approved.amountMinor) {
              data.set('customer', await createCoverageClockCustomer(order, call));
            }
          }
          data.set('mode', 'subscription');
          data.delete('payment_intent_data[capture_method]');
          if (!catalogPrice) data.set('line_items[0][price_data][recurring][interval]', 'month');
          for (const key of ['platfolio_order', 'platfolio_buyer', 'platfolio_offer', 'platfolio_revision', 'platfolio_scope']) {
            data.set('subscription_data[metadata][' + key + ']', data.get('metadata[' + key + ']')!);
          }
          data.set('subscription_data[metadata][platfolio_coverage]', 'monthly');
        }
        if (order.connectFeeMinor !== undefined) data.set('payment_intent_data[application_fee_amount]', String(order.connectFeeMinor));
        session = sessionSchema.parse(await call('checkout/sessions', data, 'platfolio-checkout-' + order.id));
      }
      requireQuote(session, order);
      const url = session.url ? new URL(session.url) : undefined;
      if (url && (url.origin !== 'https://checkout.stripe.com' || url.username || url.password)) throw new Error('Unexpected Stripe checkout URL.');
      return { sessionRef: session.id, ...(session.status === 'open' && url ? { url: url.href } : {}) };
    },
    async verifyEvent(bytes, signature) {
      const parts = signature.split(',').map((part) => part.trim().split('='));
      const timestamps = parts.filter(([key]) => key === 't');
      const timestamp = timestamps[0]?.[1];
      if (timestamps.length !== 1 || !timestamp || !/^\d{1,12}$/.test(timestamp) ||
          Math.abs(clock() / 1000 - Number(timestamp)) > 300) return;
      const expected = createHmac('sha256', config.webhookSecret).update(timestamp + '.').update(bytes).digest();
      if (!parts.some(([key, value]) => key === 'v1' && value && /^[a-f0-9]{64}$/.test(value) &&
          timingSafeEqual(expected, Buffer.from(value, 'hex')))) return;
      const raw: unknown = JSON.parse(Buffer.from(bytes).toString('utf8'));
      const envelope = z.object({ type: z.string(), livemode: z.boolean(), account: z.string().optional() }).safeParse(raw);
      if (!envelope.success || envelope.data.livemode !== live || (connectedAccount ? envelope.data.account !== connectedAccount
        : envelope.data.account && envelope.data.account !== config.account)) return;
      if (!(connectedAccount ? connectedEvents : supported).has(envelope.data.type)) return null;
      const event = eventSchema.safeParse(raw);
      if (!event.success) return;
      const object = event.data.data.object;
      const type = event.data.type;
      const resource = type.startsWith('checkout.session.') ? 'session' : type.startsWith('invoice.') ? 'invoice'
        : type.startsWith('customer.subscription.') ? 'subscription' : 'payment';
      if (connectedAccount && (resource === 'invoice' || resource === 'subscription')) return null;
      const ref = resource === 'payment' ? object.payment_intent : object.id;
      if (!ref || !reference[resource].test(ref) || (resource === 'session' && !ref.startsWith(prefix))) return null;
      const billingResource = resource === 'invoice' || resource === 'subscription' ? resource : undefined;
      return { scope, eventId: event.data.id, resource: resource === 'session' ? 'session' : 'payment',
        reference: ref, ...(billingResource ? { billingResource } : {}) };
    },
    async resolveEvent(event) {
      if (event.billingResource) return;
      await verifyAccount();
      if (event.scope !== scope || !reference[event.resource].test(event.reference)) throw new Error('Stripe event scope changed.');
      if (event.resource === 'session') {
        const session = await retrieve(event.reference);
        return session.mode === 'subscription' && session.status !== 'expired' ? undefined : target(session);
      }
      if (event.resource !== 'payment') return;
      const listing = sessionList.parse(await call('checkout/sessions?' + new URLSearchParams({ payment_intent: event.reference, limit: '2' })));
      const matches = listing.data.flatMap((raw) => {
        const session = sessionSchema.safeParse(raw);
        const resolved = session.success && session.data.payment_intent === event.reference && target(session.data);
        return resolved ? [resolved] : [];
      });
      if (listing.has_more || matches.length > 1) throw new Error('Stripe payment maps to more than one checkout.');
      return matches[0];
    },
    async read(sessionRef, order) {
      await verifyAccount();
      const session = await retrieve(sessionRef, true);
      requireQuote(session, order);
      const { price } = order.quote.offer;
      const line = session.line_items?.data[0];
      const currency = price.currency.toLowerCase();
      if (!line || session.line_items?.has_more || session.line_items?.data.length !== 1 || line.quantity !== 1 ||
          line.amount_total !== price.amountMinor || line.price.unit_amount !== price.amountMinor ||
          line.price.type !== (monthlyCoverage(order) ? 'recurring' : 'one_time') || line.price.currency !== currency || line.currency !== currency) throw new Error('Stripe line item differs from the order.');
      const coordinates = { orderId: order.id, sessionRef };
      const payment = session.payment_intent;
      if (session.status === 'expired' && session.payment_status === 'unpaid') return { ...coordinates, status: 'expired' };
      if (monthlyCoverage(order)) return { ...coordinates, status: 'awaiting-payment' };
      if (session.payment_status !== 'paid' || session.status !== 'complete') {
        const failed = session.status === 'complete' && payment && typeof payment === 'object' &&
          ['canceled', 'requires_payment_method'].includes(payment.status);
        return { ...coordinates, status: failed ? 'failed' : 'awaiting-payment' };
      }
      const charge = payment && typeof payment === 'object' && payment.latest_charge;
      if (!payment || typeof payment !== 'object' || payment.livemode !== live || payment.status !== 'succeeded' ||
          payment.amount_received !== price.amountMinor || payment.currency !== currency || payment.capture_method !== 'automatic' ||
          (connectedAccount && payment.application_fee_amount !== order.connectFeeMinor) ||
          !charge || charge.livemode !== live || !charge.paid || !charge.captured || charge.status !== 'succeeded' ||
          charge.currency !== currency || charge.amount_captured !== price.amountMinor || charge.payment_intent !== payment.id) {
        throw new Error('Stripe payment has not confirmed the expected captured amount.');
      }
      const refunds = z.object({ has_more: z.boolean(), data: z.array(z.object({ amount: z.number(), status: z.string(),
        charge: z.literal(charge.id), currency: z.literal(currency) })) }).parse(await call('refunds?' + new URLSearchParams({ charge: charge.id, limit: '100' })));
      if (refunds.has_more) throw new Error('Stripe refund read-back was incomplete.');
      const refunded = refunds.data.filter(({ status }) => status === 'succeeded').reduce((sum, { amount }) => sum + amount, 0);
      const pending = refunds.data.some(({ status }) => status === 'pending' || status === 'requires_action');
      return { ...coordinates, status: refunded >= price.amountMinor ? 'refunded' : pending ? 'refund-pending' : refunded > 0 ? 'partially-refunded' : 'paid',
        paymentRef: payment.id, amountMinor: price.amountMinor, currency: price.currency, paidAt: new Date(charge.created * 1000).toISOString(),
        ...(connectedAccount ? { refundedMinor: refunded } : {}) };
    },
  };
}
