import type { EnvironmentRemovalCommand, HostingTarget, InfraPlan, RailwayEnvironmentRemoval,
  RailwayEnvironmentRemovalResult, Store } from '@platfolio/contracts';
import type { AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import { switchEvidence } from './deployment-evidence.ts';

// A build never places app workloads. Failed deployment records still matter if execution reached the provider.
export async function hasDeploymentWork(store: Pick<Store, 'listAppWork' | 'readAppDeployment'>,
  address: { teamId: string; personId: string; appId: string; environment: string }, exceptId?: string) {
  let before: Awaited<ReturnType<Store['listAppWork']>>[number] | undefined;
  for (;;) {
    const page = await store.listAppWork({ ...address, ...(before ? { before } : {}), limit: 100 });
    const deployments = page.filter(({ kind, id }) => kind === 'deployment' && id !== exceptId);
    const records = await Promise.all(deployments.map(({ id }) => store.readAppDeployment(id)));
    if (records.some(record => !record || (record.state !== 'failed' && record.state !== 'cancelled') || record.attempts > 0)) return true;
    if (page.length < 100) return false;
    before = page.at(-1);
  }
}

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
  prior: AppDeploymentRecord, removal: RailwayEnvironmentRemoval,
  projectRemoval?: NonNullable<AppDeploymentRecord['removal']>['projectRemoval']): Promise<
    Pick<AppDeploymentRecord, 'state' | 'reason' | 'projectId' | 'removal'>> {
  const pin = switchEvidence(prior, plan);
  if (!pin || pin.projectId !== removal.placement.projectId) return { state: 'failed', reason: 'pin_changed' };
  const result = await worker({ mode: 'remove', target, plan, pin, removal,
    ...(projectRemoval?.confirmedAt ? { projectName: projectRemoval.name } : {}) }).catch(() => undefined);
  if (result === 'pin_changed') return { state: 'uncertain', reason: 'pin_changed' };
  if (!result || !('workloadsRemaining' in result) || result.projectRemoval?.confirmedAt || result.projectId !== pin.projectId ||
    result.environmentId !== removal.placement.environmentId ||
    result.workloadsRemaining.some((id) => !removal.placement.workloads.some(({ serviceId }) => serviceId === id)) ||
    [...result.volumesRemaining, ...result.volumesPendingDeletion].some((id) => !removal.placement.volumes.some(({ volumeId }) => volumeId === id))) {
    return { state: 'uncertain', reason: 'unconfirmed' };
  }
  const evidence = projectRemoval?.confirmedAt ? { ...result, projectRemoval } : result;
  return result.workloadsRemaining.length || result.volumesRemaining.length || result.volumesPendingDeletion.length
    ? { state: 'uncertain', reason: 'removal_pending', projectId: result.projectId, removal: evidence }
    : { state: 'succeeded', projectId: result.projectId, removal: evidence };
}
