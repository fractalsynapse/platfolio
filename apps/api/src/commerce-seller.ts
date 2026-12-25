import { createHash } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import type { StripeConnect } from '../../control-plane/src/stripe-connect.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';

type Seller = components['schemas']['Seller'];
type Settlement = components['schemas']['Settlement'];

export function bindCommerceSeller(contract: ProductContract, context: KernelContext, connect: StripeConnect | undefined) {
  const { store } = context;

  async function owner(personId: string, teamId: string) {
    if (connect?.teamId !== teamId) return;
    const member = await store.getTeamMember(teamId, personId);
    if (!member.ok || member.value.role !== 'owner') return;
    return connect;
  }

  const reads = [
    bindOperatorReader(contract, context, 'getSeller', async (personId, { path }) => {
      const teamId = String(path.teamId);
      const seller = await owner(personId, teamId);
      if (!seller) return { status: 404 };
      const binding = await store.getMarketplaceSellerScope(teamId);
      if (binding && binding.scope !== seller.provider.scope) return { status: 404 };
      if (!binding || !binding.enabled) return { status: 200,
        body: { status: binding ? 'disconnected' : 'not_connected', commerceMode: 'sandbox' } };
      const observed = await seller.status();
      const status: Seller['status'] = observed.state === 'ready' ? 'ready' : observed.state === 'onboarding' ? 'requirements_due' : 'restricted';
      return { status: 200, body: { status, commerceMode: 'sandbox', requirements: observed.requirements,
        chargesEnabled: status === 'ready', payoutsEnabled: status === 'ready' } };
    }),
    bindOperatorReader(contract, context, 'listSellerSettlements', async (personId, { path, query }) => {
      const teamId = String(path.teamId);
      const seller = await owner(personId, teamId);
      if (!seller) return { status: 404 };
      const records = await store.listMarketplaceSellerOrders(teamId);
      const items: Settlement[] = [];
      for (const record of records) {
        const { order, paymentRef } = record;
        if (record.providerScope !== seller.provider.scope || (query.orderId && query.orderId !== order.id)) continue;
        const at = new Date().toISOString();
        const amount = order.quote.offer.price.amountMinor;
        const currency = order.quote.offer.price.currency.toLowerCase();
        const entry = (kind: Settlement['kind'], state: Settlement['state'], amountMinor: number): Settlement =>
          ({ id: order.id + '-' + kind, kind, state, amount: { amountMinor, currency }, orderId: order.id, observedAt: at });
        const state = order.payment === 'failed' || order.payment === 'expired' ? 'failed' : order.payment === 'refunded' ? 'reversed'
          : order.paidAt && order.payment !== 'refund-pending' ? 'paid' : 'pending';
        items.push(entry('sale', state, amount));
        if (!paymentRef) continue;
        const settled = await seller.settlement(order, paymentRef).catch(() => undefined);
        if (!settled) continue;
        if (settled.applicationFeeRef && order.connectFeeMinor) {
          const netFee = Math.max(0, order.connectFeeMinor - (settled.returnedFeeMinor ?? 0));
          items.push(entry('fee', netFee ? 'paid' : 'reversed', netFee));
        }
        if (settled.refundedMinor) items.push(entry('refund', 'paid', settled.refundedMinor));
        if (settled.disputed) items.push(entry('dispute', 'open', amount));
        if (settled.payoutRef && settled.sellerNetMinor !== undefined && settled.sellerNetMinor >= 0) {
          items.push(entry('payout', 'paid', settled.sellerNetMinor));
        }
      }
      return { status: 200, body: paginateById(items, Number(query.limit ?? 30),
        typeof query.cursor === 'string' ? query.cursor : undefined, ['seller-settlements', teamId, query.orderId ?? null]) };
    }),
  ];

  const onboarding = bindProtectedOperation(contract, context, 'beginSellerOnboarding', async ({ operator, path, headers, body }) => {
    const teamId = String(path.teamId);
    const seller = await owner(operator.person.id, teamId);
    if (!seller) return { status: 404 };
    if ((body as components['schemas']['FlowStart']).continuation !== 'seller') return { status: 422 };
    const directory = await store.readTeamDirectory(operator.person.id);
    const team = directory.find(row => row.team.id === teamId);
    if (!team) return { status: 404 };
    const binding = await store.getMarketplaceSellerScope(teamId);
    if (binding && binding.scope !== seller.provider.scope) return { status: 409 };
    if ((await seller.status()).state === 'restricted') return { status: 409, reason: 'Review the approved Stripe account’s restrictions.' };
    const id = createHash('sha256').update(JSON.stringify([teamId, headers.get('Idempotency-Key')])).digest('hex');
    const link = await seller.onboardFlow(team.team.name, 'platfolio-onboard-' + id, 'seller');
    if (!link.expiresAt || Date.parse(link.expiresAt) <= Date.now()) return { status: 409, reason: 'Open a new Stripe onboarding link.' };
    if (!await store.setMarketplaceSellerScope(teamId, seller.provider.scope, true)) return { status: 409 };
    return { status: 200, body: { id, ...link } };
  });
  return { reads, writes: [onboarding] };
}
