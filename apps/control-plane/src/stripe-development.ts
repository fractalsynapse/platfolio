import { invoiceForStripePayment, readStripeInvoicePayment, stripeRef as reference } from './stripe-invoice-payment.ts';
import { z } from 'zod';
import {
  developmentCycle, type DevelopmentPrice, type DevelopmentSubscription,
  type MarketplacePaymentEvent, type DevelopmentPeriod,
} from '@platfolio/contracts';
import { stripePriorityCreditPrice } from './stripe-catalog.ts';
import { workspacePaths } from './provider-return-paths.ts';
import { stripeConnection, stripeTestClockSchema, verifySandboxClockCustomer, type StripeCheckoutConfig } from './stripe-checkout.ts';

const metadata = z.object({
  platfolio_development: z.uuid(),
  platfolio_scope: z.string(),
});
const toDate = (seconds: number) => new Date(seconds * 1000);

export type StripeDevelopment = ReturnType<typeof stripeDevelopment>;

export function stripeDevelopment(config: StripeCheckoutConfig, fetchImpl: typeof fetch = fetch, clock = Date.now) {
  const catalog = config.checkout?.catalog?.priorityCredits;
  if (!config.development || (config.mode === 'live' && !catalog)) {
    throw new Error('Development subscriptions require a configured Stripe credit program.');
  }
  const { call, verifyAccount } = stripeConnection(config, fetchImpl);
  const live = config.mode === 'live';
  const scope = `stripe:${config.mode}:${config.account}`;
  const creditProgram = config.development;
  const acceptsProject = (projectId: string) => creditProgram.projectId === projectId ||
    Boolean(catalog?.additionalProjects?.some(project => project.projectId === projectId));
  const configuredUnit = creditProgram.prices.find(price => price.unitQuantity === 1);
  const unitPrice = async (): Promise<DevelopmentPrice | undefined> => {
    if (!catalog) return configuredUnit;
    await verifyAccount();
    const stripePriceId = await stripePriorityCreditPrice(call, live, creditProgram.projectId);
    return { stripePriceId, unitQuantity: 1, plan: {
      id: 'priority-credits-v1', title: 'Priority credits', amountMinor: 50, monthlyCredits: 1, currency: 'USD',
    } };
  };

  const initialPrice = async (price: DevelopmentPrice): Promise<DevelopmentPrice | undefined> => {
    if (!catalog || price.unitQuantity === undefined) return;
    await verifyAccount();
    const stripePriceId = await stripePriorityCreditPrice(call, live, creditProgram.projectId, false);
    return { ...price, stripePriceId, plan: { ...price.plan, id: 'priority-credits-first-invoice-v1' } };
  };

  const allowed = z.literal(live);
  const priceSchema = z.object({
    id: reference('price'), active: z.boolean(), livemode: allowed, currency: z.literal('usd'),
    unit_amount: z.number().int().positive(), billing_scheme: z.literal('per_unit'),
    recurring: z.object({ interval: z.literal('month'), interval_count: z.literal(1), usage_type: z.literal('licensed') }),
  });
  const sessionSchema = z.object({
    id: z.string().regex(live ? /^cs_live_[A-Za-z0-9]+$/ : /^cs_test_[A-Za-z0-9]+$/), livemode: allowed, mode: z.literal('subscription'),
    client_reference_id: z.string(), metadata, status: z.enum(['open', 'complete', 'expired']),
    subscription: reference('sub').nullish(), url: z.url().nullish(),
  });
  const subscriptionSchema = z.object({
    id: reference('sub'), livemode: allowed, metadata,
    test_clock: z.unknown().optional(),
    billing_cycle_anchor: z.number().int().optional(),
    latest_invoice: z.union([reference('in'), z.object({ id: reference('in') }).passthrough()]).nullish(),
    cancel_at_period_end: z.boolean(), status: z.enum(['incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'paused']),
    items: z.object({ has_more: z.literal(false), data: z.array(z.object({
      id: reference('si'), current_period_end: z.number().int().positive(),
      price: priceSchema, quantity: z.number().int().min(1).max(1000),
    })).length(1) }),
  });
  const invoiceSchema = z.object({
    id: reference('in'), livemode: allowed, status: z.enum(['draft', 'open', 'paid', 'uncollectible', 'void']),
    billing_reason: z.string().nullish(),
    hosted_invoice_url: z.url().nullish(),
    total: z.number(), amount_paid: z.number(), currency: z.literal('usd'),
    parent: z.object({ subscription_details: z.object({ subscription: reference('sub'), metadata }).nullish() }).nullish(),
    lines: z.object({ has_more: z.boolean(), data: z.array(z.object({
      amount: z.number(), quantity: z.number().nullish(),
      period: z.object({ start: z.number().int(), end: z.number().int() }),
      metadata: z.record(z.string(), z.string()).optional(),
      parent: z.object({ type: z.string().optional(), subscription_item_details: z.object({ proration: z.boolean() }).nullish() }).nullish(),
      pricing: z.object({ price_details: z.object({ price: reference('price') }).nullish() }).nullish(),
    })) }),
  });

  async function retrieveSubscription(ref: string, id?: string, expandTestClock = false) {
    const query = expandTestClock ? '?expand%5B%5D=test_clock' : '';
    const parsed = subscriptionSchema.parse(await call('subscriptions/' + reference('sub').parse(ref) + query));
    if (parsed.id !== ref || parsed.metadata.platfolio_scope !== scope ||
        (id && parsed.metadata.platfolio_development !== id)) throw new Error('Stripe subscription coordinates differ.');
    return parsed;
  }

  async function testClockTime(record: DevelopmentSubscription) {
    if (live || record.teamId !== config.development!.testClockTeamId || record.projectId !== config.development!.projectId ||
        record.scope !== scope || !record.subscriptionRef) return;
    await verifyAccount();
    const { test_clock } = await retrieveSubscription(record.subscriptionRef, record.id, true);
    if (test_clock == null) return;
    return toDate(stripeTestClockSchema.parse(test_clock).frozen_time);
  }

  async function verifyPrice(price: DevelopmentPrice) {
    const actual = priceSchema.parse(await call('prices/' + price.stripePriceId));
    if (!actual.active || actual.id !== price.stripePriceId || actual.unit_amount !== (price.unitQuantity === undefined ? price.plan.amountMinor : 50)) {
      throw new Error('The Stripe monthly price differs from the reviewed development offer.');
    }
  }

  function sessionFor(record: DevelopmentSubscription, raw: unknown) {
    const session = sessionSchema.parse(raw);
    if (session.client_reference_id !== record.id || session.metadata.platfolio_development !== record.id ||
        session.metadata.platfolio_scope !== scope || (record.sessionRef && session.id !== record.sessionRef)) {
      throw new Error('Stripe Checkout coordinates differ.');
    }
    return session;
  }

  async function recoverSession(record: DevelopmentSubscription) {
    const since = String(Math.floor(Date.parse(record.createdAt) / 1000) - 60);
    const query = new URLSearchParams({ 'created[gte]': since, limit: '100' });
    const sessions = z.object({ has_more: z.boolean(), data: z.array(z.object({ id: z.string() }).passthrough()) });
    for (let page = 0; page < 5; page++) {
      const result = sessions.parse(await call('checkout/sessions?' + query));
      const match = result.data.find((row) => row.client_reference_id === record.id);
      if (match) return sessionFor(record, match);
      if (!result.has_more) return;
      const cursor = result.data.at(-1)?.id;
      if (!cursor) break;
      query.set('starting_after', cursor);
    }
    throw new Error('Development Checkout lookup did not complete.');
  }

  async function start(record: DevelopmentSubscription) {
    await verifyAccount();
    if (record.sessionRef) return sessionFor(record, await call('checkout/sessions/' + record.sessionRef));
    const start = Date.parse(record.startsAt);
    const created = Date.parse(record.createdAt);
    const expires = Math.min(created + 23 * 3_600_000, start - 60_000);
    if (expires - clock() < 30 * 60_000) {
      const session = await recoverSession(record);
      if (session || expires <= clock()) return session;
      throw new Error('The Checkout window is closing. Retry after it ends.');
    }
    await verifyPrice(record.next);
    const { testClockCustomerId, testClockTeamId } = config.development!;
    const customer = testClockCustomerId && record.teamId === testClockTeamId ? await verifySandboxClockCustomer(testClockCustomerId, call) : undefined;
    const returnTo = new URL(workspacePaths.developmentForTeam(record.teamId), config.siteOrigin).href;
    return sessionFor(record, await call('checkout/sessions', new URLSearchParams({
      mode: 'subscription', client_reference_id: record.id, success_url: returnTo, cancel_url: returnTo,
      ...(customer ? { customer } : {}),
      expires_at: String(Math.floor(expires / 1000)), payment_method_collection: 'always',
      'payment_method_types[0]': 'card', 'automatic_tax[enabled]': 'false', 'adaptive_pricing[enabled]': 'false',
      'line_items[0][price]': record.next.stripePriceId, 'line_items[0][quantity]': String(record.next.unitQuantity ?? 1),
      'subscription_data[billing_cycle_anchor]': String(Math.floor(start / 1000)),
      'subscription_data[proration_behavior]': 'none',
      'metadata[platfolio_development]': record.id, 'metadata[platfolio_scope]': scope,
      'subscription_data[metadata][platfolio_development]': record.id, 'subscription_data[metadata][platfolio_scope]': scope,
    }), 'platfolio-development-' + record.id));
  }

  async function startInvoice(record: DevelopmentSubscription, saveCustomer: (customerRef: string) => Promise<void>) {
    const initial = record.initialInvoice;
    if (!initial || !catalog || record.scope !== scope) throw new Error('A reviewed first credit invoice is required.');
    await verifyAccount();
    const cycle = developmentCycle(new Date(record.startsAt));
    let subscriptionRef = record.subscriptionRef;
    let invoiceRef = initial.invoiceRef;
    if (!subscriptionRef || !invoiceRef) {
      await verifyPrice(record.next);
      const customerShape = z.object({ id: reference('cus'), livemode: allowed, metadata });
      let customerRef = initial.customerRef;
      if (!customerRef) {
        const existing = z.object({ has_more: z.literal(false), data: z.array(customerShape).max(1) })
          .parse(await call('customers/search?' + new URLSearchParams({
            query: `metadata['platfolio_development']:'${record.id}'`, limit: '2',
          }))).data[0];
        if (!existing && clock() >= Date.parse(cycle.cycleEnd)) return;
        const clockCustomer = creditProgram.testClockTeamId === record.teamId ? creditProgram.testClockCustomerId : undefined;
        if (clockCustomer && !live) {
          customerRef = await verifySandboxClockCustomer(clockCustomer, call);
        } else {
          const customer = existing ?? customerShape.parse(await call('customers', new URLSearchParams({
            description: 'Platfolio Priority credits', 'metadata[platfolio_development]': record.id,
            'metadata[platfolio_scope]': scope,
          }), 'platfolio-credit-customer-' + record.id));
          if (customer.metadata.platfolio_development !== record.id || customer.metadata.platfolio_scope !== scope) {
            throw new Error('Stripe returned a different credit customer.');
          }
          customerRef = customer.id;
        }
        await saveCustomer(customerRef);
      }

      // Read after a lost response before attempting another provider write. This also
      // recovers a subscription created before the UTC boundary or idempotency window.
      const listed = z.object({ has_more: z.literal(false), data: z.array(z.object({ metadata: z.unknown() }).passthrough()) })
        .parse(await call('subscriptions?' + new URLSearchParams({
          customer: customerRef, status: 'all', 'created[gte]': String(Math.floor(Date.parse(record.createdAt) / 1000) - 60), limit: '100',
        })));
      const matches = listed.data.filter(row => metadata.safeParse(row.metadata).data?.platfolio_development === record.id);
      if (matches.length > 1) throw new Error('Multiple Stripe subscriptions match the same reviewed terms.');
      const observed = matches[0] ? subscriptionSchema.parse(matches[0]) : undefined;
      if (!observed && clock() >= Date.parse(cycle.cycleEnd)) return;
      const subscription = observed ?? subscriptionSchema.parse(await call('subscriptions', new URLSearchParams({
        customer: customerRef, 'items[0][price]': record.next.stripePriceId,
        'items[0][quantity]': String(record.next.unitQuantity),
        trial_end: String(Date.parse(cycle.cycleEnd) / 1000), payment_behavior: 'default_incomplete',
        'trial_settings[end_behavior][missing_payment_method]': 'cancel',
        'payment_settings[save_default_payment_method]': 'on_subscription',
        'payment_settings[payment_method_types][0]': 'card',
        'add_invoice_items[0][price]': initial.price.stripePriceId,
        'add_invoice_items[0][quantity]': String(initial.price.unitQuantity),
        'add_invoice_items[0][period][start][type]': 'timestamp',
        'add_invoice_items[0][period][start][timestamp]': String(Date.parse(cycle.cycleStart) / 1000),
        'add_invoice_items[0][period][end][type]': 'timestamp',
        'add_invoice_items[0][period][end][timestamp]': String(Date.parse(cycle.cycleEnd) / 1000),
        'add_invoice_items[0][metadata][platfolio_initial_credit_month]': cycle.cycleStart,
        'metadata[platfolio_development]': record.id, 'metadata[platfolio_scope]': scope,
        'expand[0]': 'latest_invoice',
      }), 'platfolio-credit-subscription-' + record.id));
      if (subscription.metadata.platfolio_scope !== scope || subscription.metadata.platfolio_development !== record.id ||
          subscription.billing_cycle_anchor !== Date.parse(cycle.cycleEnd) / 1000 ||
          subscription.items.data[0]?.price.id !== record.next.stripePriceId ||
          subscription.items.data[0]?.quantity !== record.next.unitQuantity) {
        throw new Error('Stripe returned different credit subscription terms.');
      }
      subscriptionRef = subscription.id;
      // Recover the initial invoice even when Stripe has already produced a renewal.
      const latestInvoice = typeof subscription.latest_invoice === 'string' ? subscription.latest_invoice : subscription.latest_invoice?.id;
      const first = observed ? z.object({ has_more: z.boolean(), data: z.array(invoiceSchema.partial({ lines: true })) })
        .parse(await call('invoices?' + new URLSearchParams({
          subscription: subscription.id, 'created[lte]': String(Date.parse(cycle.cycleEnd) / 1000 - 1), limit: '2',
        }))).data.find(row => row.billing_reason === 'subscription_create')?.id : latestInvoice;
      if (!first) throw new Error('The Stripe credit subscription has no original invoice.');
      invoiceRef = first;
    }
    const invoice = invoiceSchema.parse(await call('invoices/' + invoiceRef));
    const parent = invoice.parent?.subscription_details;
    const line = developmentInvoiceLine(invoice, record);
    if (invoice.id !== invoiceRef || parent?.subscription !== subscriptionRef ||
        parent.metadata.platfolio_development !== record.id || parent.metadata.platfolio_scope !== scope ||
        invoice.total !== initial.price.plan.amountMinor || line?.priceRef !== initial.price.stripePriceId ||
        line.quantity !== initial.price.unitQuantity) throw new Error('Stripe returned different first invoice terms.');
    const link = invoice.hosted_invoice_url && URL.parse(invoice.hosted_invoice_url);
    const url = invoice.status === 'open' && clock() < Date.parse(cycle.cycleEnd) && link &&
      link.origin === 'https://invoice.stripe.com' && !link.username && !link.password ? link.href : undefined;
    return { invoiceRef, subscriptionRef, invoice, url };
  }

  async function change(record: DevelopmentSubscription, next: DevelopmentPrice | undefined, expectedPeriod?: string,
    idempotencyKey?: string) {
    await verifyAccount();
    if (!record.subscriptionRef) throw new Error('Finish Checkout before changing renewal.');
    const actual = await retrieveSubscription(record.subscriptionRef, record.id);
    const item = actual.items.data[0]!;
    if (expectedPeriod && toDate(item.current_period_end).toISOString() !== expectedPeriod) throw new Error('Stripe advanced the billing period. Review the change again.');
    if (!['active', 'past_due', 'trialing'].includes(actual.status)) throw new Error('This Stripe subscription cannot renew.');
    if (item.current_period_end * 1000 - clock() < 60_000) throw new Error('The billing period is closing. Retry after renewal.');
    if (next) await verifyPrice(next);
    const body = next ? new URLSearchParams({
      'items[0][id]': item.id, 'items[0][price]': next.stripePriceId, 'items[0][quantity]': String(next.unitQuantity ?? 1),
      proration_behavior: 'none', cancel_at_period_end: 'false',
    }) : new URLSearchParams({ proration_behavior: 'none', cancel_at_period_end: 'true' });
    const updated = subscriptionSchema.parse(await call('subscriptions/' + actual.id, body, idempotencyKey));
    if (updated.id !== actual.id || updated.metadata.platfolio_development !== record.id ||
        updated.metadata.platfolio_scope !== scope || updated.cancel_at_period_end !== !next ||
        (next && (updated.items.data[0]?.price.id !== next.stripePriceId ||
          updated.items.data[0]?.quantity !== (next.unitQuantity ?? 1)))) throw new Error('Stripe did not confirm renewal settings.');
    return updated;
  }

  async function resolve(event: MarketplacePaymentEvent) {
    if (event.scope !== scope) return;
    await verifyAccount();
    switch (event.billingResource ?? event.resource) {
      case 'session': {
        const raw = await call('checkout/sessions/' + event.reference);
        const parsed = sessionSchema.safeParse(raw);
        if (parsed.success && parsed.data.id === event.reference && parsed.data.metadata.platfolio_scope === scope) {
          return { id: parsed.data.metadata.platfolio_development, session: parsed.data };
        }
        return;
      }
      case 'invoice': {
        const raw = await call('invoices/' + event.reference);
        const invoice = invoiceSchema.safeParse(raw);
        if (!invoice.success || invoice.data.id !== event.reference) return;
        const parent = invoice.data.parent?.subscription_details;
        if (parent?.metadata.platfolio_scope === scope) {
          return { id: parent.metadata.platfolio_development, invoice: invoice.data, subscriptionRef: parent.subscription };
        }
        return;
      }
      case 'subscription': {
        const raw = await call('subscriptions/' + event.reference);
        const parsed = subscriptionSchema.safeParse(raw);
        if (parsed.success && parsed.data.id === event.reference && parsed.data.metadata.platfolio_scope === scope) {
          return { id: parsed.data.metadata.platfolio_development, subscriptionRef: parsed.data.id };
        }
        return;
      }
      case 'payment': {
        const invoice = await invoiceForStripePayment(call, event.reference, live);
        if (invoice) return resolve({ ...event, billingResource: 'invoice', reference: invoice });
      }
    }
  }

  async function invoicePayment(invoice: NonNullable<NonNullable<Awaited<ReturnType<StripeDevelopment['resolve']>>>['invoice']>, plan: DevelopmentPrice) {
    if (invoice.total !== plan.plan.amountMinor) throw new Error('The Stripe invoice differs from the reviewed development price.');
    if (invoice.status !== 'paid') return { payment: 'unpaid' as const, ...(plan.unitQuantity === undefined ? {} : { netPaidCredits: 0 }) };
    if (invoice.amount_paid !== plan.plan.amountMinor) throw new Error('The development invoice was not fully paid.');
    const remaining = await readStripeInvoicePayment(call, invoice.id, invoice.amount_paid, live);
    return { payment: remaining === 0 ? 'refunded' as const : 'paid' as const,
      ...(plan.unitQuantity === undefined ? {} : { netPaidCredits: Math.floor(remaining / 50) }) };
  }

  async function renewalTerms(record: DevelopmentSubscription) {
    if (!record.subscriptionRef || record.scope !== scope) return;
    await verifyAccount();
    const subscription = await retrieveSubscription(record.subscriptionRef, record.id);
    const item = subscription.items.data[0]!;
    if (!['active', 'past_due', 'trialing'].includes(subscription.status)) return;
    return {
      effectiveAt: toDate(item.current_period_end).toISOString(), renews: !subscription.cancel_at_period_end,
      priceId: item.price.id, quantity: item.quantity,
    };
  }

  async function recoverInvoice(record: DevelopmentSubscription, period: DevelopmentPeriod) {
    if (record.scope !== scope || period.scope !== scope || record.id !== period.subscriptionId ||
        period.payment !== 'unpaid' || !record.subscriptionRef) return;
    await verifyAccount();
    const invoice = invoiceSchema.parse(await call('invoices/' + reference('in').parse(period.invoiceRef)));
    const parent = invoice.parent?.subscription_details;
    if (invoice.id !== period.invoiceRef || parent?.subscription !== record.subscriptionRef ||
        parent.metadata.platfolio_development !== record.id || parent.metadata.platfolio_scope !== scope ||
        invoice.status !== 'open' || invoice.total !== period.price.plan.amountMinor || invoice.amount_paid !== 0) return;
    const line = developmentInvoiceLine(invoice, record);
    if (!line || line.cycleStart !== period.cycleStart || line.cycleEnd !== period.cycleEnd ||
        line.priceRef !== period.price.stripePriceId || line.quantity !== (period.price.unitQuantity ?? 1)) return;
    const link = invoice.hosted_invoice_url && URL.parse(invoice.hosted_invoice_url);
    return link && link.origin === 'https://invoice.stripe.com' && !link.username && !link.password ? link.href : undefined;
  }

  return { scope, config: creditProgram, acceptsProject, unitPrice, hasUnitPrice: Boolean(catalog || configuredUnit), start, startInvoice, initialPrice, immediateFunding: Boolean(catalog), change, resolve, retrieveSubscription, invoicePayment, testClockTime, recoverInvoice, renewalTerms };
}

export function developmentInvoiceLine(invoice: NonNullable<NonNullable<Awaited<ReturnType<StripeDevelopment['resolve']>>>['invoice']>, subscription: DevelopmentSubscription) {
  // Checkout's zero initial invoice precedes the first paid cycle.
  if (invoice.total === 0 && !invoice.amount_paid) return;
  if (subscription.initialInvoice && invoice.billing_reason === 'subscription_create') {
    const { price, invoiceRef } = subscription.initialInvoice;
    const cycle = developmentCycle(new Date(subscription.startsAt));
    const [line] = invoice.lines.data.filter(row => row.amount !== 0);
    const zeroLine = invoice.lines.data.find(row => row.amount === 0);
    if (invoice.lines.has_more || invoice.lines.data.length !== 2 || (invoiceRef && invoice.id !== invoiceRef) ||
        !line || line.parent?.type !== 'invoice_item_details' || !zeroLine ||
        zeroLine.parent?.subscription_item_details?.proration !== false ||
        line.metadata?.platfolio_initial_credit_month !== cycle.cycleStart ||
        line.period.start * 1000 !== Date.parse(cycle.cycleStart) || line.period.end * 1000 !== Date.parse(cycle.cycleEnd) ||
        line.amount !== invoice.total || line.pricing?.price_details?.price !== price.stripePriceId ||
        line.quantity !== price.unitQuantity) throw new Error('The first invoice does not match the reviewed credit month.');
    return { ...cycle, priceRef: price.stripePriceId, quantity: line.quantity! };
  }
  const line = invoice.lines.data[0];
  const priceRef = line?.pricing?.price_details?.price;
  if (invoice.lines.has_more || invoice.lines.data.length !== 1 || !line?.quantity || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 1000 ||
      !priceRef || line.parent?.subscription_item_details?.proration !== false || line.amount !== invoice.total) {
    throw new Error('Expected a single, full-price development subscription line.');
  }
  const { cycleStart, cycleEnd } = developmentCycle(toDate(line.period.start));
  if (cycleStart < subscription.startsAt || Date.parse(cycleStart) !== line.period.start * 1000 ||
      Date.parse(cycleEnd) !== line.period.end * 1000) throw new Error('The invoice does not cover a full development cycle.');
  return { priceRef, cycleStart, cycleEnd, quantity: line.quantity };
}
