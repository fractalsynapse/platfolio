import { createHash, randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { RailwayEnvironmentRemoval, RailwayRetainedPlacement, Store } from '@platfolio/contracts';
import { hasDeploymentWork } from './app-removal-execution.ts';
import type { DeploymentAddress, DeploymentReview, ReadConnection } from './deployment-reviews.ts';

type Plan = components['schemas']['Plan'];
type Intent = components['schemas']['LifecyclePlanInput'];
type Blocker = Plan['blockers'][number];
type ReviewResult = { status: 201; body: Plan; location: string } |
  { status: 409 | 422; reason: string };
type ReviewStore = Pick<Store, 'latestAppDeployment' | 'readAppDeploymentEvidence' | 'findWorkspaceReviewByRequest' | 'listAppWork' | 'readAppDeployment'>;

export type InspectRetainedLifecycle = (review: DeploymentReview, personId: string) =>
  Promise<{ placement: RailwayRetainedPlacement } | { removal: RailwayEnvironmentRemoval } | { serverRemoval: NonNullable<Plan['serverFabricPlacement']> } | { blocker: Blocker }>;

export const retainedLifecycleAction = (action: string): action is 'stop_keep_data' | 'resume' | 'remove' =>
  action === 'stop_keep_data' || action === 'resume' || action === 'remove';
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function retainedLifecycleReviews(store: ReviewStore, siteOrigin: string, installationId: string, readConnection: ReadConnection,
  reserve: (review: DeploymentReview, address: DeploymentAddress, key: string, digest: string) => Promise<ReviewResult>,
  inspect?: InspectRetainedLifecycle) {
  return async (address: DeploymentAddress, input: Intent, requestKey: string, mappingRevision: string): Promise<ReviewResult> => {
    if (!retainedLifecycleAction(input.action) || input.candidateReleaseId || input.stagingDeploymentId || input.previousDeploymentId ||
        input.restorePointId || input.service) {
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
    if (removing && !active && !input.expectedAppliedDigest && !await hasDeploymentWork(store, address)) {
      const id = randomUUID();
      const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
      const review: DeploymentReview = {
        kind: 'deployment', mappingRevision, unusedEnvironmentRemoval: true,
        plan: { id, action: 'remove', expiresAt, digest: 'sha256:' + hash([id, intentDigest, expiresAt, mappingRevision, 'unused']),
          scope: { installationId, teamId, appId: address.appId, environment: address.environment },
          approval: 'human', changes: ['Remove this unused environment from Portfolio.',
            'Keep the app’s source, build and review history. There is no recorded deployment to remove.'],
          blockers: [], review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href } },
      };
      return reserve(review, address, requestKey, intentDigest);
    }
    const found = active && await store.readAppDeploymentEvidence({ ...address, id: active.id });
    const saved = found?.review as DeploymentReview | undefined;
    const pin = saved?.plan.proposed;
    const plan = saved?.providerPlan;
    if (!active?.observed?.length || saved?.kind !== 'deployment' || !plan || !active.projectId || (!removing && !pin) ||
        active.action === 'remove' || !removing && resuming !== (active.action === 'stop_keep_data') ||
        resuming && !saved.retainedPlacement) {
      return { status: 422, reason: resuming ? 'Resume requires a confirmed stop with retained storage.'
        : removing ? 'Removal requires a verified deployment in the selected environment.'
          : 'Keep data requires a verified deployment that is running.' };
    }
    if (input.expectedAppliedDigest && input.expectedAppliedDigest !== pin?.digest) {
      return { status: 409, reason: 'The applied release changed. Open the environment again to review its current release.' };
    }
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    const fleetRemoval = removing && plan.provider === 'server';
    const connection = fleetRemoval ? undefined : await readConnection(address, saved.plan.targetConnection);
    const workspace = saved.providerTarget;
    const connected = fleetRemoval ? Boolean(workspace && saved.plan.targetConnection === 'server' &&
      saved.plan.serverFabricPlacement && saved.appIntegrations?.server &&
      (!input.hostingConnectionId || input.hostingConnectionId === 'server'))
      : connection?.status === 'verified' && connection.id === saved.plan.targetConnection &&
        workspace && connection.allowedResources?.includes(workspace) && (!input.hostingConnectionId || input.hostingConnectionId === connection.id);
    const review: DeploymentReview = {
      kind: 'deployment', mappingRevision, previousDeploymentId: active.id, providerPlan: plan,
      ...(fleetRemoval && saved.appIntegrations ? { appIntegrations: saved.appIntegrations } : {}),
      ...(workspace ? { providerTarget: workspace } : {}),
      ...(saved.buildId ? { buildId: saved.buildId } : {}),
      ...(saved.artifactReceiptId ? { artifactReceiptId: saved.artifactReceiptId } : {}),
      ...(saved.stagingDeploymentId ? { stagingDeploymentId: saved.stagingDeploymentId } : {}),
      ...(saved.rollbackTargetId ? { rollbackTargetId: saved.rollbackTargetId } : {}),
      ...((resuming || removing) && saved.retainedPlacement ? { retainedPlacement: saved.retainedPlacement } : {}),
      plan: { id, action: input.action, expiresAt, digest: 'sha256:' + '0'.repeat(64), scope: saved.plan.scope,
        approval: 'human', ...(pin ? { expected: pin, proposed: pin } : {}),
        ...(saved.plan.targetConnection ? { targetConnection: saved.plan.targetConnection } : {}),
        review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href },
        services: saved.plan.services?.map((service) => ({ ...service, change: removing ? 'remove' as const : 'reuse' as const })) ?? [],
        changes: removing ? [fleetRemoval ? 'Permanently remove the reviewed Server Fleet placement ' + active.projectId + '.'
          : 'Permanently remove the reviewed workloads, domains and disks in this environment.',
          'Keep other environments, the app’s release history, and recovery records. Export any data you still need before removal.']
        : [resuming ? 'Start the saved application services on their verified image digests.'
          : 'Stop workloads only in the selected environment.',
        'Keep the current project, storage, domains, and applied release.'],
        blockers: connected ? [] : [{ code: 'provider_authorization_required', message: fleetRemoval ? 'Verify the Server Fleet placement used by this deployment.' : 'Reconnect the Railway workspace used by this deployment.' }],
      },
    };
    if (connected) {
      const checked = inspect && await inspect(review, personId);
      if (checked && 'placement' in checked) review.retainedPlacement = checked.placement;
      else if (checked && 'serverRemoval' in checked) {
        review.plan.serverFabricPlacement = checked.serverRemoval;
        const environment = plan.environments[0]!;
        const disks = (environment.volumes ?? []).map(({ name, mountPath }) => 'Delete ' + name + ' mounted at ' + mountPath);
        disks.push(...environment.databases.map(({ name }) => 'Delete the managed database disk for ' + name));
        const hostname = saved.appIntegrations?.server?.ingress?.hostname;
        const resources = [...disks, ...(hostname ? ['Remove hostname ' + hostname] : [])];
        if (resources.length + review.plan.changes.length > 100) {
          review.plan.blockers.push({ code: 'precondition_failed', message: 'Platfolio cannot show the complete Fleet removal scope in this review.' });
        } else {
          review.plan.changes.push(...resources.map(line => line.slice(0, 500)));
        }
      } else if (checked && 'removal' in checked) {
        review.removal = checked.removal;
        review.plan.services = checked.removal.placement.workloads.map(({ name, image }) => {
          const prior = saved.plan.services?.find(({ service }) => service === name);
          return { kind: plan.environments[0]?.databases.some(row => row.name === name) ? 'storage' : 'worker',
            ...prior, service: name, imageDigest: image.slice(image.lastIndexOf('@') + 1), change: 'remove' };
        });
      }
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
    review.plan.digest = 'sha256:' + hash([id, intentDigest, expiresAt, mappingRevision, active.id, pin?.digest, plan.planHash, review.retainedPlacement, review.removal, ...(review.plan.serverFabricPlacement ? [review.plan.serverFabricPlacement] : [])]);
    return reserve(review, address, requestKey, intentDigest);
  };
}
