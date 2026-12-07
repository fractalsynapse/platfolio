import { MarketplaceRecoveryBlocked, physicalServiceName, type CustomerHostingCommand, type HostingTarget,
  type RailwayInfraProvider, type ServicePlan, type StateSnapshot } from '@platfolio/contracts';
import type { RegistryCredential, ReleaseSources, RetainedSource } from './private-railway-execution.ts';

type Artifact = NonNullable<HostingTarget['artifact']>;
type Request = Extract<CustomerHostingCommand, { action: 'hosting-recovery-apply' }>['body'];
type Result = { volumeInstanceId: string; snapshot?: StateSnapshot };
type Dependencies = {
  sources: ReleaseSources;
  perform(target: HostingTarget, operation: (driver: RailwayInfraProvider, credentials: Map<string, RegistryCredential>) => Promise<Result>): Promise<Result>;
  aliasServices(artifact: Artifact, retained: RetainedSource, services: readonly ServicePlan[]): readonly ServicePlan[];
  authorize(artifact: Artifact, retained: RetainedSource, selected: readonly string[], credentials: Map<string, RegistryCredential>): Promise<void>;
};

export function privateAppRestore(team: string, { sources, perform, aliasServices, authorize }: Dependencies) {
  return function restoreRecovery(
    { target, plan, previous, checkpoint, probe, bindingVariables, sourceVolumeInstanceId, reviewStep, replacementVolumeId }: Request,
    verifyRetained: (artifact: Artifact) => Promise<boolean>,
  ): Promise<Result> {
    const artifact = target.artifact;
    const stage = plan.environments.find(({ name }) => name === 'staging');
    const { pin, data } = checkpoint;
    if (target.teamId !== team || target.provider !== 'railway' || plan.teamId !== team || plan.instanceId !== target.id ||
        plan.provider !== 'railway' || !artifact || !stage || !data || data.schema !== probe.schema ||
        plan.planHash !== pin.planHash || artifact.receiptId !== pin.receiptId || artifact.selection.descriptorDigest !== pin.release.descriptorDigest ||
        previous.environment !== 'staging' || previous.projectId !== pin.projectId || checkpoint.target.projectId !== pin.projectId ||
        !stage.services.some(({ name }) => name === probe.service) ||
        (reviewStep === 'prepare' && Boolean(sourceVolumeInstanceId || replacementVolumeId)) ||
        (reviewStep === 'inspect' && (!sourceVolumeInstanceId || Boolean(replacementVolumeId))) ||
        (reviewStep === 'apply' && (!sourceVolumeInstanceId || !replacementVolumeId)) ||
        !stage.databases.some(({ name, kind }) => name === checkpoint.target.database && kind === 'postgres')) {
      throw new MarketplaceRecoveryBlocked('recovery-placement-changed');
    }
    return perform(target, async (driver, credentials) => {
      const retained = await sources.retained(artifact);
      if (!retained || !await verifyRetained(artifact).catch(() => false)) throw new MarketplaceRecoveryBlocked('recovery-image-unavailable');
      const aliases = aliasServices(artifact, retained, stage.services);
      const volumeInstanceId = await driver.verifyStagingRestoreVolume(target.id, checkpoint, sourceVolumeInstanceId, Boolean(reviewStep));
      if (!sourceVolumeInstanceId) {
        const current = await driver.readState(target.id);
        if (current.projectExternalId !== previous.projectId || !previous.services.every(({ name, digest, deploymentId }) =>
          current.services.some((service) => service.environment === 'staging' && service.name === physicalServiceName(name, 'staging') &&
            service.status === 'live' && service.deploymentId === deploymentId && service.deployedDigest === digest))) {
          throw new MarketplaceRecoveryBlocked('recovery-placement-changed');
        }
        return { volumeInstanceId };
      }
      if (reviewStep === 'inspect') {
        await driver.switchRecoveredStagingImages(target.id, previous, aliases, bindingVariables, 'inspect');
        return { volumeInstanceId };
      }
      if (reviewStep === 'apply' && volumeInstanceId !== replacementVolumeId) {
        throw new MarketplaceRecoveryBlocked('recovery-backup-unavailable');
      }
      const verifyVolume = async () => {
        const observed = await driver.verifyStagingRestoreVolume(target.id, checkpoint, sourceVolumeInstanceId, Boolean(reviewStep));
        if (observed !== volumeInstanceId) throw new MarketplaceRecoveryBlocked('recovery-backup-unavailable');
      };
      await authorize(artifact, retained, aliases.map(({ image, digest }) => image + '@' + digest), credentials);
      const snapshot = await driver.switchRecoveredStagingImages(target.id, previous, aliases, bindingVariables, { beforeWrite: verifyVolume });
      const observed = await driver.readStagingRecoveryProbe(snapshot, probe);
      if (observed.recordDigest !== data.recordDigest) {
        throw new MarketplaceRecoveryBlocked('recovery-data-mismatch');
      }
      await verifyVolume();
      return { volumeInstanceId, snapshot };
    });
  };
}
