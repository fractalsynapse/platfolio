import {
  MarketplaceCheckoutInputSchema, MarketplaceOrderSchema, reasonOf,
  type MarketplaceCheckoutProvider, type MarketplaceOrderRecord, type Store, type StoreError,
} from '@platfolio/contracts';
import type { ExtensionDescriptor, Response_ } from '@platfolio/kernel';
import { reconcileDevelopmentEvent } from './development-subscriptions.ts';
import type { StripeDevelopment } from './stripe-development.ts';
import type { scoped } from './capabilities.ts';
import { badRequest, notFound, send } from './respond.ts';

type OrderWriter = Pick<Store, 'getMarketplaceOrder' | 'recordMarketplaceCheckoutSession' | 'recordMarketplacePayment' |
  'fulfillMarketplaceOrder' | 'withMarketplacePaymentExecution'>;

const unavailable = (): Response_ => ({ status: 503, body: { error: 'checkout-unavailable',
  message: 'Checkout is unavailable. Retry the same request when the payment connection is ready.' } });

function refuse(operation: string, error: StoreError) {
  return error.code === 'not-found' ? notFound('offer or order', '') : send(operation, 409, { error: 'conflict', message: reasonOf(error) });
}

export function marketplaceCheckout(owner: typeof scoped, enabled: boolean, provider?: MarketplaceCheckoutProvider,
  development?: StripeDevelopment, now = () => new Date()): ExtensionDescriptor {
  const base = '/api/v1/teams/{teamId}/marketplace';
  const orderPath = base + '/orders/{orderId}';

  async function start(store: OrderWriter, record: MarketplaceOrderRecord) {
    const { order, sessionRef } = record;
    const session = await provider!.start(order, sessionRef);
    const url = session.url ? new URL(session.url) : undefined;
    if (url && (url.protocol !== 'https:' || url.username || url.password)) throw new Error('Invalid checkout destination');
    const saved = await store.recordMarketplaceCheckoutSession(order.buyerTeamId, order.id, session.sessionRef);
    return { saved, url: url?.href };
  }

  async function reconcile(store: OrderWriter, buyerTeamId: string, id: string, operation: string, expectedSession?: string) {
    return await store.withMarketplacePaymentExecution(id, async () => {
      const record = await store.getMarketplaceOrder(buyerTeamId, id);
      if (!record || record.providerScope !== provider!.scope) {
        return expectedSession ? send(operation, 204, undefined) : notFound('order in the configured payment account', '');
      }
      let session = record.sessionRef ?? expectedSession;
      if (!session) {
        const { saved } = await start(store, record);
        if (!saved.ok) return refuse(operation, saved);
        session = saved.value.sessionRef;
      }
      if (!session) return unavailable();
      if (expectedSession && expectedSession !== session) return send(operation, 409, { error: 'payment-session-mismatch', message: 'Review the session associated with this order.' });
      const observed = await provider!.read(session, record.order);
      if (!record.sessionRef && expectedSession) {
        const saved = await store.recordMarketplaceCheckoutSession(buyerTeamId, id, session);
        if (!saved.ok) return refuse(operation, saved);
      }
      const recorded = await store.recordMarketplacePayment(buyerTeamId, id, observed);
      if (!recorded.ok) return refuse(operation, recorded);
      const delivered = await store.fulfillMarketplaceOrder(buyerTeamId, id);
      if (!delivered.ok) return refuse(operation, delivered);
      return expectedSession ? send(operation, 204, undefined) : send(operation, 200, delivered.value);
    }) ?? unavailable();
  }

  return { id: 'marketplace-checkout', requires: ['store', 'identity'],
    onBoot(context) {
      if (!enabled || !provider) return;
      let running: Promise<void> | undefined;
      const tick = () => {
        if (running) return;
        running = (async () => {
          for (let count = 0; count < 8; count++) {
            const work = await context.store.claimMarketplacePaymentEvent(provider.scope);
            if (!work) break;
            let success = false;
            try {
              const target = await provider.resolveEvent(work);
              success = target ? (await reconcile(context.store, target.buyerTeamId, target.orderId,
                'receiveMarketplacePaymentEvent', target.sessionRef)).status === 204
                : !development || await reconcileDevelopmentEvent(context.store, development, work, now());
            } catch { /* The durable work row records a bounded retry reason. */ }
            await context.store.finishMarketplacePaymentEvent(work, success);
          }
        })().catch(() => context.logger.warn('Marketplace payment reconciliation could not access its queue.')).finally(() => { running = undefined; });
      };
      const timer = setInterval(tick, 1000);
      timer.unref();
      tick();
      return async () => { clearInterval(timer); await running; };
    },
    routes: [
    owner('POST', base + '/checkout', 'beginMarketplaceCheckout', 'marketplace.manage', async ({ context: { store }, teamId, personId }, request) => {
      if (!enabled || !provider) return unavailable();
      const input = MarketplaceCheckoutInputSchema.safeParse(request.body);
      if (request.bodyError || !input.success) return badRequest('Supply the offer revision, checkout purpose, and a request ID.');
      const operation = 'beginMarketplaceCheckout';
      try {
        const selected = await store.beginMarketplaceCheckout(teamId, input.data, personId, provider.scope);
        if (!selected.ok) return refuse(operation, selected);
        const checkout = selected.value;
        if (checkout.state !== 'order' || checkout.order.payment !== 'awaiting-payment') return send(operation, 200, checkout);
        const record = await store.getMarketplaceOrder(teamId, checkout.order.id);
        if (!record || record.providerScope !== provider.scope) return unavailable();
        if (record.order.payment !== 'awaiting-payment') return send(operation, 200, { state: 'order', order: record.order });
        const { saved, url } = await start(store, record);
        if (!saved.ok) return refuse(operation, saved);
        const order = saved.value.order;
        return send(operation, 200, { state: 'order', order, ...(order.payment === 'awaiting-payment' && url ? { checkoutUrl: url } : {}) });
      } catch { return unavailable(); }
    }),
    owner('GET', orderPath, 'getMarketplaceOrder', 'marketplace.manage', async ({ context: { store }, teamId }, _request, { orderId }) => {
      if (!enabled) return notFound('marketplace', '');
      const id = MarketplaceOrderSchema.shape.id.safeParse(orderId);
      if (!id.success) return badRequest('Supply an order ID.');
      try {
        const record = await store.getMarketplaceOrder(teamId, id.data);
        return record ? send('getMarketplaceOrder', 200, record.order) : notFound('order', '');
      } catch { return unavailable(); }
    }),
    owner('POST', orderPath + '/reconcile', 'reconcileMarketplaceOrder', 'marketplace.manage', async ({ context: { store }, teamId }, _request, { orderId }) => {
      if (!enabled || !provider) return unavailable();
      const id = MarketplaceOrderSchema.shape.id.safeParse(orderId);
      if (!id.success) return badRequest('Supply an order ID.');
      try {
        return await reconcile(store, teamId, id.data, 'reconcileMarketplaceOrder');
      } catch { return unavailable(); }
    }),
    { method: 'POST', path: '/api/v1/marketplace/payment-webhook', operationId: 'receiveMarketplacePaymentEvent', rawBody: true,
      async handle(request, _params, { store }) {
        if (!enabled || !provider) return unavailable();
        const operation = 'receiveMarketplacePaymentEvent';
        const signature = request.headers['stripe-signature'];
        if (request.bodyError || !request.rawBody) return badRequest('Supply the signed event body.');
        try {
          const notice = typeof signature === 'string' ? await provider.verifyEvent(request.rawBody, signature) : undefined;
          if (notice === undefined || (notice && notice.scope !== provider.scope)) {
            return send(operation, 401, { error: 'invalid-payment-signature', message: 'Verify the processor signing configuration.' });
          }
          if (notice) await store.enqueueMarketplacePaymentEvent(notice);
          return send(operation, 204, undefined);
        } catch { return unavailable(); }
      } },
  ] };
}
