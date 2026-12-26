import type { HostingTarget, StateSnapshot } from '@platfolio/contracts';
import type { AppDeploymentRecord as Record } from '../../contracts/src/app-deployment.ts';
import type { ReviewedRedeploy, ReviewedRedeployResult } from '../../contracts/src/customer-hosting-commands.ts';
import { deploymentObservation } from './deployment-evidence.ts';
import type { DeploymentReview } from './deployment-reviews.ts';
import type { DependencyPlacement } from '../../contracts/src/deployment-dependency-placement.ts';

export type RedeployWorker = {
  redeploy(input: ReviewedRedeploy): Promise<ReviewedRedeployResult | undefined>;
  observe(target: HostingTarget): Promise<StateSnapshot | false | undefined>;
};
type Result = Pick<Record, 'state' | 'attempts' | 'reason' | 'observed' | 'projectId' | 'providerHostname' | 'placement' | 'configurationDeploymentId'>;
type Write = (record: Record, result: Result) => Promise<Record | undefined>;

export function renewalServices(placements: readonly DependencyPlacement[]) {
  return new Set(placements.flatMap(({ inputs, placement }) => [
    ...inputs.map(({ service }) => service), ...(placement.mode === 'bundled' ? [placement.service] : []),
  ]));
}

export function reviewedRedeployInput(review: DeploymentReview, target: HostingTarget, prior: Record): ReviewedRedeploy {
  const renewable = review.dependencyPlacements?.filter(({ id, renewable }) =>
    renewable && (!review.renewDependencyId || review.renewDependencyId === id));
  const dependencyRenewal = review.plan.action === 'redeploy' && !review.redeployService && !review.configurationWrite &&
    renewable?.length && prior.projectId ? { operationId: review.plan.id, projectId: prior.projectId, placements: renewable,
      ...(review.renewDependencyId ? { onlyPlacement: true as const } : {}) } : undefined;
  return { target, environment: prior.environment, previous: prior.observed!,
    ...((review.appIntegrations?.r2 || dependencyRenewal) && review.providerPlan ? { plan: review.providerPlan } : {}),
    ...(dependencyRenewal ? { dependencyRenewal } : {}),
    ...(review.redeployService ? { service: review.redeployService } : {}),
    ...(review.configurationWrite ? { configuration: review.configurationWrite } : {}),
    ...(review.memoryResize ? { resize: review.memoryResize } : {}) };
}

export async function applyReviewedRedeploy(current: Record, review: DeploymentReview, target: HostingTarget, prior: Record,
  worker: RedeployWorker, write: Write) {
  const previous = prior.observed!;
  const service = review.redeployService;
  const configuration = current.action === 'apply_configuration' || Boolean(review.memoryResize);
  const input = reviewedRedeployInput(review, target, prior);
  const renewing = input.dependencyRenewal?.onlyPlacement ? renewalServices(input.dependencyRenewal.placements) : undefined;

  async function reconcile(record: Record) {
    const acceptedDeployment = record.configurationDeploymentId;
    // An unrelated same-image redeploy proves nothing about this configuration write.
    const snapshot = (!configuration || acceptedDeployment) && await worker.observe(target);
    const observation = snapshot ? deploymentObservation(review.providerPlan!, snapshot, target.workspaceId) : undefined;
    const observed = observation?.observed;
    const ready = observation && (!prior.projectId || observation.projectId === prior.projectId) &&
      observed?.length === previous.length && previous.every((before) => {
        const after = observed.find(({ service: name }) => name === before.service);
        const unchanged = service && service !== before.service || renewing && !renewing.has(before.service);
        return after?.digest === before.digest && (unchanged ? after.deploymentId === before.deploymentId
          : after.deploymentId !== before.deploymentId && (!configuration || after.deploymentId === acceptedDeployment));
      });
    await write(record, ready ? { state: 'succeeded', attempts: record.attempts, ...observation }
      : { state: 'uncertain', attempts: record.attempts, reason: 'unconfirmed' });
  }

  if (current.attempts && !input.dependencyRenewal && (!configuration || current.configurationDeploymentId)) return reconcile(current);
  // A retry without an acknowledgement sends the same reviewed change. The worker only
  // writes while the reviewed deployments still match.
  const attempts = current.attempts + 1;
  const applying = await write(current, { state: 'applying', attempts });
  if (!applying) return;
  const result = await worker.redeploy(input);
  if (input.dependencyRenewal && (result === 'pending' || result === undefined)) {
    if (Date.now() - Date.parse(current.createdAt) >= 15 * 60_000) {
      await write(applying, { state: 'uncertain', attempts, reason: 'unconfirmed' });
    }
    return;
  }
  if (result === 'registry' || result === 'stale') {
    await write(applying, input.dependencyRenewal && current.attempts
      ? { state: 'uncertain', attempts, reason: 'unconfirmed' }
      : { state: 'failed', attempts: 0, reason: result === 'stale' ? 'pin_changed' : 'registry' });
    return;
  }
  if (configuration && typeof result === 'object') {
    const accepted = await write(applying, { state: 'applying', attempts, configurationDeploymentId: result.configurationDeploymentId });
    if (accepted) await reconcile(accepted);
    return;
  }
  await reconcile(applying);
}
