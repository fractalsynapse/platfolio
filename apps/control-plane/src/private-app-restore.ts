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
    { target, plan, previous, checkpoint, probe, bindingVariables, sourceVolumeInstanceId, reviewStep, replacementVolumeId, fallback }: Request,
    verifyRetained: (artifact: Artifact) => Promise<boolean>,
  ): Promise<Result> {
    const artifact = target.artifact;
    const environment = previous.environment;
    const recipe = plan.environments[0];
    const { pin, data } = checkpoint;
    const restoredSource = previous.recovery;
    if (target.teamId !== team || target.provider !== 'railway' || plan.teamId !== team || plan.instanceId !== target.id ||
        plan.provider !== 'railway' || !artifact || plan.environments.length !== 1 || recipe?.name !== environment || !data || data.schema !== probe.schema ||
        plan.planHash !== pin.planHash || artifact.receiptId !== pin.receiptId || artifact.selection.descriptorDigest !== pin.release.descriptorDigest ||
        previous.environment !== pin.environment || previous.projectId !== pin.projectId || checkpoint.target.projectId !== pin.projectId ||
        (environment === 'production' && (!reviewStep || !fallback || fallback.id === checkpoint.id || fallback.backup.id === checkpoint.backup.id ||
          Date.parse(fallback.backup.createdAt) <= Date.parse(checkpoint.backup.createdAt) ||
          fallback.artifact.receiptId !== previous.receiptId || fallback.artifact.selection.descriptorDigest !== previous.release.descriptorDigest)) ||
        (environment === 'staging' && fallback) ||
        (restoredSource && (environment !== 'staging' || !reviewStep || restoredSource.checkpointId !== checkpoint.id ||
          (sourceVolumeInstanceId && sourceVolumeInstanceId !== restoredSource.volumeInstanceId))) ||
        !recipe.services.some(({ name }) => name === probe.service) ||
        (reviewStep === 'prepare' && Boolean(sourceVolumeInstanceId || replacementVolumeId)) ||
        (reviewStep === 'inspect' && (!sourceVolumeInstanceId || Boolean(replacementVolumeId))) ||
        (reviewStep === 'apply' && (!sourceVolumeInstanceId || !replacementVolumeId)) ||
        !recipe.databases.some(({ name, kind }) => name === checkpoint.target.database && kind === 'postgres')) {
      throw new MarketplaceRecoveryBlocked('recovery-placement-changed');
    }
    return perform(target, async (driver, credentials) => {
      const retained = await sources.retained(artifact);
      if (!retained || !await verifyRetained(artifact).catch(() => false) ||
          fallback && !await verifyRetained(fallback.artifact).catch(() => false)) throw new MarketplaceRecoveryBlocked('recovery-image-unavailable');
      const aliases = aliasServices(artifact, retained, recipe.services);
      const readVolume = () => restoredSource && checkpoint.pin.environment === 'staging'
        ? driver.verifyStagingRestoreFromReplacement(target.id, { ...checkpoint, pin: { ...checkpoint.pin, environment: 'staging' } },
          restoredSource.volumeInstanceId, reviewStep === 'prepare')
        : driver.verifyRestoreVolume(target.id, checkpoint, sourceVolumeInstanceId, Boolean(reviewStep), fallback?.backup);
      const volumeInstanceId = await readVolume();
      if (!sourceVolumeInstanceId) {
        const current = await driver.readState(target.id);
        if (current.projectExternalId !== previous.projectId || !previous.services.every(({ name, digest, deploymentId }) =>
          current.services.some((service) => service.environment === environment && service.name === physicalServiceName(name, environment) &&
            service.status === 'live' && service.deploymentId === deploymentId && service.deployedDigest === digest))) {
          throw new MarketplaceRecoveryBlocked('recovery-placement-changed');
        }
        return { volumeInstanceId };
      }
      if (reviewStep === 'inspect') {
        await driver.switchRecoveredImages(target.id, previous, aliases, bindingVariables, 'inspect');
        return { volumeInstanceId };
      }
      if (reviewStep === 'apply' && volumeInstanceId !== replacementVolumeId) {
        throw new MarketplaceRecoveryBlocked('recovery-backup-unavailable');
      }
      const verifyVolume = async () => {
        const observed = await readVolume();
        if (observed !== volumeInstanceId) throw new MarketplaceRecoveryBlocked('recovery-backup-unavailable');
      };
      await authorize(artifact, retained, aliases.map(({ image, digest }) => image + '@' + digest), credentials);
      const snapshot = await driver.switchRecoveredImages(target.id, previous, aliases, bindingVariables, { beforeWrite: verifyVolume });
      const observed = await driver.readRecoveryProbe(snapshot, probe, environment);
      if (observed.recordDigest !== data.recordDigest) {
        throw new MarketplaceRecoveryBlocked('recovery-data-mismatch');
      }
      await verifyVolume();
      return { volumeInstanceId, snapshot };
    });
  };
}
