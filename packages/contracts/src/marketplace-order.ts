import { MarketplaceCoverageStatusSchema, monthlyCoverage } from './marketplace-coverage-billing.ts';
import { z } from 'zod';
import { MarketplaceOfferRevisionSchema, type MarketplaceOfferRevision } from './marketplace-offer.ts';
import { MarketplacePlatformAcquisitionInputSchema, MarketplacePlatformAcquisitionSchema, type MarketplacePlatformAcquisitionRecord } from './marketplace-release.ts';
import type { AuditEntry, StoreResult } from './persistence.ts';

export const MarketplaceCheckoutInputSchema = z.object({
  requestId: z.uuid(),
  offerId: MarketplaceOfferRevisionSchema.shape.id,
  revision: MarketplaceOfferRevisionSchema.shape.revision,
  purpose: z.enum(['purchase', 'renew-maintenance']),
  expectedTerms: z.object({
    price: z.object({ amountMinor: z.number().int().positive(), currency: z.string().regex(/^[A-Z]{3}$/) }).strict(),
    release: MarketplacePlatformAcquisitionInputSchema.optional(),
  }).strict().optional(),
}).strict();
export type MarketplaceCheckoutInput = z.infer<typeof MarketplaceCheckoutInputSchema>;

export function marketplaceQuoteMatches(quote: MarketplaceOfferRevision, input: MarketplaceCheckoutInput) {
  const expected = input.expectedTerms;
  if (!expected) return true;
  const { offer } = quote;
  if (quote.revision !== input.revision || offer.price.amountMinor !== expected.price.amountMinor ||
      offer.price.currency !== expected.price.currency) return false;
  if (offer.kind !== 'release') return offer.kind === 'service-delivery' && !expected.release;
  return !!expected.release && offer.release.platformId === expected.release.platformId && offer.release.version === expected.release.version &&
    offer.release.descriptorDigest === expected.release.descriptorDigest;
}

const ReceiptSchema = MarketplacePlatformAcquisitionSchema.pick({ id: true, teamId: true, acquiredAt: true }).strict();
const FulfillmentSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('pending') }).strict(),
  z.object({ state: z.literal('withheld') }).strict(),
  z.object({ state: z.literal('fulfilled'), through: z.iso.datetime(), receipt: ReceiptSchema.optional() }).strict(),
]);

export const MarketplaceOrderSchema = z.object({
  id: z.uuid(), buyerTeamId: z.string().min(1), quote: MarketplaceOfferRevisionSchema,
  purpose: MarketplaceCheckoutInputSchema.shape.purpose, createdAt: z.iso.datetime(),
  payment: z.enum(['awaiting-payment', 'failed', 'expired', 'paid', 'refund-pending', 'partially-refunded', 'refunded']),
  paidAt: z.iso.datetime().optional(), fulfillment: FulfillmentSchema,
  connectFeeMinor: z.number().int().positive().optional(),
  renewal: MarketplaceCoverageStatusSchema.optional(),
}).strict();
export type MarketplaceOrder = z.infer<typeof MarketplaceOrderSchema>;

export const MarketplaceSellerSaleSchema = z.object({
  id: MarketplaceOrderSchema.shape.id, title: z.string(), createdAt: MarketplaceOrderSchema.shape.createdAt,
  amountMinor: z.number().int().positive(), currency: z.literal('USD'), feeMinor: z.number().int().positive(),
  payment: MarketplaceOrderSchema.shape.payment,
  settlement: z.object({
    state: z.enum(['pending', 'available', 'paid-out', 'unavailable']),
    stripeFeeMinor: z.number().int().optional(), sellerNetMinor: z.number().int().optional(),
    refundedMinor: z.number().int().nonnegative().optional(), returnedFeeMinor: z.number().int().nonnegative().optional(),
    payoutRef: z.string().optional(), disputed: z.boolean().optional(),
    chargeRef: z.string().optional(), balanceRef: z.string().optional(), applicationFeeRef: z.string().optional(),
    applicationFeeRefundRefs: z.array(z.string()).optional(),
  }).strict().optional(),
}).strict();

export const MarketplaceCheckoutSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('order'), order: MarketplaceOrderSchema, checkoutUrl: z.string().url().optional() }).strict(),
  z.object({ state: z.literal('acquired'), receipt: ReceiptSchema }).strict(),
  z.object({ state: z.literal('covered'), release: MarketplacePlatformAcquisitionInputSchema }).strict(),
  z.object({ state: z.literal('entitled'), through: z.iso.datetime() }).strict(),
]);
export type MarketplaceCheckout = z.infer<typeof MarketplaceCheckoutSchema>;

export const marketplacePaymentRef = z.string().min(1).max(240);
const coordinates = { orderId: z.uuid(), sessionRef: marketplacePaymentRef };
export const MarketplacePaymentObservationSchema = z.discriminatedUnion('status', [
  z.object({ ...coordinates, status: z.enum(['awaiting-payment', 'failed', 'expired']) }).strict(),
  z.object({ ...coordinates, status: z.enum(['paid', 'refund-pending', 'partially-refunded', 'refunded']),
    paymentRef: marketplacePaymentRef, paidAt: z.iso.datetime(), amountMinor: z.number().int().positive(), currency: z.string().regex(/^[A-Z]{3}$/),
    refundedMinor: z.number().int().nonnegative().optional() }).strict(),
]);
export type MarketplacePaymentObservation = z.infer<typeof MarketplacePaymentObservationSchema>;

export interface MarketplaceOrderRecord {
  order: MarketplaceOrder;
  sessionRef?: string;
  paymentRef?: string;
  providerScope?: string;
}

export interface MarketplaceSellerBinding { scope: string; enabled: boolean }

export function marketplaceConnectFee({ offer }: MarketplaceOfferRevision) {
  return offer.kind !== 'service' && offer.connectedSeller ? Math.round(offer.price.amountMinor / 10) : undefined;
}

export interface MarketplacePaymentEvent {
  scope: string;
  eventId: string;
  resource: 'session' | 'payment';
  billingResource?: 'invoice' | 'subscription';
  reference: string;
}

export interface MarketplacePaymentWork extends MarketplacePaymentEvent { attempts: number }
export interface MarketplacePaymentTarget { buyerTeamId: string; orderId: string; sessionRef: string }

/** Each adapter instance is scoped to one processor account and mode. Session creation must reuse the order ID as its idempotency key. */
export interface MarketplaceCheckoutProvider {
  readonly scope: string;
  start(order: MarketplaceOrder, existingSessionRef?: string): Promise<{ sessionRef: string; url?: string }>;
  read(sessionRef: string, order: MarketplaceOrder): Promise<MarketplacePaymentObservation>;
  verifyEvent(body: Uint8Array, signature: string): Promise<MarketplacePaymentEvent | null | undefined>;
  resolveEvent(event: MarketplacePaymentEvent): Promise<MarketplacePaymentTarget | undefined>;
}

export function marketplaceOrderProject({ offer }: MarketplaceOfferRevision): string {
  return offer.kind === 'release' ? offer.release.platformId : offer.projectId;
}

export function marketplaceOrderOpen({ payment, fulfillment }: MarketplaceOrder): boolean {
  return payment === 'awaiting-payment' || (['paid', 'partially-refunded', 'refund-pending'].includes(payment) && fulfillment.state === 'pending');
}

export function marketplaceOrderAudit(order: MarketplaceOrder, event: 'created' | 'payment' | 'fulfilled', actorRef?: string): Omit<AuditEntry, 'id' | 'at'> {
  return { actorKind: actorRef ? 'user' : 'system', actorRef: actorRef ?? 'marketplace', action: `marketplace.order.${event}`,
    target: order.id, detail: { teamId: order.buyerTeamId, payment: order.payment } };
}

export function marketplaceCheckoutAccess(quote: MarketplaceOfferRevision, purpose: MarketplaceCheckoutInput['purpose'],
  receipt: MarketplacePlatformAcquisitionRecord | undefined, through: string | undefined): StoreResult<MarketplaceCheckout | undefined> {
  const { offer } = quote;
  if (offer.kind !== 'release') {
    if (purpose === 'renew-maintenance') return { ok: false, code: 'conflict', reason: 'Choose purchase for a project service.' };
    return { ok: true, value: through && offer.kind === 'service' ? { state: 'entitled', through } : undefined };
  }
  if (offer.coverageInterval === 'month') return { ok: true, value: through ? { state: 'covered', release: offer.release } : undefined };
  if (offer.releaseAccessOnly && purpose === 'renew-maintenance') return { ok: false, code: 'conflict', reason: 'Choose a maintenance offer to renew coverage.' };
  if (purpose === 'renew-maintenance' && !receipt) return { ok: false, code: 'conflict', reason: 'Acquire this release before renewing maintenance.' };
  if (receipt && (purpose === 'purchase' || through)) return { ok: true, value: { state: 'acquired', receipt } };
  return { ok: true, value: through ? { state: 'covered', release: offer.release } : undefined };
}

export function applyMarketplacePayment(record: MarketplaceOrderRecord, evidence: MarketplacePaymentObservation): StoreResult<MarketplaceOrderRecord> {
  const { order, sessionRef } = record;
  const { status } = evidence;
  const captured = 'paymentRef' in evidence;
  const price = order.quote.offer.price;
  if (!sessionRef || sessionRef !== evidence.sessionRef || order.id !== evidence.orderId ||
      (captured && (price.amountMinor !== evidence.amountMinor || price.currency !== evidence.currency ||
        (record.paymentRef && (record.paymentRef !== evidence.paymentRef || order.paidAt !== new Date(evidence.paidAt).toISOString()))))) {
    return { ok: false, code: 'conflict', reason: 'The processor session, payment, or price differs from this order. Review the processor record.' };
  }
  if (order.payment === 'failed' || order.payment === 'expired') {
    return captured ? { ok: false, code: 'conflict', reason: 'The processor reported payment for a closed checkout. Review the processor record.' }
      : { ok: true, value: record };
  }
  if (order.payment === 'refunded' || (!captured && record.paymentRef) ||
      (status === 'paid' && order.payment === 'partially-refunded')) return { ok: true, value: record };
  const withheld = (status === 'failed' || status === 'expired' || status === 'refunded') && order.fulfillment.state === 'pending';
  return { ok: true, value: { ...record, ...(captured ? { paymentRef: evidence.paymentRef } : {}), order: { ...order,
    payment: status, ...(captured ? { paidAt: new Date(evidence.paidAt).toISOString() } : {}),
    fulfillment: withheld ? { state: 'withheld' } : order.fulfillment } } };
}

export function marketplaceOrderTerm(order: MarketplaceOrder): string | undefined {
  if (order.fulfillment.state !== 'pending' || !order.paidAt || !['paid', 'partially-refunded'].includes(order.payment)) return;
  if (monthlyCoverage(order)) return order.renewal?.paidThrough;
  const through = new Date(order.paidAt);
  const { offer } = order.quote;
  if (offer.kind === 'release') through.setUTCDate(through.getUTCDate() + (offer.releaseAccessOnly ? 0 : offer.maintenanceDays));
  else {
    const day = through.getUTCDate();
    through.setUTCMonth(through.getUTCMonth() + 1, 1);
    const last = new Date(through);
    last.setUTCMonth(last.getUTCMonth() + 1, 0);
    through.setUTCDate(Math.min(day, last.getUTCDate()));
  }
  return through.toISOString();
}
