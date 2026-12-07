import { createHash, randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { RailwayEnvironmentRemoval, RailwayRetainedPlacement, Store } from '@platfolio/contracts';
import type { DeploymentAddress, DeploymentReview, ReadConnection } from './deployment-reviews.ts';

type Plan = components['schemas']['Plan'];
type Intent = components['schemas']['LifecyclePlanInput'];
type Blocker = Plan['blockers'][number];
type ReviewResult = { status: 201; body: Plan; location: string } |
  { status: 409 | 422; reason: string };
type ReviewStore = Pick<Store, 'latestAppDeployment' | 'readAppDeploymentEvidence' | 'findWorkspaceReviewByRequest'>;

export type InspectRetainedLifecycle = (review: DeploymentReview, personId: string) =>
  Promise<{ placement: RailwayRetainedPlacement } | { removal: RailwayEnvironmentRemoval } | { blocker: Blocker }>;

export const retainedLifecycleAction = (action: string): action is 'stop_keep_data' | 'resume' | 'remove' =>
  action === 'stop_keep_data' || action === 'resume' || action === 'remove';
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function retainedLifecycleReviews(store: ReviewStore, siteOrigin: string, readConnection: ReadConnection,
  reserve: (review: DeploymentReview, address: DeploymentAddress, key: string, digest: string) => Promise<ReviewResult>,
  inspect?: InspectRetainedLifecycle) {
  return async (address: DeploymentAddress, input: Intent, requestKey: string, mappingRevision: string): Promise<ReviewResult> => {
    if (!retainedLifecycleAction(input.action) || input.candidateReleaseId || input.stagingDeploymentId || input.previousDeploymentId ||
        input.restorePointId || input.service || input.destination) {
      return { status: 422, reason: 'Choose a lifecycle action for the deployed environment.' };
    }
    const resuming = input.action === 'resume';
    const removing = input.action === 'remove';
    const { teamId, personId } = address;
    const intentDigest = hash(['retained-lifecycle', address, input.action, input.expectedAppliedDigest, input.hostingConnectionId]);
    const previous = await store.findWorkspaceReviewByRequest(teamId, personId, requestKey);
    if (previous) {
      const review = previous.document as DeploymentReview;
      return previous.intentDigest === intentDigest && review.kind === 'deployment' && review.plan.review
        ? { status: 201, body: review.plan, location: review.plan.review.href }
        : { status: 409, reason: 'Use a new request key to review this change.' };
    }
    const active = await store.latestAppDeployment(address);
    const found = active && await store.readAppDeploymentEvidence({ ...address, id: active.id });
    const saved = found?.review as DeploymentReview | undefined;
    const pin = saved?.plan.proposed;
    const plan = saved?.providerPlan;
    if (!active?.observed?.length || saved?.kind !== 'deployment' || !pin || !plan || !active.projectId ||
        active.action === 'remove' || !removing && resuming !== (active.action === 'stop_keep_data') ||
        resuming && !saved.retainedPlacement) {
      return { status: 422, reason: resuming ? 'Resume requires a confirmed stop with retained storage.'
        : removing ? 'Removal requires a verified deployment in the selected environment.'
          : 'Keep data requires a verified deployment that is running.' };
    }
    if (input.expectedAppliedDigest && input.expectedAppliedDigest !== pin.digest) {
      return { status: 409, reason: 'The applied release changed. Open the environment again to review its current release.' };
    }
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    const connection = await readConnection(address);
    const workspace = saved.providerTarget;
    const connected = connection?.status === 'verified' && connection.id === saved.plan.targetConnection &&
      workspace && connection.allowedResources?.includes(workspace) && (!input.hostingConnectionId || input.hostingConnectionId === connection.id);
    const review: DeploymentReview = {
      kind: 'deployment', mappingRevision, previousDeploymentId: active.id, providerPlan: plan,
      ...(workspace ? { providerTarget: workspace } : {}),
      ...(saved.buildId ? { buildId: saved.buildId } : {}),
      ...(saved.artifactReceiptId ? { artifactReceiptId: saved.artifactReceiptId } : {}),
      ...(saved.stagingDeploymentId ? { stagingDeploymentId: saved.stagingDeploymentId } : {}),
      ...(saved.rollbackTargetId ? { rollbackTargetId: saved.rollbackTargetId } : {}),
      ...((resuming || removing) && saved.retainedPlacement ? { retainedPlacement: saved.retainedPlacement } : {}),
      plan: { id, action: input.action, expiresAt, digest: 'sha256:' + '0'.repeat(64), scope: saved.plan.scope,
        approval: 'human', expected: pin, proposed: pin,
        ...(saved.plan.targetConnection ? { targetConnection: saved.plan.targetConnection } : {}),
        review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href },
        services: saved.plan.services?.map((service) => ({ ...service, change: removing ? 'remove' as const : 'reuse' as const })) ?? [],
        changes: removing ? ['Permanently remove the reviewed workloads, domains and disks in this environment.',
          'Keep other environments, the app’s release history, and recovery records. Export any data you still need before removal.']
        : [resuming ? 'Start the saved application services on their verified image digests.'
          : 'Stop workloads only in the selected environment.',
        'Keep the current project, storage, domains, and applied release.'],
        blockers: connected ? [] : [{ code: 'provider_authorization_required', message: 'Reconnect the Railway workspace used by this deployment.' }],
      },
    };
    if (connected) {
      const checked = inspect && await inspect(review, personId);
      if (checked && 'placement' in checked) review.retainedPlacement = checked.placement;
      else if (checked && 'removal' in checked) review.removal = checked.removal;
      else review.plan.blockers.push(checked?.blocker ?? { code: 'provider_unavailable', message: 'The private hosting worker is unavailable.' });
    }
    const placement = removing ? review.removal?.placement : review.retainedPlacement;
    if (placement) {
      if (removing && placement.volumes.length + (review.removal?.hostnames.length ?? 0) + review.plan.changes.length > 100) {
        review.plan.blockers.push({ code: 'precondition_failed', message: 'Platfolio cannot show the complete removal scope in this review.' });
      }
      review.plan.evidence = [{
        source: 'provider', freshness: resuming ? 'stale' : 'current', observedAt: active.updatedAt, result: 'verified',
        reference: active.id,
      }];
      review.plan.changes.push(...placement.volumes.slice(0, 98).map(({ serviceId, mountPath }) => {
        const owner = placement.workloads.find((row) => row.serviceId === serviceId);
        return ((removing ? 'Delete' : 'Keep') + ' the volume mounted at ' + mountPath + ' on ' + (owner?.name ?? 'the reviewed service') + '.').slice(0, 500);
      }));
      for (const hostname of review.removal?.hostnames ?? []) {
        if (review.plan.changes.length === 100) break;
        review.plan.changes.push('Remove hostname ' + hostname + '.');
      }
    }
    review.plan.digest = 'sha256:' + hash([id, intentDigest, expiresAt, mappingRevision, active.id, pin.digest, plan.planHash, review.retainedPlacement, review.removal]);
    return reserve(review, address, requestKey, intentDigest);
  };
}
