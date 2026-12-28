import { isDeepStrictEqual } from 'node:util';
import { MarketplaceRecoveryBlocked, ReleaseSwitchBlocked, type HostingTarget, type ImageRollbackResult, type InfraPlan,
  type RailwayInfraProvider, type ReviewedImageRollback, type ServicePlan, type StateSnapshot } from '@platfolio/contracts';
import { buildImageName, buildImagesMatchPlan } from '../../../contracts/src/spoke-registry-key.ts';
import type { RegistryCredential, ReleaseSources, RetainedSource } from './private-railway-execution.ts';

import { sharedCredentialProvisionerInput } from '../../../contracts/src/deployment-dependency.ts';

type Artifact = NonNullable<HostingTarget['artifact']>;
type Dependencies = {
  sources: ReleaseSources;
  perform(target: HostingTarget, operation: (driver: RailwayInfraProvider, credentials: Map<string, RegistryCredential>) => Promise<ImageRollbackResult>,
    credentials?: Map<string, RegistryCredential>, upstream?: boolean): Promise<ImageRollbackResult>;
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
  return function rollbackImages({ target, plan, previous, probe, witness, update, readOnly }: ReviewedImageRollback) {
    const placement = plan.environments[0];
    if (target.teamId !== team || target.provider !== 'railway' || !target.workspaceId || target.id !== plan.instanceId ||
      plan.teamId !== team || plan.provider !== target.provider || plan.environments.length !== 1 ||
      placement?.name !== previous.environment || (update ? Boolean(target.build) || Boolean(probe) : Boolean(target.build) === Boolean(target.artifact)) ||
      (target.build && !buildImagesMatchPlan(plan, previous.environment, target.build.images))) {
      throw new ReleaseSwitchBlocked('rollback-changed');
    }
    const provisionerService = update?.provisionerService;
    if (provisionerService && (!target.artifact || !sources.appSecret ||
        !placement.domains.length || placement.domains.some(({ service }) => service !== provisionerService) ||
        !placement.services.some(({ name, secrets, digest }) => name === provisionerService &&
          previous.services.some(old => old.name === name && old.digest !== digest) &&
          secrets.some(secret => secret.name === sharedCredentialProvisionerInput && secret.source === 'customer-held')))) {
      throw new ReleaseSwitchBlocked('rollback-changed');
    }
    const provisioner = provisionerService ? {
      service: provisionerService,
      credential: () => sources.appSecret!(target.id, { environment: previous.environment, service: provisionerService,
        name: sharedCredentialProvisionerInput }),
    } : undefined;
    return perform(target, async (driver, credentials) => {
      await requireBoundVolumes(driver, target, [plan]);
      let services: readonly ServicePlan[] = placement.services;
      try {
        if (target.artifact) {
          const retained = await sources.retained(target.artifact, readOnly !== 'verify');
          if (!retained) throw new Error('Missing retained release');
          services = aliasServices(target.artifact, retained, services);
          if (!readOnly) await authorize(target.artifact, retained, services.map(({ image, digest }) => image + '@' + digest), credentials);
        } else if (update && !readOnly && sources.upstream) {
          const upstream = await sources.upstream.forImages(services.map(({ image, digest }) => image + '@' + digest));
          for (const [image, credential] of upstream) credentials.set(image, credential);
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
      if (volumes.length && !probe && !update) throw new ReleaseSwitchBlocked('rollback-recovery-required');
      if (witness && !isDeepStrictEqual(witness.volumes, volumes)) throw new ReleaseSwitchBlocked('existing-volume-changed');
      if (!readOnly && probe && witness?.recordDigest !== await verifyRollbackData(driver, target, previous, probe, await driver.readState(target.id))) {
        throw new ReleaseSwitchBlocked('rollback-recovery-required');
      }
      const snapshot = await (update && provisioner
        ? driver.switchCredentialProviderImages(target.id, previous, services, update.bindingVariables, provisioner, readOnly)
        : update ? driver.switchReviewedImages(target.id, previous, services, update.bindingVariables, !target.artifact, readOnly)
        : driver.switchRollbackImages(target.id, previous, services, readOnly));
      if (!isDeepStrictEqual(volumes, await driver.readRollbackVolumes(target.id, previous))) {
        throw new ReleaseSwitchBlocked('existing-volume-changed');
      }
      const recordDigest = await verifyRollbackData(driver, target, previous, probe, snapshot);
      if (witness && recordDigest !== witness.recordDigest) throw new ReleaseSwitchBlocked('rollback-recovery-required');
      return { snapshot, witness: { volumes, ...(recordDigest ? { recordDigest } : {}) } };
    }, undefined, Boolean(update && sources.upstream));
  };
}
