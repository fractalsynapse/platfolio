import { createHash, randomUUID } from 'node:crypto';
import { monthlyCoverage, type MarketplaceCoverageStatus } from '@platfolio/contracts';
import type { StripeCoverage } from '../../control-plane/src/stripe-coverage.ts';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { StoredWorkspaceReview } from '../../../packages/contracts/src/workspace-review.ts';
import type { KernelContext } from '@platfolio/kernel';
import type { developmentSubscriptions } from '../../control-plane/src/development-subscriptions.ts';
import type { StripeDevelopment } from '../../control-plane/src/stripe-development.ts';
import { bindProtectedOperation } from './protected-operation.ts';

type Model = components['schemas'];
type Billing = Pick<ReturnType<typeof developmentSubscriptions>, 'canQuoteQuantity' | 'updateRenewal'> &
  { scope: string; projectId: string; renewalTerms: StripeDevelopment['renewalTerms'] };
type DevelopmentRenewalReview = {
  kind: 'development-renewal'; plan: Model['Plan']; subscriptionId: string;
  quantity: number; effectiveAt: string; revision: number; providerScope: string;
};
type CoverageRenewalReview = {
  kind: 'coverage-renewal'; plan: Model['Plan']; orderId: string; expected: MarketplaceCoverageStatus; providerScope: string;
};
export type CommerceRenewalReview = DevelopmentRenewalReview | CoverageRenewalReview;

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const stale = { status: 409, reason: 'The subscription or effective period changed. Review the current renewal.' } as const;

export function bindCommerceRenewals(contract: ProductContract, context: KernelContext, installationId: string, siteOrigin: string,
  creditProjects: readonly Billing[] = [], coverage?: StripeCoverage) {
  const { store } = context;
  const primary = creditProjects[0];
  const billingByProject = new Map(creditProjects.map(billing => [billing.projectId, billing]));
  async function resolveBilling(teamId: string, subscriptionId: string) {
    if (!primary) return;
    const record = await store.findDevelopmentSubscription(subscriptionId, primary.scope);
    const billing = record?.teamId === teamId ? billingByProject.get(record.projectId) : undefined;
    if (record && billing?.scope === record.scope) return { record, billing };
  }

  async function owner(teamId: string, actor: string) {
    const membership = await store.getTeamMember(teamId, actor);
    return membership.ok && membership.value.role === 'owner';
  }

  async function readable(review: CommerceRenewalReview, actor: string, teamId: string) {
    if (review.plan.scope.installationId !== installationId || review.plan.scope.teamId !== teamId ||
        !await owner(teamId, actor)) return false;
    const scope = review.kind === 'development-renewal'
      ? (await resolveBilling(teamId, review.subscriptionId))?.billing.scope : coverage?.scope;
    return review.providerScope === scope;
  }

  const route = bindProtectedOperation(contract, context, 'planSubscription', async ({ operator, path, headers, body }) => {
    const teamId = String(path.teamId);
    if (!await owner(teamId, operator.person.id)) return { status: 404 };
    const found = await resolveBilling(teamId, String(path.subscriptionId));
    if (!found?.record.next.unitQuantity || found.record.status === 'canceled') return { status: 404 };
    const { billing, record } = found;
    const command = body as Model['SubscriptionChange'];
    const requestKey = hash(headers.get('Idempotency-Key'));
    const intentDigest = hash(['development-renewal', installationId, record.id, command]);
    const prior = await store.findWorkspaceReviewByRequest(teamId, operator.person.id, requestKey);
    if (prior) {
      const review = prior.document as CommerceRenewalReview;
      return review.kind === 'development-renewal' && prior.intentDigest === intentDigest
        ? { status: 201, body: review.plan, location: review.plan.review!.href } : stale;
    }
    if (record.pendingRenewal || (record.renewalRevision ?? 0) !== command.expectedRevision) return stale;
    const observed = await billing.renewalTerms(record);
    if (!observed || observed.effectiveAt !== command.effectiveAt || Date.parse(observed.effectiveAt) < Date.now() + 60_000) return stale;
    const quantity = command.action === 'stop_renewal' ? 0 : command.paidCreditQuantity ?? 0;
    if (command.action === 'resume_renewal' ? observed.renews : !observed.renews) return stale;
    if (quantity > 0) {
      if (!billing.canQuoteQuantity(quantity) || command.offerId !== 'development-' + billing.projectId || command.offerRevision !== 1 ||
          command.expectedPrice?.amountMinor !== 50 * quantity || command.expectedPrice.currency !== 'usd') return stale;
    }

    const id = randomUUID();
    const expiresAt = new Date(Math.min(Date.now() + 30 * 60_000, Date.parse(observed.effectiveAt) - 60_000)).toISOString();
    const digest = 'sha256:' + hash([intentDigest, id, billing.scope, observed, expiresAt]);
    const team = await store.getTeam(teamId);
    if (!team.ok) return { status: 404 };
    const back = new URL('/dashboard/teams/' + encodeURIComponent(team.value.name) +
      '/projects/' + encodeURIComponent(record.projectId) + '/priorities', siteOrigin).href;
    const plan: Model['Plan'] = { id, digest, scope: { installationId, teamId }, approval: 'human', expiresAt,
      action: 'review_development_renewal', blockers: [], changes: [
        'Project ' + record.projectId,
        quantity === 0 ? 'Stop automatic renewal' : String(quantity) + ' paid credits per month at $0.50 per credit',
        ...(quantity ? ['Monthly total $' + (quantity / 2).toFixed(2) + ' USD'] : []),
        'Effective ' + observed.effectiveAt.slice(0, 10) + ' UTC', 'The current funded credit month keeps its original terms.',
      ],
      review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href },
      evidence: [{ source: 'platfolio', freshness: 'current', link: { rel: 'development', href: back } }],
    };
    const document: DevelopmentRenewalReview = { kind: 'development-renewal', plan, subscriptionId: record.id,
      quantity, effectiveAt: observed.effectiveAt, revision: record.renewalRevision ?? 0, providerScope: billing.scope };
    const saved = await store.reserveWorkspaceReview({ id, actorId: operator.person.id, teamId, requestKey,
      intentDigest, digest, expiresAt, document });
    if (!saved) return stale;
    const view = (saved.document as CommerceRenewalReview).plan;
    return { status: 201, body: view, location: view.review!.href };
  });

  const coverageRoute = bindProtectedOperation(contract, context, 'planCoverageRenewal', async ({ operator, path, headers }) => {
    const teamId = String(path.teamId);
    const orderId = String(path.orderId);
    const actor = operator.person.id;
    if (!coverage || !await owner(teamId, actor)) return { status: 404 };
    const record = await store.getMarketplaceOrder(teamId, orderId);
    if (!record || record.providerScope !== coverage.scope || !monthlyCoverage(record.order) || !record.order.renewal) return { status: 404 };
    const requestKey = hash(headers.get('Idempotency-Key'));
    const intentDigest = hash(['coverage-renewal', installationId, teamId, orderId]);
    const prior = await store.findWorkspaceReviewByRequest(teamId, actor, requestKey);
    if (prior) {
      const review = prior.document as CommerceRenewalReview;
      return review.kind === 'coverage-renewal' && prior.intentDigest === intentDigest
        ? { status: 201, body: review.plan, location: review.plan.review!.href } : stale;
    }
    const expected = record.order.renewal;
    if (!['renewing', 'past_due', 'pending'].includes(expected.state)) return stale;
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    const digest = 'sha256:' + hash([intentDigest, id, coverage.scope, expected, expiresAt]);
    const team = await store.getTeam(teamId);
    if (!team.ok) return { status: 404 };
    const back = new URL('/dashboard/teams/' + encodeURIComponent(team.value.name) + '/orders/' + orderId, siteOrigin).href;
    const plan: Model['Plan'] = { id, digest, scope: { installationId, teamId }, approval: 'human', expiresAt,
      action: 'review_coverage_renewal', blockers: [], changes: ['Stop automatic coverage renewal',
        ...(expected.paidThrough ? ['Coverage through ' + expected.paidThrough.slice(0, 10) + ' UTC'] : []),
        'Keep any acquired release and its verified receipt'],
      review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href },
      evidence: [{ source: 'platfolio', freshness: 'current', link: { rel: 'order', href: back } }],
    };
    const document: CoverageRenewalReview = { kind: 'coverage-renewal', plan, orderId, expected, providerScope: coverage.scope };
    const saved = await store.reserveWorkspaceReview({ id, actorId: actor, teamId, requestKey, intentDigest, digest, expiresAt, document });
    if (!saved) return stale;
    const view = (saved.document as CoverageRenewalReview).plan;
    return { status: 201, body: view, location: view.review!.href };
  });

  async function observe(review: CommerceRenewalReview, saved: StoredWorkspaceReview) {
    if (!saved.completedAt || !await readable(review, saved.actorId, saved.teamId)) return;
    const operation: Model['Operation'] = {
      id: saved.id, planId: saved.id, scope: review.plan.scope, action: review.plan.action, state: 'succeeded',
      createdAt: saved.completedAt, updatedAt: saved.completedAt, blockers: [],
      evidence: review.plan.evidence!, link: { rel: 'operation', href: new URL('/dashboard/operations/' + saved.id, siteOrigin).href },
    };
    return { status: 202 as const, body: operation, location: operation.link.href };
  }

  async function apply(review: CommerceRenewalReview, saved: StoredWorkspaceReview, approvalId: string) {
    if (!await readable(review, saved.actorId, saved.teamId)) return { status: 404 as const };
    if (saved.completedAt) return await observe(review, saved) ?? { status: 404 as const };
    if (approvalId !== saved.approvalId || Date.parse(saved.expiresAt) <= Date.now()) return stale;
    if (review.kind === 'coverage-renewal') {
      if (!coverage) return { status: 404 as const };
      const stopped = await store.withMarketplacePaymentExecution(review.orderId, async () => {
        const record = await store.getMarketplaceOrder(saved.teamId, review.orderId);
        if (!record) return { status: 404 as const };
        const observed = await coverage.stop(record, review.expected, saved.id);
        if (!observed) return stale;
        const result = await store.recordMarketplaceCoverage(saved.teamId, review.orderId, coverage.scope, observed);
        return result.ok ? { status: 200 as const } : stale;
      }).catch(() => undefined);
      if (stopped?.status !== 200) return stopped ?? { status: 503 as const };
    } else {
      const found = await resolveBilling(saved.teamId, review.subscriptionId);
      if (!found) return { status: 404 as const };
      const result = await found.billing.updateRenewal(store, saved.teamId, review.subscriptionId, {
        id: saved.id, effectiveAt: review.effectiveAt, quantity: review.quantity, expectedRevision: review.revision,
      });
      if (result.status !== 200) return result;
    }
    const completed = await store.completeWorkspaceReview(saved.id, saved.actorId, approvalId, new Date().toISOString());
    const operation = completed && await observe(review, completed);
    return operation || { status: 503 as const };
  }

  return { writes: [...(primary ? [route] : []), ...(coverage ? [coverageRoute] : [])], readable, apply, observe };
}
