import { z } from 'zod';
import { RailwayRetainedPlacementSchema } from './railway-retained-lifecycle.ts';

const id = z.string().min(1).max(160);
export const RailwayEnvironmentRemovalSchema = z.strictObject({
  placement: RailwayRetainedPlacementSchema,
  hostnames: z.array(z.string().min(1).max(253)).max(100),
});
export type RailwayEnvironmentRemoval = z.infer<typeof RailwayEnvironmentRemovalSchema>;

export const RailwayEnvironmentRemovalResultSchema = z.strictObject({
  projectId: id, environmentId: id,
  workloadsRemaining: z.array(id).max(100),
  volumesRemaining: z.array(id).max(100),
  volumesPendingDeletion: z.array(id).max(100),
});
export type RailwayEnvironmentRemovalResult = z.infer<typeof RailwayEnvironmentRemovalResultSchema>;

type Workload = {
  instanceId: string;
  deploymentId?: string;
  deploymentsStopped: boolean;
  image: string;
  hasRepository: boolean;
  domainHosts: readonly string[];
};
type Volume = {
  id?: string;
  volumeId: string;
  serviceId: string | null;
  mountPath: string | null;
  isPendingDeletion: boolean;
};
export type RemovalInventory = {
  projectId: string;
  environmentId: string;
  workloads: ReadonlyMap<string, Workload>;
  volumes: readonly Volume[];
  otherWorkloads: ReadonlySet<string>;
  otherVolumes: ReadonlySet<string>;
  projectVolumes: ReadonlySet<string>;
};

export function scopedRemovalEvidence(saved: RailwayEnvironmentRemoval, inventory: RemovalInventory): RailwayEnvironmentRemovalResult {
  const { placement, hostnames } = saved;
  const invalid = () => new Error('The reviewed Railway removal scope changed or could not be verified');
  if (inventory.projectId !== placement.projectId || inventory.environmentId !== placement.environmentId ||
      placement.workloads.some(({ serviceId }) => inventory.otherWorkloads.has(serviceId)) ||
      placement.volumes.some(({ volumeId }) => inventory.otherVolumes.has(volumeId))) throw invalid();

  for (const [id, workload] of inventory.workloads) {
    const expected = placement.workloads.find(({ serviceId }) => serviceId === id);
    if (!expected || workload.instanceId !== expected.instanceId || workload.hasRepository ||
        ![expected.sourceImage, expected.image].includes(workload.image) ||
        (workload.deploymentId !== expected.deploymentId && (workload.deploymentId || !workload.deploymentsStopped)) ||
        workload.domainHosts.some((host) => !hostnames.includes(host))) throw invalid();
  }
  for (const volume of inventory.volumes) {
    const expected = placement.volumes.find(({ volumeId }) => volumeId === volume.volumeId);
    if (!expected || expected.id !== volume.id || expected.serviceId !== volume.serviceId ||
        expected.mountPath !== volume.mountPath || !inventory.projectVolumes.has(volume.volumeId)) throw invalid();
  }
  // A disk can remain in the project after its attachment goes away. Loss of placement is never proof of deletion.
  if (placement.volumes.some(({ volumeId }) => inventory.projectVolumes.has(volumeId) &&
      !inventory.volumes.some((volume) => volume.volumeId === volumeId))) throw invalid();
  return RailwayEnvironmentRemovalResultSchema.parse({
    projectId: placement.projectId, environmentId: placement.environmentId,
    workloadsRemaining: [...inventory.workloads.keys()],
    volumesRemaining: inventory.volumes.filter(({ isPendingDeletion }) => !isPendingDeletion).map(({ volumeId }) => volumeId),
    volumesPendingDeletion: inventory.volumes.filter(({ isPendingDeletion }) => isPendingDeletion).map(({ volumeId }) => volumeId),
  });
}
