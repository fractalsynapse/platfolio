import type { EnvironmentRemovalCommand, HostingTarget, InfraPlan, RailwayEnvironmentRemoval,
  RailwayEnvironmentRemovalResult } from '@platfolio/contracts';
import type { AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import { switchEvidence } from './deployment-evidence.ts';

export type EnvironmentRemovalWorker = (input: EnvironmentRemovalCommand) =>
  Promise<RailwayEnvironmentRemoval | RailwayEnvironmentRemovalResult | 'pin_changed' | undefined>;

export async function inspectEnvironmentRemoval(worker: EnvironmentRemovalWorker, target: HostingTarget,
  plan: InfraPlan, prior: AppDeploymentRecord, stopped?: RailwayEnvironmentRemoval['placement']) {
  const pin = switchEvidence(prior, plan);
  if (!pin) return 'pin_changed';
  const result = await worker({ mode: 'review_remove', target, plan, pin, ...(stopped ? { stopped } : {}) });
  if (result === 'pin_changed') return result;
  return result && 'placement' in result && result.placement.projectId === pin.projectId ? result : 'unconfirmed';
}

export async function runEnvironmentRemoval(worker: EnvironmentRemovalWorker, target: HostingTarget, plan: InfraPlan,
  prior: AppDeploymentRecord, removal: RailwayEnvironmentRemoval): Promise<
    Pick<AppDeploymentRecord, 'state' | 'reason' | 'projectId' | 'removal'>> {
  const pin = switchEvidence(prior, plan);
  if (!pin || pin.projectId !== removal.placement.projectId) return { state: 'failed', reason: 'pin_changed' };
  const result = await worker({ mode: 'remove', target, plan, pin, removal }).catch(() => undefined);
  if (result === 'pin_changed') return { state: 'uncertain', reason: 'pin_changed' };
  if (!result || !('workloadsRemaining' in result) || result.projectId !== pin.projectId ||
    result.environmentId !== removal.placement.environmentId ||
    result.workloadsRemaining.some((id) => !removal.placement.workloads.some(({ serviceId }) => serviceId === id)) ||
    [...result.volumesRemaining, ...result.volumesPendingDeletion].some((id) => !removal.placement.volumes.some(({ volumeId }) => volumeId === id))) {
    return { state: 'uncertain', reason: 'unconfirmed' };
  }
  return result.workloadsRemaining.length || result.volumesRemaining.length || result.volumesPendingDeletion.length
    ? { state: 'uncertain', reason: 'removal_pending', projectId: result.projectId, removal: result }
    : { state: 'succeeded', projectId: result.projectId, removal: result };
}
