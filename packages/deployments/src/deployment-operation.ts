import { physicalServiceName, type HostingTarget, type StateSnapshot } from '@platfolio/contracts';
import type { components } from '@platfolio/api-contract/product-types';
import type { AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import { isPreparedRailwayService } from '../../contracts/src/railway-prepared-service.ts';
import { deploymentEvidence } from './deployment-evidence.ts';
import { issue, needsReview } from './deployment-problems.ts';
import type { DeploymentReview } from './deployment-reviews.ts';

export function canCancelBeforeDispatch(record: AppDeploymentRecord) {
  return record.attempts === 0 && ((record.action === 'promote_release' || record.action === 'stage_release') && record.state === 'queued' ||
    record.action === 'restore' && (record.state === 'queued' || record.state === 'uncertain'));
}

function canCheckPreparedCancellation(record: AppDeploymentRecord, review: DeploymentReview) {
  const pin = review.plan.proposed;
  return record.action === 'deploy' && !record.previous && !review.previousDeploymentId && !record.observed &&
    record.state === 'uncertain' && record.attempts > 0 && record.reason === 'unconfirmed' &&
    review.providerPlan?.provider === 'railway' &&
    (pin?.kind === 'release' || (pin?.kind === 'source' && Boolean(review.buildId)));
}

function confirmsPreparedCancellation(snapshot: StateSnapshot, target: HostingTarget,
  record: AppDeploymentRecord, review: DeploymentReview) {
  const pin = review.plan.proposed;
  const verified = pin?.kind === 'release' ? target.artifact : review.buildId && target.build?.id === review.buildId;
  if (!verified || target.provider !== 'railway' || !target.workspaceId || snapshot.instanceId !== record.appId ||
    snapshot.placement?.workspaceId !== target.workspaceId || snapshot.placement?.projectName !== target.name ||
    (record.projectId && snapshot.projectExternalId !== record.projectId)) return false;
  const planned = review.providerPlan?.environments.find(({ name }) => name === record.environment);
  return Boolean(planned?.services.length && planned.services.every(({ name }) => {
    const observed = snapshot.services.filter((service) => service.environment === record.environment &&
      service.name === physicalServiceName(name, record.environment));
    return observed.length === 1 && isPreparedRailwayService(observed[0]);
  }));
}

export async function canCancelPrepared(record: AppDeploymentRecord, review: DeploymentReview,
  hasApplied: () => Promise<AppDeploymentRecord | undefined>, readTarget: () => Promise<HostingTarget | undefined>,
  observe: (target: HostingTarget) => Promise<StateSnapshot | false | undefined>) {
  if (!canCheckPreparedCancellation(record, review) || await hasApplied()) return false;
  const target = await readTarget();
  if (!target) return false;
  const snapshot = await observe(target);
  return Boolean(snapshot && confirmsPreparedCancellation(snapshot, target, record, review));
}

export function deploymentOperation(siteOrigin: string, record: AppDeploymentRecord, review: DeploymentReview) {
  const { id, state, reason, createdAt, updatedAt } = record;
  const href = new URL('/dashboard/operations/' + id, siteOrigin).href;
  const removal = record.action === 'remove' ? record.removal : undefined;
  const projectRemoval = removal?.projectRemoval;
  const body: components['schemas']['Operation'] = {
    id, scope: review.plan.scope, action: record.action, state, createdAt, updatedAt, planId: id,
    link: { rel: 'operation', href },
    blockers: reason ? [issue(reason, record.action)] : [],
    evidence: deploymentEvidence(record, review),
    ...(removal ? { railwayAppRemoval: {
      disksHeldForDeletion: removal.volumesPendingDeletion.length,
      ...(projectRemoval && (projectRemoval.confirmedAt || state === 'uncertain' && reason === 'removal_pending') ? {
        project: { name: projectRemoval.name, ...(projectRemoval.confirmedAt ? { confirmedAt: projectRemoval.confirmedAt } : {}) },
      } : {}),
    } } : {}),
    ...(state === 'succeeded' && record.firstAdministrator ? { firstAdministrator: record.firstAdministrator } : {}),
    ...(review.plan.expected ? { before: review.plan.expected } : {}),
    cancellable: canCancelBeforeDispatch(record) || canCheckPreparedCancellation(record, review),
    retryable: (state === 'failed' || state === 'uncertain') && !needsReview(reason, record.action),
    ...(state === 'succeeded' && record.action !== 'remove' && review.plan.proposed ? { observed: review.plan.proposed } : {}),
  };
  return { status: 202, body, location: href } as const;
}
