import { z } from 'zod';
import { monthlyCoverage, type MarketplaceCoverageInvoice, type MarketplaceCoverageStatus, type MarketplaceOrder,
  type MarketplaceOrderRecord, type MarketplacePaymentEvent, type Store } from '@platfolio/contracts';
import { invoiceForStripePayment, readStripeInvoicePayment, stripeFullList, stripeRef } from './stripe-invoice-payment.ts';
import { stripeConnection, type StripeCheckoutConfig } from './stripe-checkout.ts';

const scopeDetails = z.object({
  platfolio_order: z.uuid(), platfolio_buyer: z.string().min(1), platfolio_offer: z.uuid(),
  platfolio_revision: z.string(), platfolio_scope: z.string(), platfolio_coverage: z.literal('monthly'),
});
type Scope = z.infer<typeof scopeDetails>;

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

export function stripeCoverage(config: StripeCheckoutConfig, fetchProvider: typeof fetch = fetch) {
  if (config.mode === 'live' && !config.checkout?.catalog) return;
  const { call, verifyAccount } = stripeConnection(config, fetchProvider);
  const live = config.mode === 'live';
  const scope = `stripe:${config.mode}:${config.account}`;

  const price = z.object({ id: stripeRef('price'), livemode: z.literal(live), currency: z.literal('usd'),
    unit_amount: z.number().int().positive(), billing_scheme: z.literal('per_unit'),
    recurring: z.object({ interval: z.literal('month'), interval_count: z.literal(1), usage_type: z.literal('licensed') }) });
  const subscription = z.object({
    id: stripeRef('sub'), livemode: z.literal(live), metadata: scopeDetails,
    cancel_at_period_end: z.boolean(), status: z.enum(['incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'paused']),
    items: stripeFullList(z.object({ quantity: z.literal(1), price, current_period_start: z.number().int().positive(),
      current_period_end: z.number().int().positive() })),
  });
  const invoice = z.object({
    id: stripeRef('in'), livemode: z.literal(live), status: z.enum(['draft', 'open', 'paid', 'uncollectible', 'void']),
    collection_method: z.literal('charge_automatically'), currency: z.literal('usd'), total: z.number().int().positive(), amount_paid: z.number().int().nonnegative(),
    hosted_invoice_url: z.url().nullish(), status_transitions: z.object({ paid_at: z.number().int().positive().nullish() }),
    parent: z.object({ subscription_details: z.object({ subscription: stripeRef('sub'), metadata: scopeDetails }) }),
    lines: stripeFullList(z.object({ amount: z.number().int().positive(), quantity: z.literal(1),
      period: z.object({ start: z.number().int().positive(), end: z.number().int().positive() }),
      parent: z.object({ subscription_item_details: z.object({ proration: z.literal(false) }) }),
      pricing: z.object({ price_details: z.object({ price: stripeRef('price') }) }),
    })),
  });
  const session = z.object({
    id: z.string().regex(live ? /^cs_live_[A-Za-z0-9]+$/ : /^cs_test_[A-Za-z0-9]+$/), mode: z.literal('subscription'), livemode: z.literal(live),
    status: z.literal('complete'), subscription: stripeRef('sub'), client_reference_id: z.uuid(),
    amount_total: z.number().int().positive(), currency: z.literal('usd'),
    metadata: scopeDetails.omit({ platfolio_coverage: true }),
  });

  function assertMetadata(saved: MarketplaceOrder, meta: Omit<Scope, 'platfolio_coverage'>) {
    if (!monthlyCoverage(saved) || saved.connectFeeMinor || saved.id !== meta.platfolio_order || saved.buyerTeamId !== meta.platfolio_buyer ||
        saved.quote.id !== meta.platfolio_offer || String(saved.quote.revision) !== meta.platfolio_revision || meta.platfolio_scope !== scope) {
      throw new Error('The Stripe subscription differs from the saved buyer terms.');
    }
  }

  async function observed(ref: string, record: MarketplaceOrderRecord) {
    await verifyAccount();
    const item = subscription.parse(await call('subscriptions/' + stripeRef('sub').parse(ref)));
    assertMetadata(record.order, item.metadata);
    const line = item.items.data[0];
    if (item.id !== ref || item.items.data.length !== 1 || !line || line.price.unit_amount !== record.order.quote.offer.price.amountMinor ||
        record.order.quote.offer.price.currency !== 'USD' || line.current_period_end <= line.current_period_start) {
      throw new Error('Stripe renewal terms differ from the saved order.');
    }
    if (record.order.renewal && record.order.renewal.subscriptionRef !== item.id) throw new Error('The subscription binding changed.');
    const state = item.status === 'canceled' || item.status === 'incomplete_expired' ? 'ended'
      : item.cancel_at_period_end ? 'ending' : item.status === 'active' ? 'renewing'
      : ['past_due', 'unpaid', 'paused'].includes(item.status) ? 'past_due' : 'pending';
    const result: MarketplaceCoverageStatus = { subscriptionRef: item.id, state,
      ...(state === 'renewing' ? { nextChargeAt: iso(line.current_period_end) } : {}) };
    return { result, line, item };
  }

  async function binding(ref: string, record: MarketplaceOrderRecord, sessionRef?: string) {
    if (sessionRef && record.sessionRef && record.sessionRef !== sessionRef) throw new Error('The checkout binding changed.');
    const expected = sessionRef ?? record.sessionRef;
    const entries = expected ? [await call('checkout/sessions/' + expected)] : stripeFullList(z.unknown()).parse(await call(
      'checkout/sessions?' + new URLSearchParams({ subscription: ref, limit: '2' }))).data;
    if (entries.length !== 1) throw new Error('Stripe subscription could not be matched to one checkout.');
    const checked = session.parse(entries[0]);
    assertMetadata(record.order, checked.metadata);
    if (expected && expected !== checked.id || checked.subscription !== ref || checked.client_reference_id !== record.order.id ||
        checked.amount_total !== record.order.quote.offer.price.amountMinor) throw new Error('Stripe Checkout differs from the saved order.');
    return checked.id;
  }

  async function checkedInvoice(fact: z.infer<typeof invoice>, record: MarketplaceOrderRecord,
    evidence: Awaited<ReturnType<typeof observed>>): Promise<MarketplaceCoverageInvoice> {
    assertMetadata(record.order, fact.parent.subscription_details.metadata);
    const line = fact.lines.data[0];
    const amount = record.order.quote.offer.price.amountMinor;
    if (!line || fact.lines.data.length !== 1 || fact.parent.subscription_details.subscription !== evidence.item.id ||
        fact.total !== amount || line.amount !== amount || line.pricing.price_details.price !== evidence.line.price.id ||
        line.period.end <= line.period.start) throw new Error('The Stripe invoice does not cover the saved monthly offer.');
    const start = iso(line.period.start);
    const end = iso(line.period.end);
    let state: MarketplaceCoverageInvoice['state'] = fact.status === 'draft' ? 'pending' : fact.status;
    let paidAt: string | undefined;
    if (fact.status === 'paid') {
      if (!fact.status_transitions.paid_at || fact.amount_paid !== amount) throw new Error('Stripe did not confirm invoice payment.');
      paidAt = iso(fact.status_transitions.paid_at);
      if (!await readStripeInvoicePayment(call, fact.id, amount, live)) state = 'refunded';
    }
    const link = fact.status === 'open' && fact.hosted_invoice_url ? URL.parse(fact.hosted_invoice_url) : undefined;
    const recovery = link?.origin === 'https://invoice.stripe.com' && !link.username && !link.password ? link.href : undefined;
    return { id: fact.id, state, start, end, ...(paidAt ? { paidAt } : {}), ...(recovery ? { recovery } : {}) };
  }

  async function reconcile(store: Pick<Store, 'getMarketplaceOrder' | 'withMarketplacePaymentExecution' |
    'recordMarketplaceCheckoutSession' | 'recordMarketplaceCoverage' | 'fulfillMarketplaceOrder'>, event: MarketplacePaymentEvent) {
    if (event.scope !== scope) return;
    await verifyAccount();
    let invoiceRef: string | undefined;
    let sessionRef: string | undefined;
    let subRef: string | undefined;
    let meta: Omit<Scope, 'platfolio_coverage'> | undefined;
    if (event.resource === 'session') {
      const parsed = session.safeParse(await call('checkout/sessions/' + event.reference));
      if (!parsed.success || parsed.data.id !== event.reference) return;
      sessionRef = parsed.data.id;
      subRef = parsed.data.subscription;
      meta = parsed.data.metadata;
    } else if (event.billingResource === 'subscription') {
      const parsed = subscription.safeParse(await call('subscriptions/' + event.reference));
      if (!parsed.success || parsed.data.id !== event.reference) return;
      subRef = parsed.data.id;
      meta = parsed.data.metadata;
    } else {
      invoiceRef = event.billingResource === 'invoice' ? event.reference : await invoiceForStripePayment(call, event.reference, live);
      if (!invoiceRef) return;
      const parsed = invoice.safeParse(await call('invoices/' + invoiceRef));
      if (!parsed.success || parsed.data.id !== invoiceRef) return;
      ({ subscription: subRef, metadata: meta } = parsed.data.parent.subscription_details);
    }
    if (meta.platfolio_scope !== scope) return false;
    const current = await store.getMarketplaceOrder(meta.platfolio_buyer, meta.platfolio_order);
    // Legacy payments and development subscriptions use their own reconcilers.
    if (!current || !monthlyCoverage(current.order)) return;
    assertMetadata(current.order, meta);
    return await store.withMarketplacePaymentExecution(current.order.id, async () => {
      const record = await store.getMarketplaceOrder(current.order.buyerTeamId, current.order.id);
      if (record?.providerScope !== scope) return false;
      const confirmed = await observed(subRef, record);
      const savedSession = await binding(subRef, record, sessionRef);
      if (!record.sessionRef && !(await store.recordMarketplaceCheckoutSession(record.order.buyerTeamId, record.order.id, savedSession)).ok)
        return false;
      let reconciledInvoice: MarketplaceCoverageInvoice | undefined;
      if (invoiceRef) {
        const read = invoice.parse(await call('invoices/' + invoiceRef));
        if (read.id !== invoiceRef) return false;
        reconciledInvoice = await checkedInvoice(read, record, confirmed);
      }
      const saved = await store.recordMarketplaceCoverage(record.order.buyerTeamId, record.order.id, scope, confirmed.result, reconciledInvoice);
      return saved.ok && (await store.fulfillMarketplaceOrder(record.order.buyerTeamId, record.order.id)).ok;
    }) ?? false;
  }

  async function stop(record: MarketplaceOrderRecord, expected: MarketplaceCoverageStatus, requestId: string) {
    if (record.providerScope !== scope || record.order.renewal?.subscriptionRef !== expected.subscriptionRef) return;
    const before = await observed(expected.subscriptionRef, record);
    if (before.result.state === 'ending' || before.result.state === 'ended') return before.result;
    if (before.result.state !== expected.state || before.result.nextChargeAt !== expected.nextChargeAt ||
        record.order.renewal.paidThrough !== expected.paidThrough) return;
    await call('subscriptions/' + before.item.id,
      new URLSearchParams({ cancel_at_period_end: 'true', proration_behavior: 'none' }), 'platfolio-coverage-stop-' + requestId);
    const { result } = await observed(before.item.id, record);
    if (result.state === 'ending' || result.state === 'ended') return result;
  }

  return { scope, reconcile, stop };
}

export type StripeCoverage = NonNullable<ReturnType<typeof stripeCoverage>>;
