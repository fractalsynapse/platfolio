import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import type { bindConnectionReviews } from './connection-reviews.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { bindWorkspaceLaunch } from './workspace-launch.ts';
import type { StoredReviewDocument } from './workspace-reviews.ts';

export function bindReviewApplications(contract: ProductContract, context: KernelContext,
  connection: ReturnType<typeof bindConnectionReviews> | undefined, workspace: ReturnType<typeof bindWorkspaceLaunch> | undefined) {
  const { store } = context;
  return {
    route: bindProtectedOperation(contract, context, 'applyPlan', async ({ path, operator, body }) => {
      const saved = await store.readWorkspaceReview(String(path.planId), operator.person.id);
      if (!saved) return { status: 404 };
      const input = body as components['schemas']['Apply'];
      if (input.digest !== saved.digest || input.approvalId !== saved.approvalId) return { status: 412 };
      const review = saved.document as StoredReviewDocument;
      if ('kind' in review && review.kind === 'connection') {
        if (operator.claims.clientId !== 'platfolio-web') return { status: 403 };
        if (connection?.action !== review.plan.action) return { status: 503 };
        return connection.apply(review, saved, input.approvalId);
      }
      return await workspace?.apply(review, saved, operator) ?? { status: 404 };
    }),
    async readOperation(personId: string, id: string) {
      const saved = await store.readWorkspaceReview(id, personId);
      if (!saved) return;
      const review = saved.document as StoredReviewDocument;
      if ('kind' in review && review.kind === 'connection') {
        return saved.completedAt && connection?.action === review.plan.action ? connection.operation(review, saved.completedAt) : undefined;
      }
      return saved.operation ? workspace?.operation(review, saved.operation) : undefined;
    },
  };
}
