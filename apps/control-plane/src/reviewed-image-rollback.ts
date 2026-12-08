import { isDeepStrictEqual } from 'node:util';
import { MarketplaceRecoveryBlocked, ReleaseSwitchBlocked, type HostingTarget, type ImageRollbackResult, type InfraPlan,
  type RailwayInfraProvider, type ReviewedImageRollback, type ServicePlan, type StateSnapshot } from '@platfolio/contracts';
import { buildImageName, buildImagesMatchPlan } from '../../../packages/contracts/src/spoke-registry-key.ts';
import type { RegistryCredential, ReleaseSources, RetainedSource } from './private-railway-execution.ts';

type Artifact = NonNullable<HostingTarget['artifact']>;
type Dependencies = {
  sources: ReleaseSources;
  perform(target: HostingTarget, operation: (driver: RailwayInfraProvider, credentials: Map<string, RegistryCredential>) => Promise<ImageRollbackResult>): Promise<ImageRollbackResult>;
  requireBoundVolumes(driver: RailwayInfraProvider, target: HostingTarget, plans: readonly InfraPlan[]): Promise<void>;
  aliasServices(artifact: Artifact, retained: RetainedSource, services: readonly ServicePlan[]): readonly ServicePlan[];
  authorize(artifact: Artifact, retained: RetainedSource, selected: readonly string[], credentials: Map<string, RegistryCredential>): Promise<void>;
};

async function verifyRollbackData(driver: RailwayInfraProvider, target: HostingTarget, previous: ReviewedImageRollback['previous'],
  probe: ReviewedImageRollback['probe'], snapshot: StateSnapshot) {
  if (snapshot.projectExternalId !== previous.projectId || snapshot.instanceId !== target.id) {
    throw new ReleaseSwitchBlocked('rollback-changed');
  }
  if (!probe) return;
  try { return (await driver.readRecoveryProbe(snapshot, probe, previous.environment)).recordDigest; }
  catch { throw new ReleaseSwitchBlocked('rollback-recovery-required'); }
}


export function railwayImageRollback(team: string, dependencies: Dependencies) {
  const { perform, sources, requireBoundVolumes, aliasServices, authorize } = dependencies;
  return function rollbackImages({ target, plan, previous, probe, witness, readOnly }: ReviewedImageRollback) {
    const placement = plan.environments[0];
    if (target.teamId !== team || target.provider !== 'railway' || !target.workspaceId || target.id !== plan.instanceId ||
      plan.teamId !== team || plan.provider !== target.provider || plan.environments.length !== 1 ||
      placement?.name !== previous.environment || (Boolean(target.build) === Boolean(target.artifact)) ||
      (target.build && !buildImagesMatchPlan(plan, previous.environment, target.build.images))) {
      throw new ReleaseSwitchBlocked('rollback-changed');
    }
    return perform(target, async (driver, credentials) => {
      await requireBoundVolumes(driver, target, [plan]);
      let services: readonly ServicePlan[] = placement.services;
      try {
        if (target.artifact) {
          const retained = await sources.retained(target.artifact, readOnly !== 'verify');
          if (!retained) throw new Error('Missing retained release');
          services = aliasServices(target.artifact, retained, services);
          if (!readOnly) await authorize(target.artifact, retained, services.map(({ image, digest }) => image + '@' + digest), credentials);
        } else if (target.build && readOnly !== 'verify') {
          if (!sources.verifyBuild) throw new Error('Missing build registry verifier');
          await sources.verifyBuild(target);
          if (!readOnly) {
            if (!sources.built) throw new Error('Missing build registry authorization');
            const credential = await sources.built(target);
            for (const image of target.build.images) credentials.set(buildImageName(image) + '@' + image.digest, credential);
          }
        }
      } catch { throw new MarketplaceRecoveryBlocked('recovery-image-unavailable'); }
      const volumes = await driver.readRollbackVolumes(target.id, previous);
      if (volumes.length && !probe) throw new ReleaseSwitchBlocked('rollback-recovery-required');
      if (witness && !isDeepStrictEqual(witness.volumes, volumes)) throw new ReleaseSwitchBlocked('existing-volume-changed');
      if (!readOnly && probe && witness?.recordDigest !== await verifyRollbackData(driver, target, previous, probe, await driver.readState(target.id))) {
        throw new ReleaseSwitchBlocked('rollback-recovery-required');
      }
      const snapshot = await driver.switchRollbackImages(target.id, previous, services, readOnly);
      if (!isDeepStrictEqual(volumes, await driver.readRollbackVolumes(target.id, previous))) {
        throw new ReleaseSwitchBlocked('existing-volume-changed');
      }
      const recordDigest = await verifyRollbackData(driver, target, previous, probe, snapshot);
      if (witness && recordDigest !== witness.recordDigest) throw new ReleaseSwitchBlocked('rollback-recovery-required');
      return { snapshot, witness: { volumes, ...(recordDigest ? { recordDigest } : {}) } };
    });
  };
}
