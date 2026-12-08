import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { appBackupScopes } from './app-recovery.ts';
import type { InfraPlan } from './infra.ts';
import type { ImageSwitchPin } from './marketplace-release-update.ts';

type Recipe = InfraPlan['environments'][number];
type Instance = {
  instanceId: string;
  image: string;
  hasRepository: boolean;
  status: string;
  deploymentId?: string;
  deploymentsStopped: boolean;
  observedDeployment?: { id: string; digest: string };
};

const id = z.string().min(1).max(160);
const imageReference = z.string().max(600).regex(/^[a-zA-Z0-9][a-zA-Z0-9._:/-]*(?:@sha256:[a-f0-9]{64})?$/);
export const RailwayRetainedPlacementSchema = z.strictObject({
  projectId: id,
  environmentId: id,
  workloads: z.array(z.strictObject({
    name: id, serviceId: id, instanceId: id,
    sourceImage: imageReference, image: imageReference,
    deploymentId: id,
  }).refine(({ sourceImage, image }) => image.includes('@') &&
    (sourceImage.includes('@') ? sourceImage === image : image.startsWith(sourceImage + '@')))).min(1).max(100),
  volumes: z.array(z.strictObject({
    id, volumeId: id, serviceId: id, mountPath: z.string().startsWith('/').max(500),
  })).max(100),
});
export type RailwayRetainedPlacement = z.infer<typeof RailwayRetainedPlacementSchema>;

const starting = new Set(['deploying', 'pending', 'building', 'awaiting-approval']);
const changed = () => new Error('The reviewed workload or storage placement changed');

export function readRetainedPlacement(input: {
  projectId: string;
  environmentId: string;
  pin: ImageSwitchPin;
  recipe: Recipe;
  idFor: (name: string) => string | undefined;
  instances: ReadonlyMap<string, Instance>;
  volumes: { id?: string; volumeId: string; serviceId: string | null; mountPath: string | null; isPendingDeletion: boolean }[];
  saved?: RailwayRetainedPlacement;
}): RailwayRetainedPlacement {
  const { projectId, environmentId, pin, recipe, idFor, instances, volumes, saved } = input;
  const names = [...recipe.databases, ...recipe.services].map(({ name }) => name);
  if (names.length !== instances.size || pin.services.length !== recipe.services.length || recipe.buckets.length ||
      saved && (saved.projectId !== projectId || saved.environmentId !== environmentId)) throw changed();

  const workloads = names.map((name) => {
    const serviceId = idFor(name);
    const found = serviceId && instances.get(serviceId);
    const expected = saved?.workloads.find((row) => row.name === name);
    const service = recipe.services.find((row) => row.name === name);
    const pinned = pin.services.find((row) => row.name === name);
    if (!serviceId || !found || found.hasRepository || !found.image || found.image === 'unknown' ||
        service && (!pinned || service.digest !== pinned.digest || found.image !== service.image + '@' + pinned.digest)) {
      throw changed();
    }
    if (saved) {
      if (!expected || expected.serviceId !== serviceId || ![expected.image, expected.sourceImage].includes(found.image) ||
          expected.instanceId !== found.instanceId || pinned && expected.deploymentId !== pinned.deploymentId ||
          found.observedDeployment?.id === expected.deploymentId &&
          !expected.image.endsWith('@' + found.observedDeployment.digest)) throw changed();
      return expected;
    }
    const observed = found.observedDeployment;
    if (found.status !== 'live' || !found.deploymentId || !observed || observed.id !== found.deploymentId ||
        pinned && (observed.id !== pinned.deploymentId || observed.digest !== pinned.digest) ||
        found.image.includes('@') && !found.image.endsWith('@' + observed.digest)) {
      throw changed();
    }
    // A managed database can start from a provider template tag. Resume uses its observed digest.
    const image = found.image.split('@')[0] + '@' + observed.digest;
    return { name, serviceId, instanceId: found.instanceId, sourceImage: found.image, image, deploymentId: found.deploymentId };
  });

  const placements = volumes.map(({ id, volumeId, serviceId, mountPath, isPendingDeletion }) => {
    if (!id || !serviceId || !mountPath || isPendingDeletion ||
        !workloads.some((row) => row.serviceId === serviceId)) throw changed();
    return { id, volumeId, serviceId, mountPath };
  }).sort((left, right) => left.id.localeCompare(right.id));
  for (const declared of appBackupScopes(recipe)) {
    const matches = placements.filter(({ serviceId, mountPath, volumeId }) => serviceId === idFor(declared.service) &&
      (!('mountPath' in declared) || mountPath === declared.mountPath) &&
      (!('existingVolumeId' in declared) || volumeId === declared.existingVolumeId));
    if (matches.length !== 1) throw changed();
  }
  if (saved && (!isDeepStrictEqual(workloads, saved.workloads) || !isDeepStrictEqual(placements, saved.volumes))) throw changed();
  return RailwayRetainedPlacementSchema.parse({ projectId, environmentId, workloads, volumes: placements });
}

export async function resumeRailwayWorkloads<T extends Instance>(input: {
  saved: RailwayRetainedPlacement;
  instances: ReadonlyMap<string, T>;
  recipe: Recipe;
  deadline: number;
  interval: number;
  sleep: (ms: number) => Promise<void>;
  read: (serviceId: string) => Promise<T | null>;
  healthy: (seen: T, path?: string) => Promise<boolean>;
  deploy: (serviceId: string) => Promise<void>;
}) {
  const { saved, recipe, instances, sleep, deploy, read, healthy, interval, deadline } = input;
  requireRetainedState(saved, instances);
  // Database rows come first in the reviewed placement. Reuse the same service and mounted volume.
  for (const row of saved.workloads) {
    const service = recipe.services.find(({ name }) => name === row.name);
    const digest = row.image.slice(row.image.lastIndexOf('@') + 1);
    let seen = instances.get(row.serviceId);
    if (seen?.deploymentsStopped) await deploy(row.serviceId);
    for (;;) {
      seen = (await read(row.serviceId)) ?? undefined;
      if (!seen || seen.instanceId !== row.instanceId || seen.image !== row.image || seen.hasRepository) throw changed();
      if (seen.status === 'live' && seen.deploymentId && seen.deploymentId !== row.deploymentId &&
          seen.observedDeployment?.digest === digest &&
          await healthy(seen, service?.healthPath)) break;
      if (Date.now() >= deadline || !starting.has(seen.status) && seen.status !== 'live') {
        throw new Error('Railway did not verify a healthy new deployment on the saved release');
      }
      await sleep(interval);
    }
  }
}

export function requireRetainedState(saved: RailwayRetainedPlacement, instances: ReadonlyMap<string, Instance>, beforeStart = false) {
  for (const row of saved.workloads) {
    const current = instances.get(row.serviceId);
    if (!current || !current.deploymentsStopped && (beforeStart || !current.deploymentId || current.deploymentId === row.deploymentId ||
      !starting.has(current.status) && current.status !== 'live')) throw changed();
  }
}
