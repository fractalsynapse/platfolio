import { z } from 'zod';
import type { MarketplaceOrder } from './marketplace-order.ts';

const period = z.iso.datetime();
export const MarketplaceCoverageStatusSchema = z.object({
  subscriptionRef: z.string().regex(/^sub_[A-Za-z0-9]+$/),
  state: z.enum(['pending', 'renewing', 'past_due', 'ending', 'ended']),
  nextChargeAt: period.optional(),
  paidThrough: period.optional(),
}).strict();
export type MarketplaceCoverageStatus = z.infer<typeof MarketplaceCoverageStatusSchema>;

export const MarketplaceCoverageInvoiceSchema = z.object({
  id: z.string().regex(/^in_[A-Za-z0-9]+$/),
  state: z.enum(['pending', 'open', 'paid', 'void', 'refunded', 'uncollectible']),
  start: period,
  end: period,
  paidAt: period.optional(),
  recovery: z.url().optional(),
}).strict();
export type MarketplaceCoverageInvoice = z.infer<typeof MarketplaceCoverageInvoiceSchema>;

export function monthlyCoverage(order: MarketplaceOrder) {
  return order.quote.offer.kind === 'release' && order.quote.offer.coverageInterval === 'month';
}

export function updateMarketplaceCoverage(order: MarketplaceOrder, status: MarketplaceCoverageStatus,
  invoices: readonly MarketplaceCoverageInvoice[]): MarketplaceOrder {
  const paid = invoices.filter(row => row.state === 'paid' && row.paidAt).sort((a, b) => b.end.localeCompare(a.end));
  const latest = invoices[0];
  const renewal = { ...status };
  let payment = order.payment;
  let paidAt = order.paidAt;
  if (paid.length) {
    renewal.paidThrough = paid[0]!.end;
    paidAt ??= paid.at(-1)!.paidAt;
    payment = 'paid';
  } else if (latest?.state === 'refunded') {
    payment = 'refunded';
  }
  return { ...order, payment, renewal, ...(paidAt ? { paidAt } : {}),
    ...(payment === 'refunded' && order.fulfillment.state === 'pending' ? { fulfillment: { state: 'withheld' } } : {}),
    ...(payment === 'paid' && order.fulfillment.state === 'withheld' ? { fulfillment: { state: 'pending' } } : {}),
  };
}

export function marketplacePaidThrough(order: MarketplaceOrder) {
  if (order.fulfillment.state !== 'fulfilled' || order.payment === 'refunded') return;
  if (order.quote.offer.kind === 'release' && order.quote.offer.releaseAccessOnly) return;
  return monthlyCoverage(order) ? order.renewal?.paidThrough : order.fulfillment.through;
}
