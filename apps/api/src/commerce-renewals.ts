import { createHash, randomUUID } from 'node:crypto';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { StoredWorkspaceReview } from '../../../packages/contracts/src/workspace-review.ts';
import type { KernelContext } from '@platfolio/kernel';
import type { developmentSubscriptions } from '../../control-plane/src/development-subscriptions.ts';
import type { StripeDevelopment } from '../../control-plane/src/stripe-development.ts';
import { bindProtectedOperation } from './protected-operation.ts';

type Model = components['schemas'];
type Billing = Pick<ReturnType<typeof developmentSubscriptions>, 'quantityFor' | 'updateRenewal'> &
  { scope: string; projectId: string; renewalTerms: StripeDevelopment['renewalTerms'] };
export type CommerceRenewalReview = {
  kind: 'development-renewal'; plan: Model['Plan']; subscriptionId: string;
  quantity: number; effectiveAt: string; revision: number; providerScope: string;
};

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const stale = { status: 409, reason: 'The subscription or effective period changed. Review the current renewal.' } as const;

export function bindCommerceRenewals(contract: ProductContract, context: KernelContext, installationId: string, siteOrigin: string,
  billing: Billing) {
  const { store } = context;

  async function owner(teamId: string, actor: string) {
    const membership = await store.getTeamMember(teamId, actor);
    return membership.ok && membership.value.role === 'owner';
  }

  async function readable(review: CommerceRenewalReview, actor: string, teamId: string) {
    return review.plan.scope.installationId === installationId && review.plan.scope.teamId === teamId &&
      review.providerScope === billing.scope && await owner(teamId, actor);
  }

  const route = bindProtectedOperation(contract, context, 'planSubscription', async ({ operator, path, headers, body }) => {
    const teamId = String(path.teamId);
    if (!await owner(teamId, operator.person.id)) return { status: 404 };
    const command = body as Model['SubscriptionChange'];
    const record = await store.getDevelopmentSubscription(teamId, billing.projectId);
    if (!record?.next.unitQuantity || record.scope !== billing.scope || record.id !== path.subscriptionId) return { status: 404 };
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
      const next = billing.quantityFor(quantity);
      if (!next || command.offerId !== 'development-' + billing.projectId || command.offerRevision !== 1 ||
          command.expectedPrice?.amountMinor !== next.plan.amountMinor || command.expectedPrice.currency !== 'usd') return stale;
    }

    const id = randomUUID();
    const expiresAt = new Date(Math.min(Date.now() + 30 * 60_000, Date.parse(observed.effectiveAt) - 60_000)).toISOString();
    const digest = 'sha256:' + hash([intentDigest, id, billing.scope, observed, expiresAt]);
    const team = await store.getTeam(teamId);
    if (!team.ok) return { status: 404 };
    const back = new URL('/dashboard/teams/' + encodeURIComponent(team.value.name) + '/development', siteOrigin).href;
    const plan: Model['Plan'] = { id, digest, scope: { installationId, teamId }, approval: 'human', expiresAt,
      action: 'review_development_renewal', blockers: [], changes: [
        quantity === 0 ? 'Stop automatic renewal' : String(quantity) + ' paid credits per month at $0.50 per credit',
        ...(quantity ? ['Monthly total $' + (quantity / 2).toFixed(2) + ' USD'] : []),
        'Effective ' + observed.effectiveAt.slice(0, 10) + ' UTC', 'The current funded credit month keeps its original terms.',
      ],
      review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href },
      evidence: [{ source: 'platfolio', freshness: 'current', link: { rel: 'development', href: back } }],
    };
    const document: CommerceRenewalReview = { kind: 'development-renewal', plan, subscriptionId: record.id,
      quantity, effectiveAt: observed.effectiveAt, revision: record.renewalRevision ?? 0, providerScope: billing.scope };
    const saved = await store.reserveWorkspaceReview({ id, actorId: operator.person.id, teamId, requestKey,
      intentDigest, digest, expiresAt, document });
    if (!saved) return stale;
    const view = (saved.document as CommerceRenewalReview).plan;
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
    const result = await billing.updateRenewal(store, saved.teamId, review.subscriptionId, {
      id: saved.id, effectiveAt: review.effectiveAt, quantity: review.quantity, expectedRevision: review.revision,
    });
    if (result.status !== 200) return result;
    const completed = await store.completeWorkspaceReview(saved.id, saved.actorId, approvalId, new Date().toISOString());
    const operation = completed && await observe(review, completed);
    return operation || { status: 503 as const };
  }

  return { route, readable, apply, observe };
}
