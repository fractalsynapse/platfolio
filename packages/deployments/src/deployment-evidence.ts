import { ImageSwitchPinSchema, physicalServiceName, type InfraPlan, type StateSnapshot } from '@platfolio/contracts';
import type { components } from '@platfolio/api-contract/product-types';
import type { AppDeploymentRecord as Record } from '../../contracts/src/app-deployment.ts';

type Operation = components['schemas']['Operation'];
type Deployment = components['schemas']['Deployment'];
export type DeploymentRead = { deployment: Deployment; summary: {
  change: Record['action'] | 'build_source'; requestedBy: string; updatedAt: string; blocker?: string;
} };

export function deploymentRead(deployment: Deployment, record: Pick<Record, 'actorId' | 'updatedAt'>,
  change: DeploymentRead['summary']['change'], blocker: string | undefined): DeploymentRead {
  const needsAttention = deployment.state === 'failed' || deployment.state === 'uncertain';
  return { deployment, summary: { change, requestedBy: record.actorId, updatedAt: record.updatedAt,
    ...(needsAttention && blocker ? { blocker } : {}) } };
}

export function deploymentEvidence(record: Record): Operation['evidence'] {
  const { action, state, updatedAt: observedAt } = record;
  const verified = { source: 'provider', freshness: 'current', result: 'verified', observedAt } as const;
  if (action === 'stop_keep_data' && state === 'succeeded') return [{ ...verified, reference: 'Workloads stopped and storage retained' }];
  if (action === 'remove' && record.removal) {
    if (state === 'succeeded') return [{ ...verified, reference: 'Railway verified the reviewed workloads and volumes are gone' }];
    const { workloadsRemaining, volumesRemaining, volumesPendingDeletion } = record.removal;
    return [{ ...verified, result: 'pending', reference: `Remaining workloads ${workloadsRemaining.length} · ` +
      `Remaining volumes ${volumesRemaining.length} · Volumes pending deletion ${volumesPendingDeletion.length}` }];
  }
  const evidence = (record.observed ?? []).map(({ service, digest }) => ({ ...verified, reference: service + ' · ' + digest }));
  if (state === 'succeeded' && action === 'restore') evidence.push({ ...verified, reference: 'Replacement volume, application data and health' });
  if (state === 'succeeded' && action === 'resume') evidence.unshift({ ...verified, reference: 'Same storage and release verified after resume' });
  return evidence.slice(0, 100);
}

export function serviceEvidence(plan: InfraPlan, result: StateSnapshot): Record['observed'] {
  if (result.instanceId !== plan.instanceId) return;
  const observed = plan.environments.flatMap(({ name, services }) => services.map(({ name: service, digest }) => {
    const expected = physicalServiceName(service, name);
    const actual = result.services.find((entry) => entry.name === expected && entry.environment === name);
    if (actual?.status === 'live' && actual.numReplicas > 0 && actual.deployedDigest === digest && actual.deploymentId) {
      return { service, digest, deploymentId: actual.deploymentId };
    }
  }));
  if (observed.length && observed.length <= 100 && observed.every((entry) => entry !== undefined)) return observed;
}

export function switchEvidence(record: Record, plan: InfraPlan) {
  return ImageSwitchPinSchema.safeParse({
    environment: record.environment, projectId: record.projectId, planHash: plan.planHash,
    verifiedAt: record.updatedAt,
    services: record.observed?.map(({ service: name, digest, deploymentId }) => ({ name, digest, deploymentId })),
  }).data;
}
