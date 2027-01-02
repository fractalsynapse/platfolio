import { developmentUnitPrice } from '@platfolio/contracts';
import { z } from 'zod';
import {
  developmentContributorCards, developmentCycle, DevelopmentContributorProfileSchema, DevelopmentPlanSchema,
  type MarketplacePaymentEvent, type Store, type DevelopmentSubscription, type DevelopmentPrice,
} from '@platfolio/contracts';
import type { ExtensionDescriptor, KernelContext, Request, Response_, RouteDefinition } from '@platfolio/kernel';
import type { SuccessOf } from '@platfolio/api-contract/generated/types';
import { withinSubscriptionCheckoutWindow } from '@platfolio/deployments/hosting/hub-billing-config';
import type { CapabilityDeps, scoped } from './capabilities.ts';
import { badRequest, notFound, send } from './respond.ts';
import { developmentInvoiceLine, type StripeDevelopment } from './stripe-development.ts';
import { checkoutPaused } from './marketplace-checkout-policy.ts';

type BillingStore = Pick<Store,
  'findDevelopmentSubscription' | 'recordDevelopmentSubscription' | 'rememberDevelopmentPrice' |
  'getDevelopmentPrice' | 'recordDevelopmentPeriod' | 'getDevelopmentPeriod' | 'getDevelopmentAllocatedCredits' | 'getDevelopmentContributor' | 'withMarketplacePaymentExecution'>;
type ProgramAuthorizer = (context: KernelContext, request: Request) => Promise<{ ok: true } | { ok: false; response: Response_ }>;

const paidUnits = z.number().int().min(1).max(1000);
const startInput = z.union([
  z.object({ planId: DevelopmentPlanSchema.shape.id, requestId: z.uuid() }).strict(),
  z.object({ paidCreditQuantity: paidUnits, requestId: z.uuid() }).strict(),
]);
const changeInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('change-plan'), planId: DevelopmentPlanSchema.shape.id }).strict(),
  z.object({ action: z.literal('change-quantity'), paidCreditQuantity: paidUnits }).strict(),
  z.object({ action: z.literal('cancel-renewal') }).strict(),
]);
const contributorInput = z.object({
  action: z.enum(['preview', 'publish', 'withdraw']),
  profile: DevelopmentContributorProfileSchema,
}).strict();

const teamPath = '/api/v1/teams/{teamId}/marketplace/development';
const publicPath = '/api/v1/marketplace/development';
const disabled = () => notFound('development subscription program', '');
const unavailable = () => ({ status: 503, body: { error: 'development-billing-unavailable',
  message: 'Development billing is temporarily unavailable. Retry without starting a second subscription.' } });
const conflict = (message: string) => ({ status: 409, body: { error: 'conflict', message } });

const billingLock = (teamId: string, projectId: string) => 'development/' + JSON.stringify([teamId, projectId]);

export async function reconcileDevelopmentEvent(store: BillingStore, provider: StripeDevelopment, event: MarketplacePaymentEvent, now: Date) {
  const target = await provider.resolve(event);
  if (!target) return true;
  const initial = await store.findDevelopmentSubscription(target.id, provider.scope);
  if (!initial || !provider.acceptsProject(initial.projectId)) return true;
  return await store.withMarketplacePaymentExecution(billingLock(initial.teamId, initial.projectId), async () => {
    const record = await store.findDevelopmentSubscription(initial.id, provider.scope);
    if (!record) return true;
    const session = target.session;
    if (session && record.sessionRef && session.id !== record.sessionRef) return false;
    const ref = target.subscriptionRef ?? session?.subscription;
    if (record.subscriptionRef && ref && record.subscriptionRef !== ref) return false;
    if (!ref) {
      if (session && !record.subscriptionRef && (record.status === 'checkout' || record.status === 'canceled')) {
        await store.recordDevelopmentSubscription({ ...record, sessionRef: session.id,
          status: session.status === 'expired' ? 'canceled' : record.status,
          renews: session.status === 'expired' ? false : record.renews });
      }
      return true;
    }
    const subscription = await provider.retrieveSubscription(ref, record.id);
    const item = subscription.items.data[0]!;
    const nextBase = await store.getDevelopmentPrice(record.scope, record.projectId, item.price.id);
    if (!nextBase || nextBase.unitQuantity === undefined && item.quantity !== 1) return false;
    const observedUnit = nextBase.unitQuantity === undefined ? undefined : record.quantityTerms?.findLast(term =>
      term.startsAt <= new Date(item.current_period_end * 1000).toISOString());
    if (nextBase.unitQuantity !== undefined && observedUnit?.quantity !== item.quantity) return false;
    const next = nextBase.unitQuantity === undefined ? nextBase : developmentUnitPrice(nextBase, item.quantity);

    const invoice = target.invoice;
    const line = invoice && developmentInvoiceLine(invoice, record);
    if (invoice && line) {
      const base = await store.getDevelopmentPrice(record.scope, record.projectId, line.priceRef);
      if (!base) return false;
      const expected = base.unitQuantity === undefined ? 1 : record.quantityTerms?.findLast(term =>
        term.startsAt <= line.cycleStart)?.quantity;
      if (line.quantity !== expected) return false;
      const price = base.unitQuantity === undefined ? base : developmentUnitPrice(base, line.quantity);
      const evidence = await provider.invoicePayment(invoice, price);
      const observedAt = await provider.testClockTime({ ...record, subscriptionRef: ref }) ?? now;
      const expired = observedAt.getTime() >= Date.parse(line.cycleEnd);
      const previous = expired ? await store.getDevelopmentPeriod(record.teamId, record.projectId, line.cycleStart) : undefined;
      const late = Boolean(previous?.late || (expired && evidence.payment !== 'unpaid' && price.unitQuantity !== undefined &&
        (!previous || previous.payment === 'unpaid')));
      await store.recordDevelopmentPeriod({ subscriptionId: record.id, scope: record.scope,
        invoiceRef: invoice.id, cycleStart: line.cycleStart, cycleEnd: line.cycleEnd, price,
        ...evidence, ...(late ? { late: true } : {}) });
    }

    const initialInvoice = record.initialInvoice && invoice?.billing_reason === 'subscription_create'
      ? { ...record.initialInvoice, invoiceRef: invoice.id } : record.initialInvoice;
    const canceled = ['canceled', 'incomplete_expired'].includes(subscription.status);
    if (record.status === 'canceled' && !canceled) return false;
    const status = canceled ? 'canceled' : ['past_due', 'unpaid', 'paused'].includes(subscription.status) ? 'past-due'
      : record.startsAt > now.toISOString() || subscription.status === 'incomplete' ? 'scheduled' : 'active';
    await store.recordDevelopmentSubscription({ ...record, next, subscriptionRef: ref, status,
      renews: !canceled && !subscription.cancel_at_period_end, ...(session ? { sessionRef: session.id } : {}),
      ...(initialInvoice ? { initialInvoice } : {}) });
    return true;
  }) ?? false;
}

type DevelopmentDependencies = Pick<CapabilityDeps, 'developmentSubscriptions' | 'marketplaceCheckoutPolicy' | 'now'>;

export function developmentSubscriptions(owner: typeof scoped, deps: DevelopmentDependencies,
  authorize: ProgramAuthorizer) {
  const provider = deps.developmentSubscriptions;
  const now = () => deps.now?.() ?? new Date();
  const policy = deps.marketplaceCheckoutPolicy;
  const checkoutPilot = policy?.catalog?.priorityCredits?.checkoutPilot;
  const canStart = (teamId: string, paidCreditQuantity?: number, at = now()) => {
    if (policy?.paused || policy?.firstPartyRelease || policy?.coveragePilot || policy?.connectPilot) return false;
    if (checkoutPilot) {
      return provider?.immediateFunding === true && provider.config.projectId === policy?.catalog?.priorityCredits?.projectId &&
        teamId === checkoutPilot.buyerTeamId &&
        paidCreditQuantity === checkoutPilot.paidCreditQuantity && withinSubscriptionCheckoutWindow(checkoutPilot, at);
    }
    const pilot = provider?.immediateFunding ? undefined : provider?.config.pilot;
    return pilot ? paidCreditQuantity !== undefined && teamId === pilot.teamId : !policy?.pilot;
  };

  async function view(store: BillingStore, teamId: string, record?: DevelopmentSubscription, checkoutUrl?: string,
    at = now()): Promise<SuccessOf<'getTeamDevelopmentSubscription'>> {
    const projectId = provider!.config.projectId;
    const { cycleStart } = developmentCycle(at);
    const [period, profile] = await Promise.all([
      store.getDevelopmentPeriod(teamId, projectId, cycleStart),
      store.getDevelopmentContributor(teamId, projectId),
    ]);
    const paid = period?.payment === 'paid' && !period.late ? period : undefined;
    const capacity = paid?.netPaidCredits ?? paid?.price.plan.monthlyCredits ?? 0;
    const allocatedCredits = paid ? await store.getDevelopmentAllocatedCredits(paid.scope, paid.invoiceRef) : 0;
    return {
      paidCapacity: capacity, allocatedCredits, availableCredits: capacity - allocatedCredits, optedIn: profile !== undefined,
      ...(profile ? { profile: { description: profile.description, ...(profile.logoUrl ? { logoUrl: profile.logoUrl } : {}) } } : {}),
      ...(record ? { status: record.status, startsAt: record.startsAt, nextPlan: record.next.plan, renews: record.renews } : {}),
      ...(checkoutUrl ? { checkoutUrl } : {}),
    };
  }

  async function remember(store: BillingStore, price: DevelopmentPrice) {
    return store.rememberDevelopmentPrice(provider!.scope, provider!.config.projectId,
      price.unitQuantity === undefined ? price : developmentUnitPrice(price, 1));
  }

  const planFor = (id: string) => provider?.config.prices.find(({ plan, unitQuantity }) => plan.id === id && unitQuantity === undefined);
  const canQuoteQuantity = (quantity: number) => Boolean(provider?.hasUnitPrice && paidUnits.safeParse(quantity).success);
  const quantityFor = async (quantity: number) => {
    const base = await provider?.unitPrice();
    return base ? developmentUnitPrice(base, quantity) : undefined;
  };

  async function begin(store: KernelContext['store'], teamId: string, personId: string, raw: unknown,
    expectedCreditPeriodStart?: string): Promise<Response_> {
    if (!provider) return disabled();
    const operation = 'beginDevelopmentSubscription';
    const input = startInput.safeParse(raw);
    if (!input.success) return badRequest('Select a reviewed monthly plan and provide a request ID.');
    const quantity = 'paidCreditQuantity' in input.data ? input.data.paidCreditQuantity : undefined;
    const reviewedAt = now();
    if (!canStart(teamId, quantity, reviewedAt)) return checkoutPaused();
    const unitPurchase = quantity !== undefined;
    const immediate = unitPurchase && provider.immediateFunding;
    const projectId = provider.config.projectId;
    const reviewCycle = developmentCycle(reviewedAt);
    if (expectedCreditPeriodStart && expectedCreditPeriodStart !== (immediate ? reviewCycle.cycleStart : reviewCycle.cycleEnd)) {
      return conflict('Review the current credit quantity, price and period.');
    }
    if (unitPurchase && !await store.readTeamPriority({ projectId, teamId, personId, now: now().toISOString() })) {
      return notFound('reviewed team credit program', '');
    }
    try {
      const price = 'paidCreditQuantity' in input.data ? await quantityFor(input.data.paidCreditQuantity) : planFor(input.data.planId);
      if (!price) return notFound('available development plan', '');
      return await store.withMarketplacePaymentExecution(billingLock(teamId, projectId), async () => {
        const requested = await store.findDevelopmentSubscription(input.data.requestId, provider.scope);
        if (requested && (requested.teamId !== teamId || requested.projectId !== projectId)) return notFound('checkout', '');
        let record = requested ?? await store.getDevelopmentSubscription(teamId, projectId);
        if (checkoutPilot && record && record.status !== 'canceled' &&
            (record.next.unitQuantity !== quantity || Date.parse(record.createdAt) < Date.parse(checkoutPilot.startsAt))) {
          return conflict('Review the existing subscription before starting the approved pilot.');
        }
        if (record?.status === 'checkout' && (record.next.plan.id !== price.plan.id || record.next.unitQuantity !== price.unitQuantity)) {
          return conflict('Finish the open Checkout for the selected plan before changing capacity.');
        }
        if (record && (requested || record.status !== 'canceled') && record.status !== 'checkout' &&
            !(record.initialInvoice && record.status === 'scheduled')) {
          return send(operation, 200, await view(store, teamId, record));
        }
        if (!record || record.status === 'canceled') {
          const current = now();
          if (!canStart(teamId, quantity, current)) return checkoutPaused();
          if (record && checkoutPilot && Date.parse(record.createdAt) >= Date.parse(checkoutPilot.startsAt)) {
            return conflict('The approved subscription pilot has already been used.');
          }
          const { cycleStart, cycleEnd } = developmentCycle(current);
          if (cycleStart !== reviewCycle.cycleStart) return conflict('The credit period changed. Review the purchase again.');
          if (!immediate && Date.parse(cycleEnd) - current.getTime() < 32 * 60_000) {
            return conflict('The voting cycle is closing. Start Checkout after the new cycle begins.');
          }
          if (immediate && await store.getDevelopmentPeriod(teamId, projectId, cycleStart)) {
            return conflict('This credit month already has a development invoice. Review that invoice first.');
          }
          const initial = immediate ? await provider.initialPrice(price) : undefined;
          if ((immediate && !initial) || !await remember(store, price) || (initial && !await remember(store, initial))) {
            return conflict('This price version has changed. Select a newly versioned plan.');
          }
          const startsAt = immediate ? cycleStart : cycleEnd;
          record = { id: input.data.requestId, projectId, teamId, scope: provider.scope, createdAt: current.toISOString(),
            startsAt, status: 'checkout', renews: true, next: price,
            ...(initial ? { initialInvoice: { price: initial } } : {}),
            ...(price.unitQuantity === undefined ? {} : { quantityTerms: [{ startsAt, quantity: price.unitQuantity }] }) };
          await store.recordDevelopmentSubscription(record);
        }
        if (record.scope !== provider.scope) return conflict('This Checkout belongs to another payment configuration.');
        if (record.initialInvoice) {
          if (!canStart(teamId, quantity)) return checkoutPaused();
          const pending = record;
          const initial = record.initialInvoice;
          let customer = initial.customerRef;
          const started = await provider.startInvoice(record, async customerRef => {
            customer = customerRef;
            await store.recordDevelopmentSubscription({ ...pending, initialInvoice: { ...initial, customerRef } });
          });
          if (!started) {
            const canceled = { ...pending, status: 'canceled' as const, renews: false };
            await store.recordDevelopmentSubscription(canceled);
            return conflict('The credit period ended. Review the current month to start a new subscription.');
          }
          const saved = { ...pending, subscriptionRef: started.subscriptionRef, initialInvoice: {
            ...initial, ...(customer ? { customerRef: customer } : {}), invoiceRef: started.invoiceRef,
          } };
          await store.recordDevelopmentSubscription(saved);
          if (started.invoice.status === 'open') {
            const { cycleStart, cycleEnd } = developmentCycle(new Date(saved.startsAt));
            await store.recordDevelopmentPeriod({ subscriptionId: saved.id, scope: saved.scope, invoiceRef: started.invoiceRef,
              cycleStart, cycleEnd, price: initial.price, payment: 'unpaid', netPaidCredits: 0 });
          }
          if (started.invoice.status === 'void' || started.invoice.status === 'uncollectible') {
            await store.recordDevelopmentSubscription({ ...saved, status: 'canceled', renews: false });
            return conflict('The original payment closed. Review the invoice before purchasing again.');
          }
          return send(operation, 200, await view(store, teamId, saved, started.url));
        }
        const session = await provider.start(record);
        const expired = !session || session.status === 'expired';
        const current = { ...record, ...(session ? { sessionRef: session.id } : {}),
          ...(expired ? { status: 'canceled' as const, renews: false } : {}) };
        await store.recordDevelopmentSubscription(current);
        const checkoutUrl = session?.status === 'open' && session.url ? new URL(session.url) : undefined;
        if (checkoutUrl && (checkoutUrl.origin !== 'https://checkout.stripe.com' || checkoutUrl.username || checkoutUrl.password)) return unavailable();
        return send(operation, 200, await view(store, teamId, current, checkoutUrl?.href));
      }) ?? unavailable();
    } catch { return unavailable(); }
  }

  async function updateRenewal(store: KernelContext['store'], teamId: string, subscriptionId: string,
    intent: NonNullable<DevelopmentSubscription['pendingRenewal']>) {
    if (!provider) return { status: 404 as const };
    if (intent.quantity > 0 && !canStart(teamId, intent.quantity)) return { status: 503 as const, reason: 'New payments are paused.' };
    const projectId = provider.config.projectId;
    const next = intent.quantity > 0 ? await quantityFor(intent.quantity) : undefined;
    if (intent.quantity > 0 && !next) return { status: 404 as const };
    return await store.withMarketplacePaymentExecution(billingLock(teamId, projectId), async () => {
      const record = await store.getDevelopmentSubscription(teamId, projectId);
      if (!record?.next.unitQuantity || record.id !== subscriptionId || record.scope !== provider.scope ||
          record.status === 'canceled' || !record.subscriptionRef) return { status: 404 as const };
      if (record.appliedRenewalId === intent.id) return { status: 200 as const };
      if ((record.renewalRevision ?? 0) !== intent.expectedRevision ||
          (record.pendingRenewal && record.pendingRenewal.id !== intent.id)) return { status: 409 as const, reason: 'Review the current renewal first.' };
      const actual = await provider.renewalTerms(record);
      if (!actual || developmentCycle(new Date(intent.effectiveAt)).cycleStart !== intent.effectiveAt ||
          actual.effectiveAt !== intent.effectiveAt) return { status: 409 as const, reason: 'The eligible billing period changed.' };
      if (next && !await remember(store, next)) return { status: 409 as const, reason: 'The reviewed Stripe price changed.' };
      const confirmed = actual.renews === Boolean(next) && (!next || (actual.quantity === intent.quantity && actual.priceId === next.stripePriceId));
      const pending: DevelopmentSubscription = { ...record, pendingRenewal: intent,
        ...(next ? { quantityTerms: [...(record.quantityTerms ?? []).filter(term => term.startsAt < intent.effectiveAt),
          { startsAt: intent.effectiveAt, quantity: intent.quantity }] } : {}) };
      await store.recordDevelopmentSubscription(pending);
      if (!confirmed) await provider.change(pending, next, intent.effectiveAt, 'platfolio-renewal-' + intent.id);
      const { pendingRenewal: _pending, ...saved } = pending;
      await store.recordDevelopmentSubscription({ ...saved, ...(next ? { next } : {}), renews: Boolean(next),
        renewalRevision: intent.expectedRevision + 1, appliedRenewalId: intent.id });
      return { status: 200 as const };
    }) ?? { status: 503 as const, reason: 'Renewal is being reconciled. Retry this review.' };
  }

  const extension: ExtensionDescriptor = { id: 'development-subscriptions', requires: ['store', 'identity'], routes: [
    developmentProgramHandler(deps, authorize),
    owner('GET', teamPath, 'getTeamDevelopmentSubscription', 'marketplace.manage', async ({ context: { store }, teamId }) => {
      if (!provider) return disabled();
      const record = await store.getDevelopmentSubscription(teamId, provider.config.projectId);
      const simulated = record && await provider.testClockTime(record).catch(() => null);
      if (simulated === null) return unavailable();
      return send('getTeamDevelopmentSubscription', 200, await view(store, teamId, record, undefined, simulated));
    }),
    owner('POST', teamPath, 'beginDevelopmentSubscription', 'marketplace.manage', ({ context: { store }, teamId, personId }, request) =>
      begin(store, teamId, personId, request.body)),
    owner('PATCH', teamPath, 'updateDevelopmentSubscription', 'marketplace.manage', async ({ context: { store }, teamId }, request) => {
      if (!provider) return disabled();
      const operation = 'updateDevelopmentSubscription';
      const input = changeInput.safeParse(request.body);
      if (!input.success) return badRequest('Select a plan change or stop renewal.');
      if (input.data.action !== 'cancel-renewal' && !canStart(teamId)) return checkoutPaused();
      if (input.data.action === 'change-quantity') return conflict('Review the renewal on the team’s Priority credits page.');
      const next = input.data.action === 'change-plan' ? planFor(input.data.planId) : undefined;
      if (input.data.action !== 'cancel-renewal' && !next) return notFound('available development plan', '');
      const projectId = provider.config.projectId;
      try {
        return await store.withMarketplacePaymentExecution(billingLock(teamId, projectId), async () => {
          const record = await store.getDevelopmentSubscription(teamId, projectId);
          if (!record || record.scope !== provider.scope) return notFound('team development subscription', '');
          if (record.next.unitQuantity !== undefined || next?.unitQuantity !== undefined) {
            return conflict('Review the renewal on the team’s Development subscriptions page.');
          }
          if (!record.subscriptionRef || record.status === 'canceled') return conflict('Only a completed, ongoing subscription has renewal settings.');
          if (next && !await remember(store, next)) return conflict('This price version has changed. Select a newly versioned plan.');
          await provider.change(record, next);
          const current = { ...record, ...(next ? { next } : {}), renews: !!next };
          await store.recordDevelopmentSubscription(current);
          return send(operation, 200, await view(store, teamId, current));
        }) ?? unavailable();
      } catch { return unavailable(); }
    }),
    owner('PUT', teamPath + '/contributor', 'putDevelopmentContributor', 'marketplace.manage', async ({ context: { store }, teamId }, request) => {
      if (!provider) return disabled();
      const operation = 'putDevelopmentContributor';
      const input = contributorInput.safeParse(request.body);
      if (!input.success) return badRequest('Supply a description and an optional public HTTPS logo URL.');
      const { action, profile } = input.data;
      const projectId = provider.config.projectId;
      const { cycleStart } = developmentCycle(now());
      if (action === 'withdraw') {
        await store.setDevelopmentContributor(teamId, projectId, undefined);
        return send(operation, 200, {});
      }
      const [team, period, entries] = await Promise.all([
        store.getTeam(teamId), store.getDevelopmentPeriod(teamId, projectId, cycleStart),
        store.listDevelopmentContributorCapacity(projectId, cycleStart),
      ]);
      if (!team.ok) return notFound('team', '');
      if (action === 'publish') await store.setDevelopmentContributor(teamId, projectId, profile);
      if (period?.payment !== 'paid') return send(operation, 200, {});
      const preview = [...entries.filter((entry) => entry.teamId !== teamId),
        { teamId, name: team.value.name, profile, credits: period.price.plan.monthlyCredits }];
      const card = developmentContributorCards(preview).find((entry) => entry.teamId === teamId)?.card;
      return send(operation, 200, { card });
    }),
    { method: 'GET', path: publicPath + '/contributors', operationId: 'listDevelopmentContributors',
      async handle(_request, _params, { store }) {
        if (!provider) return disabled();
        const { cycleStart } = developmentCycle(now());
        const entries = await store.listDevelopmentContributorCapacity(provider.config.projectId, cycleStart);
        return send('listDevelopmentContributors', 200, developmentContributorCards(entries).map(({ card }) => card));
      },
    },
  ] };
  return { ...extension, begin, canStart, canQuoteQuantity, immediateFunding: Boolean(provider?.immediateFunding), updateRenewal };
}

function developmentProgramHandler(deps: DevelopmentDependencies, authorize: ProgramAuthorizer): RouteDefinition {
  return { method: 'GET', path: publicPath, operationId: 'getDevelopmentProgram',
    async handle(request, _params, context) {
      const provider = deps.developmentSubscriptions;
      if (!provider) return disabled();
      const auth = await authorize(context, request);
      if (!auth.ok) return auth.response;
      const { cycleStart, cycleEnd } = developmentCycle(deps.now?.() ?? new Date());
      return send('getDevelopmentProgram', 200, {
        projectId: provider.config.projectId, cycleStart, cycleEnd, personalCredits: 1,
        plans: provider.config.prices.map(({ plan }) => plan),
      });
    },
  };
}
