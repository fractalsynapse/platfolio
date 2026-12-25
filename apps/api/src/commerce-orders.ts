import { InvalidCursor, scopedCursor } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { MarketplaceOrderRecord } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';
import { bindOperatorReader } from './operator-reader.ts';

export function projectCommerceOrder({ order, sessionRef }: MarketplaceOrderRecord): components['schemas']['Order'] {
  const paymentState = {
    'awaiting-payment': sessionRef ? 'checkout_open' : 'pending',
    failed: 'failed', expired: 'expired', paid: order.fulfillment.state === 'fulfilled' ? 'fulfilled' : 'processing',
    'refund-pending': 'processing', 'partially-refunded': 'partially_refunded', refunded: 'refunded',
  } as const;
  const receipt = order.fulfillment.state === 'fulfilled' ? order.fulfillment.receipt : undefined;
  return {
    id: order.id, teamId: order.buyerTeamId, offerId: order.quote.id, offerRevision: order.quote.revision,
    price: { amountMinor: order.quote.offer.price.amountMinor, currency: order.quote.offer.price.currency.toLowerCase() },
    state: paymentState[order.payment],
    ...(receipt ? { receiptId: receipt.id } : {}),
  };
}

export function bindCommerceOrderReads(contract: ProductContract, context: KernelContext) {
  const owner = async (teamId: string, personId: string) => {
    const membership = await context.store.getTeamMember(teamId, personId);
    return membership.ok && membership.value.role === 'owner';
  };
  return [
    bindOperatorReader(contract, context, 'getOrder', async (personId, { path }) => {
      const teamId = String(path.teamId);
      if (!await owner(teamId, personId)) return { status: 404 };
      const record = await context.store.getMarketplaceOrder(teamId, String(path.orderId));
      return record ? { status: 200, body: projectCommerceOrder(record) } : { status: 404 };
    }),
    bindOperatorReader(contract, context, 'listOrders', async (personId, { path, query }) => {
      const teamId = String(path.teamId);
      if (!await owner(teamId, personId)) return { status: 404 };
      const cursor = scopedCursor(['buyer-orders', teamId]);
      const after = typeof query.cursor === 'string' ? cursor.decode(query.cursor) : undefined;
      const limit = Number(query.limit ?? 30);
      const records = await context.store.listMarketplaceBuyerOrders(teamId, limit + 1, after);
      if (!records) throw new InvalidCursor();
      const items = records.slice(0, limit).map(projectCommerceOrder);
      const last = items.at(-1);
      return { status: 200, body: {
        items, ...(last && records.length > limit ? { nextCursor: cursor.encode(last.id) } : {}),
      } };
    }),
  ];
}
