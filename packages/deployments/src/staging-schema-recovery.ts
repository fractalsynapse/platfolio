import { isDeepStrictEqual } from 'node:util';
import type { CustomerHostingCommand, MarketplaceRecoveryDeclaration } from '@platfolio/contracts';
import type { AppDraft } from '../../contracts/src/app-draft.ts';
import type { AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import { restoreSelection } from './app-restore.ts';
import type { DeploymentAddress, DeploymentReview } from './deployment-reviews.ts';

type StagingRequest = Extract<CustomerHostingCommand, { action: 'hosting-staging-release' }>['body'];
export type StagingRecovery = NonNullable<StagingRequest['recovery']> & { probe: MarketplaceRecoveryDeclaration & { previousSchema: string } };
type CheckpointStore = Parameters<typeof restoreSelection>[0];

export async function stagingSchemaRecovery(store: CheckpointStore, address: DeploymentAddress, app: AppDraft,
  current: AppDeploymentRecord, applied: DeploymentReview, probe: MarketplaceRecoveryDeclaration | undefined, pointId: string | undefined): Promise<StagingRecovery | { reason: string }> {
  if (address.environment !== 'staging' || !probe?.previousSchema) {
    return { reason: 'Choose a release that declares the current staging schema as its predecessor.' };
  }
  if (!pointId) return { reason: 'Select the verified checkpoint from Lifecycle before reviewing this schema upgrade.' };
  const selected = await restoreSelection(store, address, app, pointId);
  if (selected.status !== 200) {
    return { reason: 'Select an unexpired checkpoint with verified data from this staging environment.' };
  }
  const { checkpoint, probe: originalProbe } = selected.restore;
  if (checkpoint.pin.environment !== 'staging' || selected.installed.record.id !== current.id ||
      selected.selected.pin.digest !== applied.plan.proposed?.digest || checkpoint.pin.planHash !== applied.providerPlan?.planHash ||
      probe.previousSchema !== originalProbe.schema || probe.service !== originalProbe.service || probe.path !== originalProbe.path) {
    return { reason: 'Choose a checkpoint and candidate that match the current staging release and recovery probe.' };
  }
  if (current.action !== 'restore' || !current.restoredVolume || current.restoredVolume === checkpoint.target.volumeInstanceId ||
      !isDeepStrictEqual(applied.restore?.checkpoint, checkpoint)) {
    return { reason: 'Restore and verify this checkpoint in Lifecycle before preparing the schema upgrade.' };
  }
  return { checkpoint: { ...checkpoint, pin: { ...checkpoint.pin, environment: 'staging' } }, probe: { ...probe, previousSchema: probe.previousSchema } } satisfies StagingRecovery;
}
