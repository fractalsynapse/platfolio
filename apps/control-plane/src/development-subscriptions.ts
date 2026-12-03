import { z } from 'zod';
import {
  developmentContributorCards, developmentCycle, DevelopmentContributorProfileSchema, DevelopmentPlanSchema,
  type MarketplacePaymentEvent, type Store, type DevelopmentSubscription, type DevelopmentPrice,
} from '@platfolio/contracts';
import type { ExtensionDescriptor, KernelContext, Request, Response_, RouteDefinition } from '@platfolio/kernel';
import type { SuccessOf } from '@platfolio/api-contract/generated/types';
import type { CapabilityDeps, scoped } from './capabilities.ts';
import { badRequest, notFound, send } from './respond.ts';
import { developmentInvoiceLine, type StripeDevelopment } from './stripe-development.ts';
import { checkoutPaused } from './marketplace-checkout-policy.ts';

type BillingStore = Pick<Store,
  'findDevelopmentSubscription' | 'recordDevelopmentSubscription' | 'rememberDevelopmentPrice' |
  'getDevelopmentPrice' | 'recordDevelopmentPeriod' | 'getDevelopmentPeriod' | 'getDevelopmentAllocatedCredits' | 'getDevelopmentContributor' | 'withMarketplacePaymentExecution'>;
type ProgramAuthorizer = (context: KernelContext, request: Request) => Promise<{ ok: true } | { ok: false; response: Response_ }>;

const startInput = z.object({ planId: DevelopmentPlanSchema.shape.id, requestId: z.uuid() }).strict();
const changeInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('change-plan'), planId: DevelopmentPlanSchema.shape.id }).strict(),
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
  if (!initial || initial.projectId !== provider.config.projectId) return true;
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
    const next = await store.getDevelopmentPrice(record.scope, record.projectId, subscription.items.data[0]!.price.id);
    if (!next) return false;

    const invoice = target.invoice;
    const line = invoice && developmentInvoiceLine(invoice, record);
    if (invoice && line) {
      const price = await store.getDevelopmentPrice(record.scope, record.projectId, line.priceRef);
      if (!price) return false;
      const payment = await provider.invoicePayment(invoice, price);
      await store.recordDevelopmentPeriod({ subscriptionId: record.id, scope: record.scope,
        invoiceRef: invoice.id, cycleStart: line.cycleStart, cycleEnd: line.cycleEnd, price, payment });
    }

    const canceled = ['canceled', 'incomplete_expired'].includes(subscription.status);
    if (record.status === 'canceled' && !canceled) return false;
    const status = canceled ? 'canceled' : ['past_due', 'unpaid', 'paused'].includes(subscription.status) ? 'past-due'
      : record.startsAt > now.toISOString() || subscription.status === 'incomplete' ? 'scheduled' : 'active';
    await store.recordDevelopmentSubscription({ ...record, next, subscriptionRef: ref, status,
      renews: !canceled && !subscription.cancel_at_period_end, ...(session ? { sessionRef: session.id } : {}) });
    return true;
  }) ?? false;
}

export function developmentSubscriptions(owner: typeof scoped, deps: CapabilityDeps,
  authorize: ProgramAuthorizer): ExtensionDescriptor {
  const provider = deps.developmentSubscriptions;
  const checkoutRestricted = deps.marketplaceCheckoutPolicy?.paused || deps.marketplaceCheckoutPolicy?.pilot;
  const now = () => deps.now?.() ?? new Date();

  async function view(store: BillingStore, teamId: string, record?: DevelopmentSubscription, checkoutUrl?: string,
    at = now()): Promise<SuccessOf<'getTeamDevelopmentSubscription'>> {
    const projectId = provider!.config.projectId;
    const { cycleStart } = developmentCycle(at);
    const [period, profile] = await Promise.all([
      store.getDevelopmentPeriod(teamId, projectId, cycleStart),
      store.getDevelopmentContributor(teamId, projectId),
    ]);
    const paid = period?.payment === 'paid' ? period : undefined;
    const capacity = paid?.price.plan.monthlyCredits ?? 0;
    const allocatedCredits = paid ? await store.getDevelopmentAllocatedCredits(paid.scope, paid.invoiceRef) : 0;
    return {
      paidCapacity: capacity, allocatedCredits, availableCredits: capacity - allocatedCredits, optedIn: profile !== undefined,
      ...(profile ? { profile: { description: profile.description, ...(profile.logoUrl ? { logoUrl: profile.logoUrl } : {}) } } : {}),
      ...(record ? { status: record.status, startsAt: record.startsAt, nextPlan: record.next.plan, renews: record.renews } : {}),
      ...(checkoutUrl ? { checkoutUrl } : {}),
    };
  }

  async function remember(store: BillingStore, price: DevelopmentPrice) {
    return store.rememberDevelopmentPrice(provider!.scope, provider!.config.projectId, price);
  }

  const planFor = (id: string) => provider?.config.prices.find(({ plan }) => plan.id === id);

  return { id: 'development-subscriptions', requires: ['store', 'identity'], routes: [
    developmentProgramHandler(deps, authorize),
    owner('GET', teamPath, 'getTeamDevelopmentSubscription', 'marketplace.manage', async ({ context: { store }, teamId }) => {
      if (!provider) return disabled();
      const record = await store.getDevelopmentSubscription(teamId, provider.config.projectId);
      const simulated = record && await provider.testClockTime(record).catch(() => null);
      if (simulated === null) return unavailable();
      return send('getTeamDevelopmentSubscription', 200, await view(store, teamId, record, undefined, simulated));
    }),
    owner('POST', teamPath, 'beginDevelopmentSubscription', 'marketplace.manage', async ({ context: { store }, teamId }, request) => {
      if (!provider) return disabled();
      if (checkoutRestricted) return checkoutPaused();
      const operation = 'beginDevelopmentSubscription';
      const input = startInput.safeParse(request.body);
      if (!input.success) return badRequest('Select a reviewed monthly plan and provide a request ID.');
      const price = planFor(input.data.planId);
      if (!price) return notFound('available development plan', '');
      const projectId = provider.config.projectId;
      try {
        return await store.withMarketplacePaymentExecution(billingLock(teamId, projectId), async () => {
          const requested = await store.findDevelopmentSubscription(input.data.requestId, provider.scope);
          if (requested && (requested.teamId !== teamId || requested.projectId !== projectId)) return notFound('checkout', '');
          let record = requested ?? await store.getDevelopmentSubscription(teamId, projectId);
          if (record?.status === 'checkout' && record.next.plan.id !== price.plan.id) {
            return conflict('Finish the open Checkout for the selected plan before changing capacity.');
          }
          if (record && (requested || record.status !== 'canceled') && record.status !== 'checkout') {
            return send(operation, 200, await view(store, teamId, record));
          }
          if (!record || record.status === 'canceled') {
            const current = now();
            const { cycleEnd } = developmentCycle(current);
            if (Date.parse(cycleEnd) - current.getTime() < 32 * 60_000) return conflict('The voting cycle is closing. Start Checkout after the new cycle begins.');
            if (!await remember(store, price)) return conflict('This price version has changed. Select a newly versioned plan.');
            record = { id: input.data.requestId, projectId, teamId, scope: provider.scope, createdAt: current.toISOString(),
              startsAt: cycleEnd, status: 'checkout', renews: true, next: price };
            await store.recordDevelopmentSubscription(record);
          }
          if (record.scope !== provider.scope) return conflict('This Checkout belongs to another payment configuration.');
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
    }),
    owner('PATCH', teamPath, 'updateDevelopmentSubscription', 'marketplace.manage', async ({ context: { store }, teamId }, request) => {
      if (!provider) return disabled();
      const operation = 'updateDevelopmentSubscription';
      const input = changeInput.safeParse(request.body);
      if (!input.success) return badRequest('Select a plan change or stop renewal.');
      if (checkoutRestricted && input.data.action === 'change-plan') return checkoutPaused();
      const next = input.data.action === 'change-plan' ? planFor(input.data.planId) : undefined;
      if (input.data.action === 'change-plan' && !next) return notFound('available development plan', '');
      const projectId = provider.config.projectId;
      try {
        return await store.withMarketplacePaymentExecution(billingLock(teamId, projectId), async () => {
          const record = await store.getDevelopmentSubscription(teamId, projectId);
          if (!record || record.scope !== provider.scope) return notFound('team development subscription', '');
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
}

function developmentProgramHandler(deps: CapabilityDeps, authorize: ProgramAuthorizer): RouteDefinition {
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
