import { isDeepStrictEqual } from 'node:util';
import type { HostingTarget, InfraPlan, RailwayRetainedPlacement, RetainedLifecycleCommand, StateSnapshot } from '@platfolio/contracts';
import type { AppDeploymentRecord as Record } from '../../contracts/src/app-deployment.ts';
import { deploymentObservation, switchEvidence } from './deployment-evidence.ts';

export type RetainedLifecycleWorker = (input: RetainedLifecycleCommand) =>
  Promise<RailwayRetainedPlacement | StateSnapshot | 'pin_changed' | 'registry' | undefined>;

type Result = Pick<Record, 'state' | 'reason' | 'observed' | 'projectId' | 'providerHostname' | 'placement'>;
type Blocked = Extract<NonNullable<Record['reason']>, 'pin_changed' | 'registry' | 'unconfirmed'>;

export async function inspectRetainedLifecycle(worker: RetainedLifecycleWorker, action: 'stop_keep_data' | 'resume',
  target: HostingTarget, plan: InfraPlan, prior: Record, saved?: RailwayRetainedPlacement): Promise<RailwayRetainedPlacement | Blocked> {
  const pin = switchEvidence(prior, plan);
  if (!pin || action === 'resume' && !saved) return 'pin_changed';
  const base = { target, pin, plan };
  const result = await worker(action === 'stop_keep_data' ? { ...base, mode: 'review_stop' }
    : { ...base, mode: 'review_resume', saved: saved!, bindingVariables: {} });
  if (!result || typeof result === 'string') return result ?? 'unconfirmed';
  if (!('workloads' in result) || result.projectId !== pin.projectId ||
      action === 'resume' && !isDeepStrictEqual(result, saved)) return 'pin_changed';
  return result;
}

export async function runRetainedLifecycle(worker: RetainedLifecycleWorker, action: 'stop_keep_data' | 'resume',
  target: HostingTarget, plan: InfraPlan, prior: Record, saved: RailwayRetainedPlacement): Promise<Result> {
  const pin = switchEvidence(prior, plan);
  if (!pin || saved.projectId !== pin.projectId) return { state: 'failed', reason: 'pin_changed' };
  const result = await worker(action === 'stop_keep_data' ? { mode: 'stop', target, plan, pin, saved }
    : { mode: 'resume', target, plan, pin, saved, bindingVariables: {} });
  if (action === 'stop_keep_data' && isDeepStrictEqual(result, saved)) {
    return { state: 'succeeded', projectId: saved.projectId, observed: prior.observed };
  }
  if (action === 'resume' && typeof result === 'object' && 'services' in result && result.projectExternalId === pin.projectId) {
    const age = Date.now() - Date.parse(result.capturedAt);
    const observation = deploymentObservation(plan, result, target.workspaceId);
    const observed = observation?.observed;
    if (age >= -5000 && age <= 180_000 && observed?.length === pin.services.length && pin.services.every(({ name, digest, deploymentId }) =>
      observed.some((row) => row.service === name && row.digest === digest && row.deploymentId !== deploymentId))) {
      return { state: 'succeeded', ...observation };
    }
  }
  const reason: Blocked = typeof result === 'string' ? result : 'unconfirmed';
  return { state: reason === 'registry' ? 'failed' : 'uncertain', reason };
}
