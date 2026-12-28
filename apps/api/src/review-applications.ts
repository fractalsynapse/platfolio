import type { bindSupportDrafts } from './support-drafts.ts';
import type { bindCommerceSellerReviews } from './commerce-seller-reviews.ts';
import type { bindCommerceRenewals } from './commerce-renewals.ts';
import type { bindFleetCertificateReviews } from './fleet-certificate-reviews.ts';
import type { bindSharedFleetReviews } from './shared-fleet-reviews.ts';
import type { managedRunnerReviews } from './managed-runner-reviews.ts';
import type { bindServerRunners } from './server-runners.ts';
import type { bindIntegrationMarketplace } from './integration-marketplace.ts';
import type { marketplaceListingDecisions } from '../../../packages/deployments/src/marketplace-listing-decisions.ts';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import type { bindConnectionReviews } from './connection-reviews.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { bindWorkspaceLaunch } from './workspace-launch.ts';
import type { bindSpokeAcquisitions } from './spoke-acquisitions.ts';
import type { starterReviews } from '@platfolio/deployments/starter-review';
import type { deploymentExecution } from '@platfolio/deployments/execution';
import type { sourceBuilds } from '@platfolio/deployments/builds';
import type { appCheckpoints } from '@platfolio/deployments/checkpoints';
import { HandoverSelectionSchema } from '../../../packages/contracts/src/handover-evidence.ts';
import type { bindAppHandover } from './app-handover.ts';
import { isManagedWorkspaceUpdate } from './managed-workspace-updates.ts';
import type { ManagedUpdateServices, StoredReviewDocument } from './workspace-reviews.ts';
import { bindRecordTool } from './record-tool.ts';
import type { bindAppDomains } from './app-domains.ts';
import type { bindServiceDrafts } from './service-drafts.ts';
import type { releasePublications } from '@platfolio/deployments/release-publications';
import { isAppAccessReview, type appAccessReviews } from '@platfolio/deployments/app-access-reviews';

export function bindReviewApplications(contract: ProductContract, context: KernelContext,
  connections: readonly ReturnType<typeof bindConnectionReviews>[], workspace: ReturnType<typeof bindWorkspaceLaunch> | undefined,
  starters?: ReturnType<typeof starterReviews>, deployments?: ReturnType<typeof deploymentExecution>,
  builds?: ReturnType<typeof sourceBuilds>, retryRetention?: ReturnType<typeof bindSpokeAcquisitions>['retryOperation'],
  domains?: ReturnType<typeof bindAppDomains>, retryCheckpoint?: ReturnType<typeof appCheckpoints>['retry'],
  handover?: ReturnType<typeof bindAppHandover>, services?: ReturnType<typeof bindServiceDrafts>, appAccess?: ReturnType<typeof appAccessReviews>, releases?: ReturnType<typeof releasePublications>, listing?: ReturnType<typeof marketplaceListingDecisions>, managedUpdates?: ManagedUpdateServices, integrations?: ReturnType<typeof bindIntegrationMarketplace>, serverSpokes?: ReturnType<typeof bindServerRunners>, managedRunners?: ReturnType<typeof managedRunnerReviews>, sharedFleet?: ReturnType<typeof bindSharedFleetReviews>, fleetCertificates?: ReturnType<typeof bindFleetCertificateReviews>, commerceRenewals?: ReturnType<typeof bindCommerceRenewals>, sellerReviews?: ReturnType<typeof bindCommerceSellerReviews>, supportDrafts?: ReturnType<typeof bindSupportDrafts>) {
  const { store } = context;
  async function cancel(personId: string, id: string) {
    const saved = await store.readWorkspaceReview(id, personId);
    const review = saved?.document as StoredReviewDocument | undefined;
    if (!saved || !review || !('kind' in review)) return { status: 404 } as const;
    if (review.kind === 'service-binding' && review.intent === 'replace') {
      return await services?.placement?.cancel(review, saved) ?? { status: 404 } as const;
    }
    if (review.kind !== 'deployment') return { status: 404 } as const;
    return await deployments?.cancel(review, saved) ?? { status: 503 } as const;
  }
  return {
    route: bindProtectedOperation(contract, context, 'applyPlan', async ({ path, operator, body }) => {
      const saved = await store.readWorkspaceReview(String(path.planId), operator.person.id);
      if (!saved) return { status: 404 };
      const review = saved.document as StoredReviewDocument;
      if ('kind' in review && review.kind === 'app-health') return { status: 404 };
      if ('kind' in review && isAppAccessReview(review) && operator.claims.clientId !== 'platfolio-web') return { status: 403 };
      const input = body as components['schemas']['Apply'];
      if (input.digest !== saved.digest || input.approvalId !== saved.approvalId) return { status: 412 };
      if ('kind' in review && review.kind === 'support-draft') {
        if (operator.claims.clientId !== 'platfolio-web') return { status: 403 };
        return await supportDrafts?.apply(review, saved, input.approvalId) ?? { status: 404 };
      }
      if ('kind' in review && review.kind === 'commerce-seller') {
        if (operator.claims.clientId !== 'platfolio-web') return { status: 403 };
        return await sellerReviews?.apply(review, saved, input.approvalId) ?? { status: 404 };
      }
      if ('kind' in review && (review.kind === 'development-renewal' || review.kind === 'coverage-renewal')) {
        if (operator.claims.clientId !== 'platfolio-web') return { status: 403 };
        return await commerceRenewals?.apply(review, saved, input.approvalId) ?? { status: 404 };
      }
      if ('kind' in review && review.kind === 'server-certificate-renewal') return await fleetCertificates?.apply(review, operator) ?? { status: 404 };
      if ('kind' in review && review.kind === 'shared-server-fleet') return await sharedFleet?.apply(review, operator) ?? { status: 404 };
      if ('kind' in review && review.kind === 'managed-server-runner-rollout') {
        return await managedRunners?.apply(review, operator) ?? { status: 404 };
      }
      if ('kind' in review && review.kind === 'server-fabric-workspace') {
        return await serverSpokes?.fabric.apply(review, input.approvalId, operator) ?? { status: 404 };
      }
      if ('kind' in review && review.kind === 'server-spoke') {
        return await serverSpokes?.apply(review, input.approvalId, operator) ?? { status: 404 };
      }
      if ('kind' in review && review.kind === 'integration-activation') {
        return await integrations?.apply(review, saved, operator) ?? { status: 404 };
      }
      if ('kind' in review && review.kind === 'managed-update-local') {
        return await managedUpdates?.local?.apply(review, saved, operator) ?? { status: 404 };
      }
      if ('kind' in review && review.kind === 'marketplace-listing-decision') {
        if (operator.claims.clientId !== 'platfolio-web') return { status: 403 };
        return await listing?.apply(review, saved, input.approvalId) ?? { status: 404 };
      }
      if ('kind' in review && review.kind === 'release-publication') {
        if (operator.claims.clientId !== 'platfolio-web') return { status: 403 };
        return await releases?.apply(review, saved, input.approvalId) ?? { status: 404 };
      }
      if ('kind' in review && isAppAccessReview(review)) {
        return await appAccess?.apply(review, saved, input.approvalId) ?? { status: 404 };
      }
      if ('kind' in review && review.kind === 'service-publication') {
        if (operator.claims.clientId !== 'platfolio-web') return { status: 403 };
        return await services?.publication?.apply(review, saved, input.approvalId) ?? { status: 404 };
      }
      if ('kind' in review && review.kind === 'service-binding') {
        if (operator.claims.clientId !== 'platfolio-web') return { status: 403 };
        return await services?.placement?.apply(review, saved, input.approvalId) ?? { status: 404 };
      }
      if ('kind' in review && review.kind === 'service-retirement') {
        if (operator.claims.clientId !== 'platfolio-web') return { status: 403 };
        return await services?.retirement?.apply(review, saved, input.approvalId) ?? { status: 404 };
      }
      if ('kind' in review && review.kind === 'registry-handover') {
        if (operator.claims.clientId !== 'platfolio-web') return { status: 403 };
        const selection = HandoverSelectionSchema.safeParse(review);
        return selection.success ? await handover?.apply(selection.data, saved, input.approvalId) ?? { status: 404 } : { status: 404 };
      }
      if ('kind' in review && review.kind === 'spoke-restore') return { status: 404 };
      if ('kind' in review && review.kind === 'app-domain') {
        if (operator.claims.clientId !== 'platfolio-web' || review.command.action === 'list') return { status: 403 };
        return await domains?.apply(review, saved, input.approvalId) ?? { status: 404 };
      }
      if ('kind' in review && review.kind === 'deployment') {
        if (operator.claims.clientId !== 'platfolio-web') return { status: 403 };
        return await deployments?.apply(review, saved, input.approvalId) ?? { status: 503 };
      }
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
    retry: bindProtectedOperation(contract, context, 'retryOperation', async ({ path, operator, headers }) => {
      const id = String(path.operationId);
      const key = headers.get('Idempotency-Key')!;
      if (operator.claims.clientId === 'platfolio-web' || operator.claims.scope.includes('plan:retry')) {
        const retention = await retryRetention?.(operator.person.id, id, key);
        if (retention) return retention;
      }
      if (operator.claims.clientId !== 'platfolio-web') return { status: 403 };
      const checkpoint = await retryCheckpoint?.(operator.person.id, id, key);
      if (checkpoint) return checkpoint;
      const build = await builds?.retry(operator.person.id, id, key);
      if (build) return build;
      const saved = await store.readWorkspaceReview(id, operator.person.id);
      const review = saved?.document as StoredReviewDocument | undefined;
      if (!saved || !review || !('kind' in review)) return { status: 404 };
      if (review.kind === 'server-spoke') return await serverSpokes?.retry(review, operator) ?? { status: 404 };
      if (review.kind === 'managed-update-local') return await managedUpdates?.local?.apply(review, saved, operator, key) ?? { status: 404 };
      if (review.kind === 'release-publication' && saved.approvalId) {
        return await releases?.apply(review, saved, saved.approvalId, true) ?? { status: 404 };
      }
      if (review.kind === 'service-publication' && saved.approvalId) return await services?.publication?.apply(review, saved, saved.approvalId, true) ?? { status: 404 };
      if (review.kind === 'service-binding' && saved.approvalId) return await services?.placement?.apply(review, saved, saved.approvalId, true) ?? { status: 404 };
      if (review.kind === 'service-retirement' && saved.approvalId) return await services?.retirement?.apply(review, saved, saved.approvalId, true) ?? { status: 404 };
      if (isAppAccessReview(review) && saved.approvalId) return await appAccess?.apply(review, saved, saved.approvalId, true) ?? { status: 404 };
      if (review.kind !== 'deployment') return { status: 404 };
      return await deployments?.retry(review, saved) ?? { status: 503 };
    }),
    confirmRailwayAppProjectRemoval: bindProtectedOperation(contract, context, 'confirmRailwayAppProjectRemoval', async ({ path, body, operator }) => {
      if (operator.claims.clientId !== 'platfolio-web') return { status: 403 };
      const saved = await store.readWorkspaceReview(String(path.operationId), operator.person.id);
      const review = saved?.document as StoredReviewDocument | undefined;
      if (!saved || !review || !('kind' in review) || review.kind !== 'deployment') return { status: 404 };
      return await deployments?.confirmRailwayAppProjectRemoval(review, saved, (body as { projectName: string }).projectName) ?? { status: 503 };
    }),
    cancel: bindProtectedOperation(contract, context, 'cancelOperation', async ({ path, operator }) => {
      if (operator.claims.clientId !== 'platfolio-web' && !operator.claims.scope.includes('plan:cancel')) return { status: 403 };
      const saved = await store.readWorkspaceReview(String(path.operationId), operator.person.id);
      const review = saved?.document as StoredReviewDocument | undefined;
      if (review && 'kind' in review && review.kind === 'server-spoke') {
        return await serverSpokes?.cancel(review, operator) ?? { status: 404 };
      }
      return cancel(operator.person.id, String(path.operationId));
    }),
    cancelTool: (deployments || services?.placement) && bindRecordTool(contract, 'cancelOperation', (args, personId) => cancel(personId, String(args.operationId)), 'cancel'),
    async readOperation(personId: string, id: string, interactive: boolean) {
      const handoverOperation = await handover?.readOperation(personId, id);
      if (handoverOperation) return handoverOperation;
      const publication = await services?.publication?.operation(personId, id);
      if (publication) return publication;
      const saved = await store.readWorkspaceReview(id, personId);
      if (!saved) return;
      const review = saved.document as StoredReviewDocument;
      if ('kind' in review && review.kind === 'server-spoke') return serverSpokes?.observe(review, personId);
      if ('kind' in review && review.kind === 'managed-server-runner-rollout') return managedRunners?.observe(review);
      if ('kind' in review && review.kind === 'support-draft') return interactive ? supportDrafts?.observe(review, saved) : undefined;
      if ('kind' in review && review.kind === 'commerce-seller') return interactive ? sellerReviews?.observe(review, saved) : undefined;
      if ('kind' in review && (review.kind === 'development-renewal' || review.kind === 'coverage-renewal')) return interactive ? commerceRenewals?.observe(review, saved) : undefined;
      if ('kind' in review && review.kind === 'server-certificate-renewal') return fleetCertificates?.observe(review, personId);
      if ('kind' in review && review.kind === 'shared-server-fleet') return sharedFleet?.observe(review, personId);
      if ('kind' in review && review.kind === 'server-fabric-workspace') return serverSpokes?.fabric.observe(review, personId);
      if ('kind' in review && review.kind === 'integration-activation') return integrations?.observe(review, personId);
      if ('kind' in review && review.kind === 'managed-update-local') {
        const operation = await managedUpdates?.local?.readOperation(review, saved, personId, interactive);
        return operation ? { status: 202 as const, body: operation, location: operation.link.href } : undefined;
      }
      if (isManagedWorkspaceUpdate(review)) {
        if (!interactive || !managedUpdates?.hub || !saved.managedUpdateSubmission) return;
        const row = await store.managedUpdateJournal(review.target.id);
        const bound = row && await managedUpdates.hub.readBoundReview(row, saved.id);
        if (!row || !bound) return;
        const operation = managedUpdates.hub.operationView(bound.review, bound.saved, row);
        return { status: 202 as const, body: operation, location: operation.link.href };
      }
      if ('kind' in review && review.kind === 'marketplace-listing-decision') return listing?.observe(review, saved);
      if ('kind' in review && review.kind === 'release-publication') return releases?.readSubmission(review, saved);
      if ('kind' in review && isAppAccessReview(review)) return interactive ? appAccess?.operation(review, saved) : undefined;
      if ('kind' in review && review.kind === 'service-binding') return services?.placement?.operation(review, saved);
      if ('kind' in review && review.kind === 'service-retirement') return services?.retirement?.operation(review, saved);
      if ('kind' in review && (review.kind === 'spoke-restore' || review.kind === 'app-health' || review.kind === 'registry-handover' || review.kind === 'service-publication')) return;
      if ('kind' in review && review.kind === 'app-domain') return domains?.operation(review, saved);
      if ('kind' in review && review.kind === 'deployment') return deployments?.read(review, id);
      if ('kind' in review && review.kind === 'starter') return starters?.operation(review, saved.completedAt);
      if ('kind' in review && review.kind === 'connection') {
        const connection = connections.find(({ action }) => action === review.plan.action);
        return saved.completedAt ? connection?.operation(review, saved.completedAt) : undefined;
      }
      return workspace?.readHubUpdate(saved, interactive) ?? (saved.operation ? workspace?.operation(review, saved.operation, personId) : undefined);
    },
  };
}
