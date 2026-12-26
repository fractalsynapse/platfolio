import type { HostingTarget, InfraPlan, StateSnapshot } from '@platfolio/contracts';
import type { AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import type { DeploymentWorker, DeploymentWrite, ImageChange, ImageChangeError } from './deployment-execution.ts';
import { deploymentObservation } from './deployment-evidence.ts';

type Dependencies = {
  write(record: AppDeploymentRecord, update: DeploymentWrite): Promise<AppDeploymentRecord | undefined>;
  worker: Pick<DeploymentWorker, 'stage' | 'observe'>;
  checkImageChange(target: HostingTarget, plan: InfraPlan, change: Exclude<ImageChange, { origin: 'acquired-stage' }>,
    readOnly?: 'verify'): Promise<StateSnapshot | ImageChangeError | undefined>;
};

export async function executeReleaseSwitch(current: AppDeploymentRecord, plan: InfraPlan, target: HostingTarget,
  change: ImageChange, { write, worker, checkImageChange }: Dependencies) {
  const { previous } = change;
  const applying = current.attempts ? current : await write(current, { state: 'applying', attempts: 1 });
  if (!applying) return;
  const acquiredStage = change.origin === 'acquired-stage';
  const recovery = acquiredStage ? change.recovery : undefined;
  const switched = acquiredStage
    ? !current.attempts || recovery ? await worker.stage(target, plan, change.previous, recovery, current.attempts ? 'verify' : undefined) : undefined
    : await checkImageChange(target, plan, change, current.attempts ? 'verify' : undefined);
  if (typeof switched === 'string') {
    const reason = switched === 'stale' ? 'pin_changed' : switched;
    const uncertain = Boolean(current.attempts) || ['production_unhealthy', 'staging_unhealthy', 'rollback_unhealthy',
      'recovery_required', 'restore_data', 'restore_writers', 'restore_volume'].includes(reason);
    await write(applying, { state: uncertain ? 'uncertain' : 'failed', attempts: uncertain ? applying.attempts : 0, reason });
    return;
  }
  const snapshot = switched ?? (acquiredStage && !recovery ? await worker.observe(target) : undefined);
  const observation = snapshot && snapshot.projectExternalId === previous.projectId ? deploymentObservation(plan, snapshot, target.workspaceId) : undefined;
  const observed = observation?.observed;
  const verified = observed?.length === previous.services.length && previous.services.every(({ name, deploymentId, digest }) =>
    observed.some((service) => service.service === name && (service.deploymentId !== deploymentId ||
      (change.origin === 'build' || change.origin === 'build-stage' || change.origin === 'rollback' || change.origin === 'image-update') && service.digest === digest)));
  await write(applying, verified ? { state: 'succeeded', attempts: applying.attempts, ...observation }
    : { state: 'uncertain', attempts: applying.attempts, reason: 'unconfirmed' });
}
