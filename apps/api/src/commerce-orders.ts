import { createHash } from 'node:crypto';
import { projectRelease } from '@platfolio/catalog';
import { developmentCycle, marketplacePlatformDescriptorDigest, MarketplaceCheckoutSchema } from '@platfolio/contracts';
import type { developmentSubscriptions } from '../../control-plane/src/development-subscriptions.ts';
import type { StripeDevelopment } from '../../control-plane/src/stripe-development.ts';
import type { marketplaceCheckout } from '../../control-plane/src/marketplace-checkout.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { InvalidCursor, paginateById, scopedCursor } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { DevelopmentPeriod, MarketplaceCatalogPublication, MarketplaceOfferRevision, MarketplaceOrderRecord } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';
import type { Groups } from './public-operations.ts';
import { bindOperatorReader } from './operator-reader.ts';

export function projectCommerceOrder({ order, sessionRef }: MarketplaceOrderRecord): components['schemas']['Order'] {
  const paymentState = {
    'awaiting-payment': sessionRef ? 'checkout_open' : 'pending',
    failed: 'failed', expired: 'expired', paid: order.fulfillment.state === 'fulfilled' ? 'fulfilled' : 'processing',
    'refund-pending': 'processing', 'partially-refunded': 'partially_refunded', refunded: 'refunded',
  } as const;
  const fulfillment = order.fulfillment.state === 'fulfilled' ? order.fulfillment : undefined;
  const receipt = fulfillment?.receipt;
  const offer = order.quote.offer;
  const paidThrough = offer.kind === 'release' && offer.coverageInterval ? order.renewal?.paidThrough : fulfillment?.through;
  const coverage: components['schemas']['Coverage'] | undefined = offer.kind === 'release' && !offer.releaseAccessOnly && fulfillment ? {
    teamId: order.buyerTeamId, listingId: offer.release.platformId,
    state: order.payment === 'refunded' ? 'revoked' : Date.parse(paidThrough ?? '') <= Date.now() ? 'expired' : 'active',
    ...(order.paidAt ? { startsAt: order.paidAt } : {}), ...(paidThrough ? { endsAt: paidThrough } : {}),
  } : undefined;
  return {
    id: order.id, teamId: order.buyerTeamId, offerId: order.quote.id, offerRevision: order.quote.revision,
    price: { amountMinor: order.quote.offer.price.amountMinor, currency: order.quote.offer.price.currency.toLowerCase() },
    state: paymentState[order.payment],
    ...(receipt ? { receiptId: receipt.id } : {}),
    ...(coverage ? { coverage } : {}),
    ...(order.renewal ? { renewal: { state: order.renewal.state,
      ...(order.renewal.paidThrough ? { paidThrough: order.renewal.paidThrough } : {}),
      ...(order.renewal.nextChargeAt ? { nextChargeAt: order.renewal.nextChargeAt,
        nextCharge: { amountMinor: offer.price.amountMinor, currency: offer.price.currency.toLowerCase() } } : {}),
    } } : {}),
    ...(offer.kind === 'service-delivery' && fulfillment && ['paid', 'partially-refunded'].includes(order.payment)
      ? { serviceDelivery: { rel: 'service', href: offer.deliveryUrl } } : {}),
  };
}

type Schemas = components['schemas'];
export type CreditCheckout = Pick<ReturnType<typeof developmentSubscriptions>, 'begin' | 'canStart' | 'canQuoteQuantity' | 'immediateFunding'> & { projectId: string; scope: string; recoverInvoice: StripeDevelopment['recoverInvoice']; renewalTerms: StripeDevelopment['renewalTerms']; testClockTime: StripeDevelopment['testClockTime'] };
type CheckoutCommands = Pick<ReturnType<typeof marketplaceCheckout>, 'begin' | 'reconcile' | 'canStartQuote'>;

function checkoutRequestId(teamId: string, key: string) {
  const hex = createHash('sha256').update(JSON.stringify(['checkout', teamId, key])).digest('hex');
  return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-5' + hex.slice(13, 16) + '-8' + hex.slice(17, 20) + '-' + hex.slice(20, 32);
}

export function bindCommerceOrders(contract: ProductContract, context: KernelContext, checkout?: CheckoutCommands, paused = true,
  creditProjects: readonly CreditCheckout[] = [], privateRelease?: (teamId: string, quote: MarketplaceOfferRevision) => Promise<MarketplaceCatalogPublication | undefined>) {
  const owner = async (teamId: string, personId: string) => {
    const membership = await context.store.getTeamMember(teamId, personId);
    return membership.ok && membership.value.role === 'owner';
  };
  const offer = async (teamId: string, offerId: string) => {
    const quote = await context.store.getMarketplaceOffer(offerId);
    if (!quote || quote.offer.kind === 'service' || quote.offer.sellerRevisionState === 'draft') return;
    const publications = await context.store.readMarketplaceCatalogPublications();
    if (quote.offer.kind === 'service-delivery') {
      const listingId = quote.offer.projectId;
      if (!publications.some(row => row.platform.id === listingId && row.platform.publisherTeamId === quote.sellerTeamId && row.visibility === 'published')) return;
      const price = { amountMinor: quote.offer.price.amountMinor, currency: quote.offer.price.currency.toLowerCase() };
      return { quote, price, target: undefined, releaseId: undefined };
    }
    const target = quote.offer.release;
    const publication = publications.find(row => row.platform.id === target.platformId && row.descriptor.version === target.version &&
      row.platform.publisherTeamId === quote.sellerTeamId && marketplacePlatformDescriptorDigest(row.descriptor) === target.descriptorDigest)
      ?? await privateRelease?.(teamId, quote);
    if (!publication || publication.visibility === 'retired') return;
    const release = projectRelease(publication);
    return { quote, price: { amountMinor: quote.offer.price.amountMinor, currency: quote.offer.price.currency.toLowerCase() },
      target, releaseId: release.id };
  };

  const creditOfferId = (projectId: string) => 'development-' + projectId;
  const creditByProject = new Map(creditProjects.map(billing => [billing.projectId, billing]));
  const creditByOffer = new Map(creditProjects.map(billing => [creditOfferId(billing.projectId), billing]));
  const creditScope = creditProjects[0]?.scope;
  function creditQuote(development: CreditCheckout, quantity: number, at: Date, firstPurchase = false): Schemas['DevelopmentCreditQuote'] | undefined {
    if (!development.canQuoteQuantity(quantity)) return;
    const { cycleStart, cycleEnd } = developmentCycle(at);
    const monthlyPrice = { amountMinor: 50 * quantity, currency: 'usd' };
    const immediate = firstPurchase && development.immediateFunding;
    return { paidCreditQuantity: quantity, unitAmountMinor: 50, monthlyPrice,
      effectiveAt: immediate ? cycleStart : cycleEnd,
      ...(immediate ? { initialPayment: { amount: monthlyPrice, periodEndsAt: cycleEnd, nextRenewalAt: cycleEnd } } : {}),
    };
  }

  async function scopedSubscription(teamId: string, id: string) {
    if (!creditScope) return;
    const record = await context.store.findDevelopmentSubscription(id, creditScope);
    if (record?.teamId === teamId && creditByProject.get(record.projectId)?.scope === record.scope) return record;
  }

  async function projectInvoice(record: NonNullable<Awaited<ReturnType<typeof scopedSubscription>>>, invoice: DevelopmentPeriod): Promise<Schemas['OrderInvoice']> {
    const development = creditByProject.get(record.projectId);
    const at = await development?.testClockTime(record).catch(() => undefined) ?? new Date();
    const recovery = at.getTime() < Date.parse(invoice.cycleEnd)
      ? await development?.recoverInvoice(record, invoice).catch(() => undefined) : undefined;
    return {
      id: invoice.invoiceRef, state: invoice.payment === 'unpaid' ? 'open' : invoice.payment,
      amount: { amountMinor: invoice.price.plan.amountMinor, currency: 'usd' },
      periodStartsAt: invoice.cycleStart, periodEndsAt: invoice.cycleEnd,
      ...(invoice.late ? { creditFunding: 'reconciliation_required' as const } : {}),
      ...(recovery ? { paymentRecovery: { rel: 'pay_invoice', href: recovery } } : {}),
    };
  }

  async function developmentOrder(teamId: string, orderId: string): Promise<Schemas['Order'] | undefined> {
    const record = await scopedSubscription(teamId, orderId);
    const development = record && creditByProject.get(record.projectId);
    if (!record?.next.unitQuantity || !development) return;
    const at = await development.testClockTime(record) ?? new Date();
    const cycle = developmentCycle(at);
    const invoice = await context.store.getDevelopmentPeriod(teamId, record.projectId, cycle.cycleStart);
    const paid = invoice?.subscriptionId === record.id && invoice.payment === 'paid' && !invoice.late;
    const state = invoice?.subscriptionId === record.id && invoice.payment === 'refunded' ? 'refunded'
      : paid ? 'fulfilled' : record.status === 'checkout' && (record.sessionRef || record.initialInvoice?.invoiceRef) ? 'checkout_open'
        : record.status === 'past-due' ? 'failed' : record.status === 'canceled' ? 'expired' : 'pending';
    const price = { amountMinor: record.next.plan.amountMinor, currency: 'usd' };
    return { id: record.id, teamId, offerId: creditOfferId(record.projectId), offerRevision: 1, price, state,
      ...(paid ? { creditCycleId: cycle.cycleStart.slice(0, 7) } : {}),
      developmentCredits: { paidCreditQuantity: record.next.unitQuantity, unitAmountMinor: 50,
        monthlyPrice: price, effectiveAt: record.startsAt },
    };
  }

  function reject(result: { status: number; body: unknown }): { status: 400 | 404 | 409 | 503; reason: string } {
    const status = result.status;
    const reason = typeof result.body === 'object' && result.body && 'message' in result.body && typeof result.body.message === 'string'
      ? result.body.message : 'Platfolio couldn’t verify this checkout.';
    if (status === 400 || status === 404 || status === 409) return { status, reason };
    return { status: 503 as const, reason };
  }
  const reads = [
    bindOperatorReader(contract, context, 'quoteOffer', async (personId, { path, query }) => {
      const teamId = String(path.teamId);
      if (!await owner(teamId, personId)) return { status: 404 };
      const development = creditByOffer.get(String(path.offerId));
      if (development) {
        const at = new Date();
        const quote = typeof query.paidCreditQuantity === 'number' && creditQuote(development, query.paidCreditQuantity, at, true);
        if (!quote) return { status: 400 };
        const admitted = await context.store.readTeamPriority({ projectId: development.projectId, teamId, personId, now: at.toISOString() });
        if (!admitted) return { status: 404 };
        return { status: 200, body: { offerId: creditOfferId(development.projectId), offerRevision: 1, teamId, price: quote.monthlyPrice,
          eligibility: paused || !development.canStart(teamId, quote.paidCreditQuantity, at) ? 'blocked' : 'eligible', developmentCredits: quote } };
      }
      if (query.paidCreditQuantity !== undefined) return { status: 400 };
      const current = await offer(teamId, String(path.offerId));
      if (!current) return { status: 404 };
      const { quote, price, releaseId } = current;
      const blocked = !checkout || paused || !quote.offer.available || !checkout.canStartQuote(teamId, quote);
      return { status: 200, body: {
        offerId: quote.id, offerRevision: quote.revision, teamId, price, ...(releaseId ? { initialReleaseId: releaseId } : {}),
        eligibility: blocked ? 'blocked' : 'eligible',
        ...(blocked ? { blockers: [{ code: 'provider_unavailable', message: 'This offer is unavailable for checkout.' }] } : {}),
      } };
    }),
    bindOperatorReader(contract, context, 'getOrder', async (personId, { path }) => {
      const teamId = String(path.teamId);
      if (!await owner(teamId, personId)) return { status: 404 };
      const record = await context.store.getMarketplaceOrder(teamId, String(path.orderId));
      const order = record ? projectCommerceOrder(record) : await developmentOrder(teamId, String(path.orderId));
      return order ? { status: 200, body: order } : { status: 404 };
    }),
    bindOperatorReader(contract, context, 'listOrderInvoices', async (personId, { path, query }) => {
      const teamId = String(path.teamId);
      if (!await owner(teamId, personId)) return { status: 404 };
      const id = String(path.orderId);
      const record = await scopedSubscription(teamId, id);
      if (!record) {
        const order = await context.store.getMarketplaceOrder(teamId, id);
        if (!order) return { status: 404 };
        const items = (await context.store.listMarketplaceCoverageInvoices(teamId, id)).map(invoice => ({
          id: invoice.id, state: invoice.state, amount: { amountMinor: order.order.quote.offer.price.amountMinor,
            currency: order.order.quote.offer.price.currency.toLowerCase() }, periodStartsAt: invoice.start, periodEndsAt: invoice.end,
          ...(invoice.recovery ? { paymentRecovery: { rel: 'pay_invoice', href: invoice.recovery } } : {}),
        }));
        return { status: 200, body: paginateById(items, Number(query.limit ?? 30), typeof query.cursor === 'string' ? query.cursor : undefined,
          ['coverage-invoices', teamId, id]) };
      }
      const invoices = await context.store.listDevelopmentPeriods(teamId, record.projectId, record.scope, record.id);
      const page = paginateById(invoices.map(invoice => ({ id: invoice.invoiceRef, invoice })),
        Number(query.limit ?? 30), typeof query.cursor === 'string' ? query.cursor : undefined, ['order-invoices', teamId, id]);
      return { status: 200, body: { ...page, items: await Promise.all(page.items.map(({ invoice }) => projectInvoice(record, invoice))) } };
    }),
    bindOperatorReader(contract, context, 'listSubscriptions', async (personId, { path, query }) => {
      const teamId = String(path.teamId);
      if (!creditProjects.length || !await owner(teamId, personId)) return { status: 404 };
      const projectId = typeof query.projectId === 'string' ? query.projectId : undefined;
      const requested = projectId ? creditByProject.get(projectId) : undefined;
      if (projectId && (!requested || !requested.canQuoteQuantity(1))) return { status: 404 };
      if (requested && !await context.store.readTeamPriority({ projectId: requested.projectId, teamId, personId,
        now: new Date().toISOString() })) return { status: 404 };
      const eligibleProjectIds = requested ? undefined : (await Promise.all(creditProjects.map(async project => {
        if (!project.canQuoteQuantity(1)) return;
        if (await context.store.readTeamPriority({ teamId, personId, projectId: project.projectId, now: new Date().toISOString() })) {
          return project.projectId;
        }
      }))).filter(id => id !== undefined);
      const views = await Promise.all((requested ? [requested] : creditProjects).map(async development => {
        const record = await context.store.getDevelopmentSubscription(teamId, development.projectId);
        if (!record || record.scope !== development.scope) return;
        const at = await development.testClockTime(record) ?? new Date();
        const cycle = developmentCycle(at);
        const current = await context.store.getDevelopmentPeriod(teamId, development.projectId, cycle.cycleStart);
        const active = current?.subscriptionId === record.id && current.payment === 'paid' && !current.late;
        const status = record.status === 'canceled' ? 'ended' : record.status === 'past-due' ? 'past_due'
          : !record.renews ? 'ending' : active || record.status === 'active' ? 'active' : 'pending';
        const renewal = record.next.unitQuantity ? await development.renewalTerms(record).catch(() => undefined) : undefined;
        const nextCreditTerms = record.renews && record.next.unitQuantity ? creditQuote(development, record.next.unitQuantity, at) : undefined;
        const view: Schemas['Subscription'] = {
          id: record.id, projectId: record.projectId, status,
          capacity: active ? current.netPaidCredits ?? current.price.plan.monthlyCredits : 0,
          nextCapacity: record.renews ? record.next.plan.monthlyCredits : 0,
          ...(current?.subscriptionId === record.id && current.payment === 'unpaid' ? { outstandingInvoice: await projectInvoice(record, current) } : {}),
          ...(active ? { cycleId: cycle.cycleStart.slice(0, 7) } : {}),
          ...(renewal ? { renewsAt: renewal.effectiveAt, revision: record.renewalRevision ?? 0 } :
            record.renews ? { renewsAt: cycle.cycleEnd } : {}),
          ...(nextCreditTerms ? { nextCreditTerms: { ...nextCreditTerms, effectiveAt: renewal?.effectiveAt ?? nextCreditTerms.effectiveAt } } : {}),
          ...(active && current.price.unitQuantity ? { currentCreditTerms: {
            paidCreditQuantity: current.price.unitQuantity, unitAmountMinor: 50,
            monthlyPrice: { amountMinor: current.price.plan.amountMinor, currency: 'usd' }, effectiveAt: current.cycleStart,
          } } : {}),
        };
        return view;
      }));
      const page = paginateById(views.filter(view => view !== undefined), Number(query.limit ?? 30),
        typeof query.cursor === 'string' ? query.cursor : undefined,
        requested ? ['subscriptions', teamId, requested.projectId] : ['subscriptions', teamId]);
      return { status: 200, body: { ...page, ...(requested ? { checkoutPaused: paused } : { eligibleProjectIds: eligibleProjectIds ?? [] }) } };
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
  const writes = [
    bindProtectedOperation(contract, context, 'startCheckout', async ({ operator, path, headers, body }) => {
      const teamId = String(path.teamId);
      if (!await owner(teamId, operator.person.id)) return { status: 404 };
      if (!checkout || paused) return { status: 503, reason: 'New payments are paused.' };
      const input = body as Schemas['OrderStart'];
      if (input.paidCreditQuantity !== undefined || input.expectedCreditPeriodStart !== undefined) {
        const quantity = input.paidCreditQuantity;
        const development = creditByOffer.get(input.offerId);
        if (!development || !quantity || input.initialReleaseId || input.renewOrderId) return { status: 422 };
        const quote = creditQuote(development, quantity, new Date(), true);
        if (!quote || input.offerRevision !== 1 || quote.monthlyPrice.amountMinor !== input.expectedPrice.amountMinor ||
            quote.monthlyPrice.currency !== input.expectedPrice.currency || quote.effectiveAt !== input.expectedCreditPeriodStart) {
          return { status: 409, reason: 'Review the current credit quantity, price and effective period.' };
        }
        const requestId = checkoutRequestId(teamId, headers.get('Idempotency-Key')!);
        const result = await development.begin(context.store, teamId, operator.person.id,
          { paidCreditQuantity: quantity, requestId }, input.expectedCreditPeriodStart);
        if (result.status !== 200) return reject(result);
        const record = await context.store.getDevelopmentSubscription(teamId, development.projectId);
        const order = record?.scope === development.scope && await developmentOrder(teamId, record.id);
        if (!order || record?.next.unitQuantity !== quantity) return { status: 409, reason: 'Review the current development subscription.' };
        const value = result.body as { checkoutUrl?: string };
        const url = value.checkoutUrl ? URL.parse(value.checkoutUrl) : undefined;
        const origin = record.initialInvoice ? 'https://invoice.stripe.com' : 'https://checkout.stripe.com';
        if (url && (url.origin !== origin || url.username || url.password)) return { status: 503 };
        return { status: 200, body: { ...order, ...(url ? { checkout: { rel: 'checkout', href: url.href } } : {}) } };
      }
      const current = await offer(teamId, input.offerId);
      if (!current) return { status: 404 };
      if (current.quote.revision !== input.offerRevision || current.price.currency !== input.expectedPrice.currency ||
          current.price.amountMinor !== input.expectedPrice.amountMinor || current.releaseId !== input.initialReleaseId) {
        return { status: 409, reason: 'Review the exact current release and price before paying.' };
      }
      if (input.renewOrderId) {
        const prior = await context.store.getMarketplaceOrder(teamId, input.renewOrderId);
        if (!prior || prior.order.quote.id !== current.quote.id || prior.order.fulfillment.state !== 'fulfilled') return { status: 404 };
      }
      const started = await checkout.begin(context.store, teamId, operator.person.id, {
        requestId: checkoutRequestId(teamId, headers.get('Idempotency-Key')!), offerId: current.quote.id,
        revision: current.quote.revision, purpose: input.renewOrderId ? 'renew-maintenance' : 'purchase',
        expectedTerms: { price: current.quote.offer.price, ...(current.target ? { release: current.target } : {}) },
      });
      if (started.status !== 200) return reject(started);
      const accepted = MarketplaceCheckoutSchema.safeParse(started.body);
      if (!accepted.success) return { status: 503 };
      if (accepted.data.state !== 'order') return { status: 409, reason: 'Your team already has access to this release.' };
      const record = await context.store.getMarketplaceOrder(teamId, accepted.data.order.id);
      if (!record) return { status: 503 };
      const url = accepted.data.checkoutUrl ? new URL(accepted.data.checkoutUrl) : undefined;
      if (url && (url.origin !== 'https://checkout.stripe.com' || url.username || url.password)) return { status: 503 };
      return { status: 200, body: { ...projectCommerceOrder(record), ...(url ? { checkout: { rel: 'checkout', href: url.href } } : {}) } };
    }),
    bindProtectedOperation(contract, context, 'reconcileOrder', async ({ operator, path }) => {
      const teamId = String(path.teamId);
      const orderId = String(path.orderId);
      if (!await owner(teamId, operator.person.id)) return { status: 404 };
      if (!checkout) return { status: 503 };
      const record = await context.store.getMarketplaceOrder(teamId, orderId);
      if (!record) {
        const order = await developmentOrder(teamId, orderId);
        return order ? { status: 200, body: order } : { status: 404 };
      }
      // A read-back button may never create a Checkout session.
      if (!record.sessionRef) return { status: 200, body: projectCommerceOrder(record) };
      const refreshed = await checkout.reconcile(context.store, teamId, orderId, 'reconcileMarketplaceOrder');
      if (refreshed.status !== 200) return reject(refreshed);
      const saved = await context.store.getMarketplaceOrder(teamId, orderId);
      return saved ? { status: 200, body: projectCommerceOrder(saved) } : { status: 503 };
    }),
  ];
  const publicOperations = {
    async listOffers({ path, query }: Groups) {
      const listingId = String(path.listingId);
      const publications = (await context.store.readMarketplaceCatalogPublications())
        .filter(row => row.platform.id === listingId && row.visibility === 'published');
      if (!publications.length) return;
      const offers = await context.store.listMarketplaceOffers(listingId);
      const items = offers.flatMap(quote => {
        if (quote.offer.kind === 'service') return [];
        if (quote.offer.kind === 'service-delivery') {
          const seller = publications.find(row => row.platform.publisherTeamId === quote.sellerTeamId);
          return seller ? [{ id: quote.id, revision: quote.revision, listingId, kind: 'service', state: 'active',
            benefit: 'service_delivery', interval: 'once', terms: quote.offer.description ?? quote.offer.title,
            seller: { handle: seller.publisher, displayName: seller.publisher, public: true },
            price: { amountMinor: quote.offer.price.amountMinor, currency: quote.offer.price.currency.toLowerCase() },
          }] : [];
        }
        const { offer } = quote;
        const release = publications.find(row => row.descriptor.version === offer.release.version &&
          row.platform.publisherTeamId === quote.sellerTeamId && marketplacePlatformDescriptorDigest(row.descriptor) === offer.release.descriptorDigest);
        if (!release) return [];
        return [{
          id: quote.id, revision: quote.revision, listingId, kind: 'release', state: 'active',
          benefit: offer.releaseAccessOnly ? 'release_access' : 'maintenance_coverage', interval: offer.coverageInterval ?? 'once',
          ...(!offer.releaseAccessOnly && !offer.coverageInterval ? { coverageDays: offer.maintenanceDays } : {}),
          releaseId: release.releaseId, terms: offer.description ?? offer.title,
          seller: { handle: release.publisher, displayName: release.publisher, public: true },
          price: { amountMinor: offer.price.amountMinor, currency: offer.price.currency.toLowerCase() },
        }];
      });
      return paginateById(items, Number(query.limit ?? 30), typeof query.cursor === 'string' ? query.cursor : undefined,
        ['release-offers', listingId]);
    },
  };
  return { reads, writes, publicOperations };
}
