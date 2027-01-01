import {
  MarketplaceCheckoutInputSchema, MarketplaceOrderSchema, monthlyCoverage, reasonOf,
  type MarketplaceCheckoutInput, type MarketplaceCheckoutProvider, type MarketplaceOfferRevision, type MarketplaceOrderRecord, type Store, type StoreError,
} from '@platfolio/contracts';
import type { ExtensionDescriptor, Request, Response_ } from '@platfolio/kernel';
import type { MarketplaceSellerSale } from '@platfolio/api-contract/generated/types';
import { withinSubscriptionCheckoutWindow } from '@platfolio/deployments/hosting/hub-billing-config';
import { reconcileDevelopmentEvent } from './development-subscriptions.ts';
import type { StripeCoverage } from './stripe-coverage.ts';
import type { StripeDevelopment } from './stripe-development.ts';
import type { scoped } from './capabilities.ts';
import type { StripeConnect } from './stripe-connect.ts';
import { checkoutPaused, type MarketplaceCheckoutPolicy } from './marketplace-checkout-policy.ts';
import { badRequest, notFound, send } from './respond.ts';

type OrderWriter = Pick<Store, 'getMarketplaceOrder' | 'recordMarketplaceCheckoutSession' | 'recordMarketplacePayment' |
  'fulfillMarketplaceOrder' | 'withMarketplacePaymentExecution' | 'getMarketplaceSellerScope' | 'reserveMarketplacePilotOrder'>;

const unavailable = (): Response_ => ({ status: 503, body: { error: 'checkout-unavailable',
  message: 'Checkout is unavailable. Retry the same request when the payment connection is ready.' } });

function refuse(operation: string, error: StoreError) {
  return error.code === 'not-found' ? notFound('offer or order', '') : send(operation, 409, { error: 'conflict', message: reasonOf(error) });
}

export function marketplaceCheckout(owner: typeof scoped, enabled: boolean, provider?: MarketplaceCheckoutProvider,
  development?: StripeDevelopment, now = () => new Date(), connect?: StripeConnect,
  policy: MarketplaceCheckoutPolicy = { paused: false }, coverage?: StripeCoverage) {
  const base = '/api/v1/teams/{teamId}/marketplace';
  const orderPath = base + '/orders/{orderId}';
  const sellerPath = base + '/seller';
  const accountProviders = [provider, connect?.provider].filter((entry): entry is MarketplaceCheckoutProvider => !!entry);
  const providerFor = (scope?: string) => accountProviders.find(entry => entry.scope === scope);
  const pilot = enabled && connect ? { teamId: connect.teamId, scope: connect.provider.scope } : undefined;
  const approval = policy.pilot ?? policy.firstPartyRelease;
  const coveragePilot = policy.coveragePilot;
  const connectApproval = policy.connectPilot;
  const subscriptionPilot = policy.catalog?.priorityCredits?.checkoutPilot;
  const limited = (): Response_ => ({ status: 503, body: { error: 'checkout-limited',
    message: 'This purchase is outside the approved checkout scope.' } });

  function coverageAllowed(buyerTeamId: string, quote: MarketplaceOfferRevision, purpose: MarketplaceCheckoutInput['purpose']) {
    if (!coveragePilot || quote.sellerTeamId !== coveragePilot.sellerTeamId) return false;
    const { offer } = quote;
    if (offer.kind !== 'release' || offer.releaseAccessOnly || offer.connectedSeller || offer.price.currency !== 'USD') return false;
    if (offer.coverageInterval === 'month' && purpose !== 'purchase') return false;
    const approved = offer.coverageInterval === 'month' ? coveragePilot.monthly : coveragePilot.oneTime;
    return buyerTeamId === approved.buyerTeamId && quote.id === approved.offerId && quote.revision === approved.revision &&
      offer.price.amountMinor === approved.amountMinor;
  }

  function connectAllowed(buyerTeamId: string, quote: MarketplaceOfferRevision) {
    return !!connectApproval && pilot?.teamId === connectApproval.sellerTeamId && buyerTeamId === connectApproval.buyerTeamId &&
      quote.sellerTeamId === connectApproval.sellerTeamId && quote.id === connectApproval.offerId &&
      quote.revision === connectApproval.revision && quote.offer.kind === 'service-delivery' &&
      !!quote.offer.connectedSeller && quote.offer.price.currency === 'USD' && quote.offer.price.amountMinor === connectApproval.amountMinor;
  }

  function releaseAllowed(buyerTeamId: string, quote: MarketplaceOfferRevision) {
    return !!approval && buyerTeamId === approval.buyerTeamId && quote.sellerTeamId === approval.sellerTeamId &&
      quote.id === approval.offerId && quote.revision === approval.revision && quote.offer.kind === 'release' &&
      (!policy.firstPartyRelease || (quote.offer.releaseAccessOnly === true && !quote.offer.coverageInterval)) &&
      !quote.offer.connectedSeller && quote.offer.price.currency === 'USD' && quote.offer.price.amountMinor === approval.amountMinor;
  }

  function canStartQuote(buyerTeamId: string, quote: MarketplaceOfferRevision, purpose: MarketplaceCheckoutInput['purpose'] = 'purchase') {
    if (approval) return releaseAllowed(buyerTeamId, quote);
    if (connectApproval) return connectAllowed(buyerTeamId, quote);
    if (policy.catalog) return catalogAllowed(buyerTeamId, quote, purpose);
    return !coveragePilot || coverageAllowed(buyerTeamId, quote, purpose);
  }

  function catalogAllowed(buyerTeamId: string, quote: MarketplaceOfferRevision, purpose: MarketplaceCheckoutInput['purpose']) {
    const { offer } = quote;
    if (policy.catalog?.sellerTeamId !== quote.sellerTeamId || offer.kind !== 'release' ||
        offer.connectedSeller || offer.price.currency !== 'USD') return false;
    if (!subscriptionPilot) return true;
    const approved = subscriptionPilot.monthlyCoverageOffer;
    return !!approved && purpose === 'purchase' && buyerTeamId === subscriptionPilot.buyerTeamId &&
      withinSubscriptionCheckoutWindow(subscriptionPilot, now()) && !offer.releaseAccessOnly &&
      offer.coverageInterval === 'month' && quote.id === approved.offerId &&
      quote.revision === approved.revision && offer.price.amountMinor === approved.amountMinor;
  }

  async function start(store: OrderWriter, record: MarketplaceOrderRecord): Promise<
    { blocked: Response_ } | { saved: Awaited<ReturnType<Store['recordMarketplaceCheckoutSession']>>; url?: string }
  > {
    if (policy.paused) return { blocked: checkoutPaused() };
    const { order, sessionRef, providerScope } = record;
    const processor = providerFor(providerScope);
    if (!processor) throw new Error('The original processor account is unavailable.');
    if (policy.catalog && (processor !== provider || !catalogAllowed(order.buyerTeamId, order.quote, order.purpose) ||
        (subscriptionPilot && !withinSubscriptionCheckoutWindow(subscriptionPilot, new Date(order.createdAt))))) {
      return { blocked: limited() };
    }
    if (coveragePilot && (processor !== provider || order.connectFeeMinor !== undefined ||
        !coverageAllowed(order.buyerTeamId, order.quote, order.purpose))) return { blocked: limited() };
    if (connectApproval && (processor !== connect?.provider || order.connectFeeMinor === undefined ||
        order.purpose !== 'purchase' || !connectAllowed(order.buyerTeamId, order.quote))) return { blocked: limited() };
    if (approval && (processor !== provider || order.purpose !== 'purchase' || order.connectFeeMinor !== undefined ||
        !releaseAllowed(order.buyerTeamId, order.quote) ||
        (policy.pilot && !await store.reserveMarketplacePilotOrder(processor.scope, order.id)))) {
      return { blocked: limited() };
    }
    if (connect && processor === connect.provider && !sessionRef) {
      const binding = await store.getMarketplaceSellerScope(order.quote.sellerTeamId);
      if (!binding?.enabled || binding.scope !== processor.scope || !await connect.canSell(order)) {
        return { saved: { ok: false, code: 'conflict', reason: 'This seller cannot accept new payments. Check back after the seller reconnects Stripe.' } as const };
      }
    }
    const session = await processor.start(order, sessionRef);
    const url = session.url ? new URL(session.url) : undefined;
    if (url && (url.protocol !== 'https:' || url.username || url.password)) throw new Error('Invalid checkout destination');
    const saved = await store.recordMarketplaceCheckoutSession(order.buyerTeamId, order.id, session.sessionRef);
    return { saved, ...(url ? { url: url.href } : {}) };
  }

  async function reconcile(store: OrderWriter, buyerTeamId: string, id: string, operation: string,
    expectedSession?: string, expectedScope?: string) {
    return await store.withMarketplacePaymentExecution(id, async () => {
      const record = await store.getMarketplaceOrder(buyerTeamId, id);
      const processor = providerFor(record?.providerScope);
      if (!record || !processor || (expectedScope && expectedScope !== processor.scope)) {
        return expectedSession ? send(operation, 204, undefined) : notFound('order in the configured payment account', '');
      }
      let session = record.sessionRef ?? expectedSession;
      if (!session) {
        const result = await start(store, record);
        if ('blocked' in result) return result.blocked;
        const { saved } = result;
        if (!saved.ok) return refuse(operation, saved);
        session = saved.value.sessionRef;
      }
      if (!session) return unavailable();
      if (expectedSession && expectedSession !== session) return send(operation, 409, { error: 'payment-session-mismatch', message: 'Review the session associated with this order.' });
      const observed = await processor.read(session, record.order);
      if (monthlyCoverage(record.order) && observed.status === 'awaiting-payment') {
        return expectedSession ? send(operation, 204, undefined) : send(operation, 200, record.order);
      }
      if (!expectedScope && !record.paymentRef && 'paymentRef' in observed) {
        return send(operation, 200, record.order);
      }
      if (!record.sessionRef && expectedSession) {
        const saved = await store.recordMarketplaceCheckoutSession(buyerTeamId, id, session);
        if (!saved.ok) return refuse(operation, saved);
      }
      const recorded = await store.recordMarketplacePayment(buyerTeamId, id, observed);
      if (!recorded.ok) return refuse(operation, recorded);
      const delivered = await store.fulfillMarketplaceOrder(buyerTeamId, id);
      if (!delivered.ok) return refuse(operation, delivered);
      if (connect && processor === connect.provider) await connect.refundFee(record.order, observed);
      return expectedSession ? send(operation, 204, undefined) : send(operation, 200, delivered.value);
    }) ?? unavailable();
  }

  async function begin(store: Pick<Store, keyof OrderWriter | 'beginMarketplaceCheckoutWithSeller' | 'getMarketplaceOffer'>, teamId: string,
    personId: string, input: MarketplaceCheckoutInput): Promise<Response_> {
    if (!enabled || !provider) return unavailable();
    if (policy.paused) return checkoutPaused();
    if (approval && (teamId !== approval.buyerTeamId || input.offerId.toLowerCase() !== approval.offerId ||
        input.revision !== approval.revision || input.purpose !== 'purchase')) return limited();
    const operation = 'beginMarketplaceCheckout';
    try {
      if (policy.firstPartyRelease || policy.catalog) {
        const quote = await store.getMarketplaceOffer(input.offerId);
        if (!quote || input.revision !== quote.revision || !canStartQuote(teamId, quote, input.purpose)) return limited();
      }
      if (coveragePilot) {
        if (teamId !== coveragePilot.oneTime.buyerTeamId && teamId !== coveragePilot.monthly.buyerTeamId) return limited();
        const quote = await store.getMarketplaceOffer(input.offerId);
        if (!quote || quote.revision !== input.revision || !coverageAllowed(teamId, quote, input.purpose)) return limited();
      }
      if (connectApproval) {
        if (teamId !== connectApproval.buyerTeamId || input.offerId.toLowerCase() !== connectApproval.offerId ||
            input.revision !== connectApproval.revision || input.purpose !== 'purchase') return limited();
        const quote = await store.getMarketplaceOffer(input.offerId);
        if (!quote || !connectAllowed(teamId, quote)) return limited();
      }
      const selected = await store.beginMarketplaceCheckoutWithSeller(teamId, input, personId, provider.scope, pilot, approval);
      if (!selected.ok) return refuse(operation, selected);
      const checkout = selected.value;
      if (checkout.state !== 'order' || checkout.order.payment !== 'awaiting-payment') return send(operation, 200, checkout);
      const record = await store.getMarketplaceOrder(teamId, checkout.order.id);
      if (!record || !providerFor(record.providerScope)) return unavailable();
      if (record.order.payment !== 'awaiting-payment') return send(operation, 200, { state: 'order', order: record.order });
      const result = await start(store, record);
      if ('blocked' in result) return result.blocked;
      const { saved, url } = result;
      if (!saved.ok) return refuse(operation, saved);
      const order = saved.value.order;
      return send(operation, 200, { state: 'order', order, ...(order.payment === 'awaiting-payment' && url ? { checkoutUrl: url } : {}) });
    } catch { return unavailable(); }
  }

  async function receive(request: Request, store: Pick<Store, 'enqueueMarketplacePaymentEvent'>, operation: string, processor?: MarketplaceCheckoutProvider) {
    if (!enabled || !processor) return unavailable();
    const signature = request.headers['stripe-signature'];
    if (request.bodyError || !request.rawBody) return badRequest('Supply the signed event body.');
    try {
      const notice = typeof signature === 'string' ? await processor.verifyEvent(request.rawBody, signature) : undefined;
      if (notice === undefined || (notice && notice.scope !== processor.scope)) {
        return send(operation, 401, { error: 'invalid-payment-signature', message: 'Verify the processor signing configuration.' });
      }
      if (notice) await store.enqueueMarketplacePaymentEvent(notice);
      return send(operation, 204, undefined);
    } catch { return unavailable(); }
  }

  async function sellerSale(record: MarketplaceOrderRecord): Promise<MarketplaceSellerSale> {
    const { order, paymentRef, providerScope } = record;
    const { title, price } = order.quote.offer;
    if (price.currency !== 'USD') throw new Error('The sandbox sale has an unsupported currency.');
    const sale = { id: order.id, title, createdAt: order.createdAt, amountMinor: price.amountMinor,
      currency: price.currency, feeMinor: order.connectFeeMinor!, payment: order.payment } as const;
    if (!paymentRef) return sale;
    try {
      if (connect && connect.provider.scope === providerScope) return { ...sale, settlement: await connect.settlement(order, paymentRef) };
    } catch { /* Keep the local sale visible while Stripe evidence is unavailable. */ }
    return { ...sale, settlement: { state: 'unavailable' } };
  }

  const extension: ExtensionDescriptor = { id: 'marketplace-checkout', requires: ['store', 'identity'],
    onBoot(context) {
      if (!enabled || !provider) return;
      let running: Promise<void> | undefined;
      const tick = () => {
        if (running) return;
        running = (async () => {
          const done = await Promise.allSettled(accountProviders.map(async processor => {
            for (let count = 0; count < 8; count++) {
              const work = await context.store.claimMarketplacePaymentEvent(processor.scope);
              if (!work) break;
              let success = false;
              try {
                const target = await processor.resolveEvent(work);
                if (target) success = (await reconcile(context.store, target.buyerTeamId, target.orderId,
                  'receiveMarketplacePaymentEvent', target.sessionRef, processor.scope)).status === 204;
                else if (processor !== provider) success = true;
                else {
                  const covered = await coverage?.reconcile(context.store, work);
                  success = covered ?? (!development || await reconcileDevelopmentEvent(context.store, development, work, now()));
                }
              } catch { /* The durable work row records a bounded retry reason. */ }
              await context.store.finishMarketplacePaymentEvent(work, success);
              if (!success && work.attempts === 3) context.logger.warn('A marketplace payment event still needs reconciliation.');
            }
          }));
          if (done.some(result => result.status === 'rejected')) context.logger.warn('Marketplace payment reconciliation could not access its queue.');
        })().catch(() => context.logger.warn('Marketplace payment reconciliation could not access its queue.')).finally(() => { running = undefined; });
      };
      const timer = setInterval(tick, 1000);
      timer.unref();
      tick();
      return async () => { clearInterval(timer); await running; };
    },
    routes: [
    owner('GET', sellerPath, 'getMarketplaceSeller', 'marketplace.manage', async ({ context: { store }, teamId }) => {
      if (!enabled) return notFound('seller pilot', '');
      try {
        const binding = await store.getMarketplaceSellerScope(teamId);
        if (!binding && teamId !== pilot?.teamId) return notFound('seller pilot', '');
        const seller = binding?.enabled && binding.scope === pilot?.scope && connect
          ? await connect.status().catch(() => ({ state: 'restricted', requirements: ['Check this seller’s account access in Stripe.'] }))
          : { state: binding ? 'disconnected' : 'not-connected', requirements: [] };
        return { ...send('getMarketplaceSeller', 200, seller), headers: { 'cache-control': 'no-store' } };
      } catch { return unavailable(); }
    }),
    owner('POST', sellerPath + '/onboard', 'beginMarketplaceSellerOnboarding', 'marketplace.manage', async ({ context: { store }, teamId }) => {
      if (!connect || teamId !== pilot?.teamId) return notFound('seller pilot', '');
      const operation = 'beginMarketplaceSellerOnboarding';
      try {
        const team = await store.getTeam(teamId);
        if (!team.ok) return notFound('seller team', '');
        if ((await connect.status()).state === 'restricted') {
          return send(operation, 409, { error: 'conflict', message: 'Check the approved Stripe account settings for this seller.' });
        }
        const url = await connect.onboard(team.value.name);
        if (!await store.setMarketplaceSellerScope(teamId, pilot.scope, true)) {
          return send(operation, 409, { error: 'conflict', message: 'This team is bound to another Stripe account.' });
        }
        return { ...send(operation, 200, { url }), headers: { 'cache-control': 'no-store' } };
      } catch { return unavailable(); }
    }),
    owner('DELETE', sellerPath, 'disconnectMarketplaceSeller', 'marketplace.manage', async ({ context: { store }, teamId }) => {
      if (!enabled) return notFound('seller pilot', '');
      try {
        const binding = await store.getMarketplaceSellerScope(teamId);
        if (!binding || !await store.setMarketplaceSellerScope(teamId, binding.scope, false)) return notFound('seller account', '');
        return send('disconnectMarketplaceSeller', 200, { state: 'disconnected', requirements: [] });
      } catch { return unavailable(); }
    }),
    owner('GET', sellerPath + '/orders', 'listMarketplaceSellerOrders', 'marketplace.manage', async ({ context: { store }, teamId }) => {
      if (!enabled) return notFound('seller pilot', '');
      try {
        const records = await store.listMarketplaceSellerOrders(teamId);
        return { ...send('listMarketplaceSellerOrders', 200, await Promise.all(records.map(sellerSale))), headers: { 'cache-control': 'no-store' } };
      } catch { return unavailable(); }
    }),
    owner('POST', base + '/checkout', 'beginMarketplaceCheckout', 'marketplace.manage', async ({ context: { store }, teamId, personId }, request) => {
      if (!enabled || !provider) return unavailable();
      if (policy.paused) return checkoutPaused();
      const input = MarketplaceCheckoutInputSchema.safeParse(request.body);
      if (request.bodyError || !input.success) return badRequest('Supply the offer revision, checkout purpose, and a request ID.');
      if ((await store.getMarketplaceOffer(input.data.offerId))?.offer.kind === 'service-delivery') return notFound('offer', '');
      return begin(store, teamId, personId, input.data);
    }),
    owner('GET', orderPath, 'getMarketplaceOrder', 'marketplace.manage', async ({ context: { store }, teamId }, _request, { orderId }) => {
      if (!enabled) return notFound('marketplace', '');
      const id = MarketplaceOrderSchema.shape.id.safeParse(orderId);
      if (!id.success) return badRequest('Supply an order ID.');
      try {
        const record = await store.getMarketplaceOrder(teamId, id.data);
        return record && record.order.quote.offer.kind !== 'service-delivery' ? send('getMarketplaceOrder', 200, record.order) : notFound('order', '');
      } catch { return unavailable(); }
    }),
    owner('POST', orderPath + '/reconcile', 'reconcileMarketplaceOrder', 'marketplace.manage', async ({ context: { store }, teamId }, _request, { orderId }) => {
      if (!enabled || !provider) return unavailable();
      const id = MarketplaceOrderSchema.shape.id.safeParse(orderId);
      if (!id.success) return badRequest('Supply an order ID.');
      try {
        const record = await store.getMarketplaceOrder(teamId, id.data);
        if (record?.order.quote.offer.kind === 'service-delivery') return notFound('order', '');
        return await reconcile(store, teamId, id.data, 'reconcileMarketplaceOrder');
      } catch { return unavailable(); }
    }),
    { method: 'POST', path: '/api/v1/marketplace/payment-webhook', operationId: 'receiveMarketplacePaymentEvent', rawBody: true,
      handle: (request, _params, { store }) => receive(request, store, 'receiveMarketplacePaymentEvent', provider) },
    { method: 'POST', path: '/api/v1/marketplace/connect-webhook', operationId: 'receiveMarketplaceConnectEvent', rawBody: true,
      handle: (request, _params, { store }) => receive(request, store, 'receiveMarketplaceConnectEvent', connect?.provider) },
  ] };
  return { ...extension, begin, reconcile, canStartQuote };
}
