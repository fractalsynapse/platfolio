import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import type { bindConnectionReviews } from './connection-reviews.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { bindWorkspaceLaunch } from './workspace-launch.ts';
import type { starterReviews } from '@platfolio/deployments/starter-review';
import type { StoredReviewDocument } from './workspace-reviews.ts';

export function bindReviewApplications(contract: ProductContract, context: KernelContext,
  connections: readonly ReturnType<typeof bindConnectionReviews>[], workspace: ReturnType<typeof bindWorkspaceLaunch> | undefined,
  starters?: ReturnType<typeof starterReviews>) {
  const { store } = context;
  return {
    route: bindProtectedOperation(contract, context, 'applyPlan', async ({ path, operator, body }) => {
      const saved = await store.readWorkspaceReview(String(path.planId), operator.person.id);
      if (!saved) return { status: 404 };
      const input = body as components['schemas']['Apply'];
      if (input.digest !== saved.digest || input.approvalId !== saved.approvalId) return { status: 412 };
      const review = saved.document as StoredReviewDocument;
      if ('kind' in review && review.kind === 'deployment') return { status: 503, reason: 'Deployment execution is unavailable' };
      if ('kind' in review && review.kind === 'starter') {
        if (operator.claims.clientId !== 'platfolio-web') return { status: 403 };
        return await starters?.apply(saved, input.approvalId) ?? { status: 404 };
      }
      if ('kind' in review && review.kind === 'connection') {
        if (operator.claims.clientId !== 'platfolio-web') return { status: 403 };
        const connection = connections.find(({ action }) => action === review.plan.action);
        return await connection?.apply(review, saved, input.approvalId) ?? { status: 503 };
      }
      return await workspace?.apply(review, saved, operator) ?? { status: 404 };
    }),
    async readOperation(personId: string, id: string) {
      const saved = await store.readWorkspaceReview(id, personId);
      if (!saved) return;
      const review = saved.document as StoredReviewDocument;
      if ('kind' in review && review.kind === 'deployment') return;
      if ('kind' in review && review.kind === 'starter') return starters?.operation(review, saved.completedAt);
      if ('kind' in review && review.kind === 'connection') {
        const connection = connections.find(({ action }) => action === review.plan.action);
        return saved.completedAt ? connection?.operation(review, saved.completedAt) : undefined;
      }
      return saved.operation ? workspace?.operation(review, saved.operation) : undefined;
    },
  };
}
