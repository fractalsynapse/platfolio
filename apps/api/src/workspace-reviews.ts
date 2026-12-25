import type { bindSupportDrafts, SupportDraftReview } from './support-drafts.ts';
import type { bindCommerceSellerReviews, CommerceSellerReview } from './commerce-seller-reviews.ts';
import type { bindCommerceRenewals, CommerceRenewalReview } from './commerce-renewals.ts';
import type { FleetCertificateReview, bindFleetCertificateReviews } from './fleet-certificate-reviews.ts';
import type { SharedFleetReview, bindSharedFleetReviews } from './shared-fleet-reviews.ts';
import type { ManagedRunnerReview, managedRunnerReviews } from './managed-runner-reviews.ts';
import type { WorkspaceFabricReview } from './server-fabric-workspace-reviews.ts';
import type { bindServerRunners } from './server-runners.ts';
import type { ServerSpokeReview } from './server-spoke-reviews.ts';
import type { bindIntegrationMarketplace, IntegrationReview } from './integration-marketplace.ts';
import type { ListingDecisionReview } from '../../../packages/deployments/src/marketplace-listing-decisions.ts';
import type { ReleasePublicationReview } from '@platfolio/deployments/release-publications';
import { workspaceRailwayHostnames } from '../../../packages/contracts/src/railway-installation-addresses.ts';
import { createHash, randomUUID } from 'node:crypto';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { workspacePackages } from '@platfolio/workspaces/spoke-packages';
import { railwayProjectConnectionId, type workspaceConnections } from '@platfolio/workspaces/connections';
import { addressFingerprint, createWorkspaceReview, presentWorkspaceReview, type WorkspaceReview } from '@platfolio/workspaces/plan-review';
import { presentDomainReview, type DomainReview } from '@platfolio/workspaces/domains';
import { bindProtectedOperation } from './protected-operation.ts';
import { bindOperatorReader } from './operator-reader.ts';
import type { StarterReview } from '@platfolio/deployments/starter-review';
import type { DeploymentReview } from '@platfolio/deployments/reviews';
import type { ConnectionReview } from './connection-reviews.ts';
import type { AppDomainReview } from '@platfolio/deployments/domains';
import type { AppHealthReview } from '@platfolio/deployments/health';
import type { WorkspaceRemovalReview } from '@platfolio/workspaces/removal';
import type { workspaceRemoval } from './workspace-removal.ts';
import { presentRegistryHandoverPlan } from '@platfolio/deployments/registry-handover';
import { HandoverSelectionSchema, type HandoverSelection } from '../../../packages/contracts/src/handover-evidence.ts';
import { bindRecordTool } from './record-tool.ts';
import type { ProductProblem } from './product-problem.ts';
import type { bindSpokeRecovery, SpokeRestoreReview } from './spoke-recovery.ts';
import type { ServicePublicationReview } from '@platfolio/deployments/service-publications';
import type { ServiceBindingReview } from '@platfolio/deployments/service-binding-changes';
import type { ServiceReplacementReview } from '@platfolio/deployments/service-binding-replacements';
import type { ServiceRetirementReview } from '@platfolio/deployments/service-retirements';
import { isAppAccessReview, type AppAccessReview } from '@platfolio/deployments/app-access-reviews';

import { isManagedWorkspaceUpdate, type bindManagedWorkspaceUpdates } from './managed-workspace-updates.ts';
import type { LocalWorkspaceUpdateReview, bindWorkspaceUpdateAvailability } from './workspace-update-availability.ts';
export type ManagedUpdateServices = {
  local: ReturnType<typeof bindWorkspaceUpdateAvailability> | undefined;
  hub: ReturnType<typeof bindManagedWorkspaceUpdates> | undefined;
};

export type StoredReviewDocument = FleetCertificateReview | SharedFleetReview | ManagedRunnerReview | WorkspaceFabricReview | ServerSpokeReview | LocalWorkspaceUpdateReview | WorkspaceReview | DomainReview | ConnectionReview | StarterReview | DeploymentReview | AppDomainReview |
  WorkspaceRemovalReview | SpokeRestoreReview | AppHealthReview | HandoverSelection | ServicePublicationReview | ServiceBindingReview | ServiceReplacementReview |
  ServiceRetirementReview | AppAccessReview | ReleasePublicationReview | ListingDecisionReview | IntegrationReview | CommerceRenewalReview | CommerceSellerReview | SupportDraftReview;

const hash = (input: unknown) => createHash('sha256').update(JSON.stringify(input)).digest('hex');
type WorkspacePreview = { status: 201; body: components['schemas']['Plan']; location: string } |
  { status: 403 | 404 | 409 | 422 | 503; reason?: string; code?: ProductProblem['code']; next?: ProductProblem['next'] };

export function bindWorkspaceReviews(contract: ProductContract, context: KernelContext, config: BootConfig, siteOrigin: string,
  installationId: string, connections: ReturnType<typeof workspaceConnections> | undefined, deploymentAvailable: boolean,
  removal?: ReturnType<typeof workspaceRemoval>, recovery?: ReturnType<typeof bindSpokeRecovery>, servicePublicationAvailable = false, managedUpdates?: ManagedUpdateServices, integrations?: ReturnType<typeof bindIntegrationMarketplace>, serverSpokes?: ReturnType<typeof bindServerRunners>, managedRunners?: ReturnType<typeof managedRunnerReviews>, sharedFleet?: ReturnType<typeof bindSharedFleetReviews>, fleetCertificates?: ReturnType<typeof bindFleetCertificateReviews>, commerceRenewals?: ReturnType<typeof bindCommerceRenewals>, sellerReviews?: ReturnType<typeof bindCommerceSellerReviews>, supportDrafts?: ReturnType<typeof bindSupportDrafts>) {
  const { store } = context;
  const secret = config.hubBootstrapKey;
  const packages = workspacePackages(store, config.installation?.configuration, config.build);
  async function preview(owner: { teamId: string; personId: string }, intent: components['schemas']['SpokePlanInput'],
    key: string, email?: string): Promise<WorkspacePreview> {
    const member = await store.getTeamMember(owner.teamId, owner.personId);
    if (!member.ok) return { status: 404 };
    if (member.value.role !== 'owner') return { status: 403 };
    if (intent.action === 'remove') return await removal?.preview(owner, intent, key) ?? { status: 503 };
    const selected = await packages.get(owner, intent.packageReleaseId);
    if (!selected) return intent.packageReleaseId.startsWith('spoke-custom-') ? { status: 404 }
      : packages.standard ? { status: 409, reason: 'The offered package changed. Review the current release.' }
        : { status: 503, reason: 'This hub has no verified private workspace installer' };
    const { release, recipe } = selected;
    if (release.buildEvidence?.digest !== intent.packageEvidenceDigest) {
      return { status: 409, reason: 'The selected package evidence changed. Review the current release.' };
    }
    const base = { id: randomUUID(), actorId: owner.personId, teamId: owner.teamId, installationId, release,
      ...(recipe ? { recipe } : {}), createdAt: new Date().toISOString() };
    let record: WorkspaceReview;
    if (intent.action === 'launch') {
      if (!email) return { status: 422, reason: 'Verify the owner email address before reviewing the launch' };
      if (!secret) return { status: 503, reason: 'This hub cannot prepare the first owner sign-in' };
      const connection = connections?.list(owner).find(({ id, status, allowedResources }) => id === intent.hostingConnectionId &&
        status === 'verified' && allowedResources?.includes(intent.providerWorkspace));
      if (!connection?.label) return { status: 422, reason: 'Authorize the Railway workspace before reviewing the launch' };
      if (!/^[a-z][a-z0-9-]{1,62}$/.test(intent.name)) return { status: 422, reason: 'Use a project name starting with a letter' };
      const team = await store.getTeam(owner.teamId);
      if (!team.ok) return { status: 404 };
      const teamSlug = team.value.name;
      if (!workspaceRailwayHostnames(teamSlug, intent.name, 'production')) {
        return { status: 422, reason: 'Use a DNS-compatible workspace name and a team slug short enough for the Railway addresses' };
      }
      record = createWorkspaceReview({ ...base, intent, workspaceName: connection.label, teamSlug,
        ownerAddressFingerprint: addressFingerprint(secret, owner.personId, email) });
    } else {
      const row = (await store.readTeamSpokeJournals(owner.teamId, owner.personId))?.find(({ id }) => id === intent.spokeId);
      if (!row) return { status: 404 };
      const recorded = await packages.installedPin(owner, row.packageReleaseId);
      if (!row.projectId || row.state !== 'ready' || !recorded || recorded.releaseId !== intent.expectedReleaseId ||
          recorded.releaseId === release.id || !row.environments.some(({ name, revision }) => name === 'production' && revision === recorded.sourceCommit)) {
        return { status: 409, reason: 'Reload the workspace and check the installed release before reviewing an update' };
      }
      const previous = await store.readWorkspaceReview(row.updateOperationId ?? row.id, owner.personId);
      const pinned = (previous?.document as Partial<WorkspaceReview> | undefined)?.release?.pin;
      const expected = previous?.operation?.id === row.id && previous.operation.projectId === row.projectId &&
        previous.operation.packageReleaseId === recorded.releaseId && pinned?.digest === recorded.digest &&
        pinned.recipeDigest === recorded.recipeDigest && pinned.sourceCommit === recorded.sourceCommit ? pinned : recorded;
      if (expected.images?.some(({ service }) => !release.pin.images?.some((workload) => workload.service === service))) {
        return { status: 422, reason: 'The offered package removes an installed service. Review its removal separately.' };
      }
      const { id, projectId, workspaceId, name, requested } = row;
      const target = { id, projectId, workspaceId, name, requested };
      const connectionId = railwayProjectConnectionId(owner, target);
      const connection = connections?.updateConnection(owner, target);
      if (!connection) {
        const team = await store.getTeam(owner.teamId);
        return { status: 422, code: 'provider_authorization_required',
          reason: 'Reconnect the original Railway project before reviewing its update.',
          ...(team.ok ? { next: { rel: 'reconnect_railway', label: 'Reconnect Railway',
            href: new URL(`/dashboard/teams/${encodeURIComponent(team.value.name)}/spokes/${encodeURIComponent(id)}`, siteOrigin).href } } : {}) };
      }
      record = createWorkspaceReview({ ...base, intent, workspaceName: connection.label, hostingConnectionId: connectionId, target, expected });
    }
    const requestKey = hash(key);
    const intentDigest = hash([installationId, record.intent, release.pin.digest,
      'target' in record ? [record.target, record.hostingConnectionId] : [record.ownerAddressFingerprint, record.teamSlug]]);
    const stored = await store.reserveWorkspaceReview({ id: record.id, actorId: owner.personId, teamId: owner.teamId, requestKey,
      intentDigest, digest: record.digest, expiresAt: record.expiresAt, document: record });
    if (!stored) return { status: 409, reason: 'This request key already refers to different launch details' };
    const view = presentWorkspaceReview(stored.document as WorkspaceReview, siteOrigin);
    return { status: 201, body: view, location: view.review!.href };
  }
  const plan = bindProtectedOperation(contract, context, 'planSpokeChange', ({ operator, path, body, headers }) =>
    preview({ teamId: String(path.teamId), personId: operator.person.id }, body as components['schemas']['SpokePlanInput'],
      headers.get('Idempotency-Key')!, operator.claims.emailVerified ? operator.claims.email : undefined));

  const reader = bindOperatorReader(contract, context, 'getPlan', async (personId, { path }, operator) => {
    const stored = await store.readWorkspaceReview(String(path.planId), personId);
    if (!stored) return { status: 404 };
    const review = stored.document as StoredReviewDocument;
    if (isManagedWorkspaceUpdate(review)) {
      if (operator?.claims.clientId !== 'platfolio-web') return { status: 404 };
      const row = await store.managedUpdateJournal(review.target.id);
      const bound = row && await managedUpdates?.hub?.readBoundReview(row, stored.id);
      if (!row || !bound) return { status: 404 };
      const body = managedUpdates!.hub!.planView(bound.review, row);
      return { status: 200, body };
    }
    if ('kind' in review) {
      if (review.kind === 'support-draft') return operator?.claims.clientId === 'platfolio-web' &&
        await supportDrafts?.readable(review, personId, stored.teamId) ? { status: 200, body: review.plan } : { status: 404 };
      if (review.kind === 'commerce-seller') return operator?.claims.clientId === 'platfolio-web' &&
        await sellerReviews?.readable(review, personId, stored.teamId) ? { status: 200, body: review.plan } : { status: 404 };
      if ((review.kind === 'development-renewal' || review.kind === 'coverage-renewal')) return operator?.claims.clientId === 'platfolio-web' &&
        await commerceRenewals?.readable(review, personId, stored.teamId) ? { status: 200, body: review.plan } : { status: 404 };
      if (review.kind === 'server-certificate-renewal') return await fleetCertificates?.readable(review, stored.teamId, personId)
        ? { status: 200, body: review.plan } : { status: 404 };
      if (review.kind === 'shared-server-fleet') return await sharedFleet?.readable(review, stored.teamId, personId)
        ? { status: 200, body: review.plan } : { status: 404 };
      if (review.kind === 'server-spoke' || review.kind === 'managed-server-runner-rollout' || review.kind === 'server-fabric-workspace') {
        const membership = await store.getTeamMember(stored.teamId, personId);
        if (review.plan.scope.installationId !== installationId || !membership.ok || membership.value.role !== 'owner') return { status: 404 };
        return { status: 200, body: review.plan };
      }
      if (review.kind === 'integration-activation') return await integrations?.readPlan(review, operator) ?? { status: 404 };
      if (review.kind === 'managed-update-local') return await managedUpdates?.local?.authenticatedPlan(review, stored, operator) ?? { status: 404 };
      if (review.kind === 'registry-handover') {
        const selection = HandoverSelectionSchema.safeParse(review);
        return selection.success && selection.data.installationId === installationId && operator?.claims.clientId === 'platfolio-web'
          ? { status: 200, body: presentRegistryHandoverPlan(stored, selection.data, siteOrigin) } : { status: 404 };
      }
      if (review.kind === 'app-health') return { status: 404 };
      if (review.kind === 'release-publication' || review.kind === 'marketplace-listing-decision') {
        const membership = await store.getTeamMember(stored.teamId, personId);
        if (review.plan.scope.installationId !== installationId || !membership.ok ||
            membership.value.role !== 'owner') return { status: 404 };
      }
      if (isAppAccessReview(review) && (review.plan.scope.installationId !== installationId || operator?.claims.clientId !== 'platfolio-web')) {
        return { status: 404 };
      }
      if (review.kind === 'service-publication' && (!servicePublicationAvailable || review.plan.scope.installationId !== installationId)) return { status: 404 };
      if ((review.kind === 'service-binding' || review.kind === 'service-retirement') &&
          (!servicePublicationAvailable || review.plan.scope.installationId !== installationId)) return { status: 404 };
      if (review.kind === 'service-retirement' || review.kind === 'service-binding') {
        const membership = await store.getTeamMember(stored.teamId, personId);
        if (!membership.ok || membership.value.role !== 'owner') return { status: 404 };
      }
      if (review.kind === 'spoke-restore') return await recovery?.readPlan(operator, review) ?? { status: 404 };
      if (review.kind === 'app-domain' && review.command.action === 'list') return { status: 404 };
      if (review.kind !== 'domain') return { status: 200, body: review.plan };
      return review.command.action === 'probe' ? { status: 404 } : { status: 200, body: presentDomainReview(review, siteOrigin) };
    }
    const body = presentWorkspaceReview(review, siteOrigin);
    if ('target' in review && !stored.operation) {
      const owner = { teamId: review.teamId, personId };
      if (!connections?.updateConnection(owner, review.target)) {
        const team = await store.getTeam(owner.teamId);
        body.blockers = [{ code: 'provider_authorization_required', message: 'Reconnect the original Railway project to continue.',
          ...(team.ok ? { next: { rel: 'reconnect_railway', label: 'Reconnect Railway',
            href: new URL(`/dashboard/teams/${encodeURIComponent(team.value.name)}/spokes/${encodeURIComponent(review.target.id)}?railway=project-expired`, siteOrigin).href } } : {}) }];
      }
    }
    return { status: 200, body };
  });

  const approve = bindProtectedOperation(contract, context, 'approvePlan', async ({ operator, path, body }) => {
    const input = body as components['schemas']['ApprovalWrite'];
    const stored = await store.readWorkspaceReview(String(path.planId), operator.person.id);
    if (!stored) return { status: 404 };
    if (input.intendedExecutorGrantId) return { status: 422, reason: 'Apply this change from the first-party browser' };
    const review = stored.document as StoredReviewDocument;
    if (isManagedWorkspaceUpdate(review)) return { status: 403, reason: 'Approve this update from the private workspace.' };
    if ('kind' in review && review.kind === 'support-draft' && (operator.claims.clientId !== 'platfolio-web' ||
        !await supportDrafts?.readable(review, operator.person.id, stored.teamId))) return { status: 404 };
    if ('kind' in review && review.kind === 'commerce-seller' && (operator.claims.clientId !== 'platfolio-web' ||
        !await sellerReviews?.readable(review, operator.person.id, stored.teamId))) return { status: 404 };
    if ('kind' in review && (review.kind === 'development-renewal' || review.kind === 'coverage-renewal') && (operator.claims.clientId !== 'platfolio-web' ||
        !await commerceRenewals?.readable(review, operator.person.id, stored.teamId))) return { status: 404 };
    if ('kind' in review && review.kind === 'managed-update-local') {
      if (!managedUpdates?.local) return { status: 404 };
      const blocker = await managedUpdates.local.canApprove(review, stored, operator);
      if (blocker) return blocker;
    }
    if ('kind' in review && review.kind === 'server-certificate-renewal') {
      if (!fleetCertificates) return { status: 404 };
      const blocker = await fleetCertificates.approve(review, operator);
      if (blocker) return blocker;
    }
    if ('kind' in review && review.kind === 'shared-server-fleet') {
      if (!sharedFleet) return { status: 404 };
      const blocker = await sharedFleet.approve(review, operator);
      if (blocker) return blocker;
    }
    if ('kind' in review && review.kind === 'managed-server-runner-rollout') {
      if (!managedRunners) return { status: 404 };
      const blocker = await managedRunners.canApprove(review, operator, input.acceptedAcmeAgreements);
      if (blocker) return blocker;
    }
    if ('kind' in review && review.kind === 'server-fabric-workspace') {
      if (!serverSpokes) return { status: 404 };
      const blocker = await serverSpokes.fabric.canApprove(review, operator);
      if (blocker) return blocker;
    }
    if ('kind' in review && review.kind === 'server-spoke') {
      if (!serverSpokes) return { status: 404 };
      const blocker = await serverSpokes.canApprove(review, operator);
      if (blocker) return blocker;
    }
    if ('kind' in review && review.kind === 'integration-activation') {
      if (!integrations) return { status: 404 };
      const blocker = await integrations.approve(review, operator);
      if (blocker) return blocker;
    }
    if ('kind' in review && review.kind === 'registry-handover' && (review.installationId !== installationId ||
      operator.claims.clientId !== 'platfolio-web')) return { status: 404 };
    if ('kind' in review && review.kind === 'app-health') return { status: 404 };
    if ('kind' in review && (review.kind === 'release-publication' || review.kind === 'marketplace-listing-decision')) {
      if (review.plan.scope.installationId !== installationId || operator.claims.clientId !== 'platfolio-web') return { status: 404 };
      const membership = await store.getTeamMember(stored.teamId, operator.person.id);
      if (!membership.ok || membership.value.role !== 'owner') return { status: 404 };
      if (review.plan.blockers.length) return { status: 422, reason: 'Resolve the release blockers before approving.' };
    }
    if ('kind' in review && isAppAccessReview(review)) {
      if (review.plan.scope.installationId !== installationId || operator.claims.clientId !== 'platfolio-web') return { status: 404 };
      if (review.plan.blockers.length) return { status: 422, reason: 'Verify the app enrollment requirements before approving.' };
    }
    if ('kind' in review && review.kind === 'service-publication') {
      if (!servicePublicationAvailable || review.plan.scope.installationId !== installationId) return { status: 404 };
      if (review.plan.blockers.length) return { status: 422, reason: 'Resolve the publication blockers before approving.' };
    }
    if ('kind' in review && (review.kind === 'service-binding' || review.kind === 'service-retirement')) {
      if (!servicePublicationAvailable || review.plan.scope.installationId !== installationId || operator.claims.clientId !== 'platfolio-web') return { status: 404 };
      const membership = await store.getTeamMember(stored.teamId, operator.person.id);
      if (!membership.ok || membership.value.role !== 'owner') return { status: 404 };
      if (review.plan.blockers.length) return { status: 422, reason: 'Resolve the binding blockers before approving.' };
    }
    if ('kind' in review && review.kind === 'spoke-restore') return { status: 422, reason: 'Approve restoration in the owner recovery runner.' };
    if ('kind' in review && review.kind === 'app-domain') {
      if (review.command.action === 'list') return { status: 404 };
      if (review.plan.blockers.length) return { status: 422, reason: review.plan.blockers[0]!.message };
    }
    if ('kind' in review && review.kind === 'deployment') {
      if (review.plan.blockers.length) return { status: 422, reason: 'Resolve the deployment blockers before requesting approval' };
      if (!deploymentAvailable) return { status: 503, reason: 'Deployment execution is unavailable' };
    }
    if ('kind' in review && review.kind === 'domain' && review.command.action === 'probe') return { status: 404 };
    if (!('kind' in review)) {
      const owner = { teamId: stored.teamId, personId: operator.person.id };
      const member = await store.getTeamMember(owner.teamId, owner.personId);
      if (!member.ok) return { status: 404 };
      if (member.value.role !== 'owner') return { status: 403 };
      const selected = await packages.get(owner, review.release.id, Boolean(stored.approvalId));
      if (selected?.release.pin.digest !== review.release.pin.digest) {
        return { status: 409, reason: 'The offered package changed. Request a new review.' };
      }
    }
    const approved = await store.approveWorkspaceReview(stored.id, operator.person.id, input.digest, randomUUID(), new Date().toISOString());
    if (!approved?.approvalId) return { status: 409, reason: 'The reviewed package changed or the review expired' };
    return { status: 200, body: { id: approved.approvalId, planId: approved.id, digest: approved.digest, expiresAt: approved.expiresAt } };
  });

  const removalTool = removal && bindRecordTool(contract, 'planSpokeChange', async (args, personId) => {
    const intent = args.input as components['schemas']['SpokePlanInput'];
    if (intent.action === 'launch') return { status: 422, reason: 'Review the launch in the hub.' };
    return preview({ teamId: String(args.teamId), personId }, intent, String(args.requestKey));
  }, 'preview');
  return { plan, approve, reader, removalTool };
}
