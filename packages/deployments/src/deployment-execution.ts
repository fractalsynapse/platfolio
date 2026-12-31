import { isDeepStrictEqual } from 'node:util';
import { MarketplaceReleasePinSchema, existingVolumeSelections, type ApplyResult, type HostingTarget, type ImageRollbackResult, type ReviewedImageRollback, type ImageSwitchPin, type InfraPlan,
  type CustomerHostingCommand, type MarketplaceReleasePin, type StateSnapshot, type Store } from '@platfolio/contracts';
import type { components } from '@platfolio/api-contract/product-types';
import { AppDeploymentRecordSchema, type AppDeploymentAddress, type AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import { fleetRegistryProfile } from '../../contracts/src/fleet-registry-pull.ts';
import type { StoredWorkspaceReview } from '../../contracts/src/workspace-review.ts';
import type { SpokeAcquiredRelease } from '../../contracts/src/spoke-acquisition.ts';
import type { CheckVolumes } from './app-environments.ts';
import { acquiredDeployment } from './acquired-release.ts';
import type { DeploymentReview, ReadConnection } from './deployment-reviews.ts';
import { compileAcquiredPlan, credentialProviderUpgrade, matchesApprovedPlan, nameDeploymentDomains, optionalSecretUpgrade, sameDeploymentRecipe } from './hosting-plan.ts';
import type { DependencyCapabilities } from './deployment-dependencies.ts';
import type { DependencyPlacement } from '../../contracts/src/deployment-dependency-placement.ts';
import { applyLocalDependencyReview, approvedDependencyRequest, previewLocalDependencyReview, type LocalIdentityReadiness } from './dependency-request.ts';
import { rollbackCompatibility, rollbackDeployment } from './image-rollback.ts';
import { operationQueue } from './operation-queue.ts';
import { scopedBuildPin, verifiedBuildPin } from './verified-build.ts';
import { restoreSelection } from './app-restore.ts';
import { stagingSchemaRecovery, type StagingRecovery } from './staging-schema-recovery.ts';
import { executeReleaseSwitch } from './release-switch.ts';
import { deploymentEvidence, deploymentObservation, deploymentPlacementEvidence, deploymentRead, deploymentReceiptEvidence, privateFleetReleasePin, switchEvidence, type DeploymentRead } from './deployment-evidence.ts';
import { deploymentProblem, deploymentProblems, issue, needsReview } from './deployment-problems.ts';
import { canCancelBeforeDispatch, canCancelPrepared, deploymentOperation } from './deployment-operation.ts';
import { retainedLifecycleAction, type InspectRetainedLifecycle } from './retained-lifecycle-review.ts';
import { inspectRetainedLifecycle, runRetainedLifecycle, type RetainedLifecycleWorker } from './retained-lifecycle-execution.ts';
import { hasDeploymentWork, inspectEnvironmentRemoval, runEnvironmentRemoval, type EnvironmentRemovalWorker } from './app-removal-execution.ts';
import { applyReviewedRedeploy, reviewedRedeployInput, type RedeployWorker } from './reviewed-redeploy.ts';
import { reportableWorkerServices } from '../../contracts/src/worker-report-grant.ts';
type Operation = components['schemas']['Operation'];
type Record = AppDeploymentRecord;
export type DeploymentWrite = Pick<Record, 'state' | 'reason' | 'observed' | 'attempts' | 'projectId' | 'providerHostname' | 'serverHostname' |
  'placement' | 'restoredVolume' | 'removal' | 'configurationDeploymentId'>;
type PriorError = 'settings_changed' | 'connection_changed' | 'pin_changed' | 'staging_changed' | 'volume_changed' | 'recovery_required' | 'removal_dependants';
export type ImageChangeError = 'staging_changed' | 'staging_unhealthy' | 'pin_changed' | 'registry' | 'production_configuration' | 'production_unhealthy' | 'volume_changed' | 'rollback_unhealthy' | 'recovery_required';
type Promotion = ({ origin: 'acquired'; previous: MarketplaceReleasePin; staged: MarketplaceReleasePin } |
  { origin: 'build'; previous: ImageSwitchPin; staged: ImageSwitchPin }) & { reviewedStagingPlan: InfraPlan };
type StagingBuild = { origin: 'build-stage'; previous: ImageSwitchPin };
type Rollback = { origin: 'rollback'; previous: ImageSwitchPin; probe?: ReviewedImageRollback['probe']; witness?: ImageRollbackResult['witness'] };
type ReviewedUpdate = { origin: 'image-update'; previous: ImageSwitchPin; update: NonNullable<ReviewedImageRollback['update']>;
  witness?: ImageRollbackResult['witness'] };
export type ImageChange = Promotion | StagingBuild | Rollback | ReviewedUpdate |
  { origin: 'acquired-stage'; previous: MarketplaceReleasePin; recovery?: StagingRecovery };
type RestoreIssue = 'restore_approval' | 'restore_writers' | 'restore_data' | 'restore_volume' | 'registry' | 'pin_changed';
type RestoreRequest = Extract<CustomerHostingCommand, { action: 'hosting-recovery-apply' }>['body'];
type DeploymentStore = Pick<Store, 'reserveAppDeployment' | 'readAppDeployment' | 'readAppDeploymentEvidence' | 'pendingAppDeployments' |
  'writeAppDeployment' | 'withAppDeploymentExecution' | 'readWorkspaceReview' | 'findAppDraft' |
  'listAppEnvironments' | 'readSpokeAcquisition' | 'readAppBuild' | 'getTeam' | 'getTeamMember' | 'latestAppDeployment' | 'appCheckpoints' |
  'hasAppRemovalDependants' | 'listAppWork'> & Partial<Pick<Store, 'serviceRequests' | 'serviceDrafts' | 'hasAppRemovalFence'>>;
export type DeploymentWorker = RedeployWorker & {
  localIdentityReady?: LocalIdentityReadiness;
  inviteFirstAdministrator?(record: Record, address: string): Promise<Exclude<Record['firstAdministrator'], 'pending'> | undefined>;
  dependencyCapabilities?: DependencyCapabilities;
  reportTarget?: Pick<NonNullable<HostingTarget['workerReport']>, 'installationId' | 'endpoint'>;
  checkVolumes: CheckVolumes;
  checkFleetVault?(plan: InfraPlan): Promise<NonNullable<Operation['blockers']>[number] | undefined>;
  serverApp?(mode: 'apply' | 'observe' | 'redeploy' | 'rollback-check' | 'rollback' | 'remove', target: HostingTarget,
    plan: InfraPlan, review?: DeploymentReview): Promise<StateSnapshot | true | 'pending' | 'released' | 'removed' | undefined>;
  reviewServerRemoval?(target: HostingTarget, plan: InfraPlan, previous: DeploymentReview):
    Promise<DeploymentReview['plan']['serverFabricPlacement']>;
  apply(target: HostingTarget, plan: InfraPlan, placements?: DependencyPlacement[]): Promise<ApplyResult | undefined>;
  rollback(input: ReviewedImageRollback): Promise<ImageRollbackResult | ImageChangeError | undefined>;
  restore(input: RestoreRequest): Promise<{ volumeInstanceId: string; snapshot?: StateSnapshot } | RestoreIssue | undefined>;
  retainedLifecycle?: RetainedLifecycleWorker;
  removeEnvironment?: EnvironmentRemovalWorker;
  stage(target: HostingTarget, plan: InfraPlan, previous: MarketplaceReleasePin, recovery?: StagingRecovery,
    readOnly?: 'verify'): Promise<StateSnapshot | 'stale' | 'restore_writers' | 'restore_volume' | 'restore_data' | ImageChangeError | undefined>;
  stageBuild(target: HostingTarget, plan: InfraPlan, previous: ImageSwitchPin,
    readOnly?: 'check' | 'verify'): Promise<StateSnapshot | ImageChangeError | undefined>;
  promote(target: HostingTarget, plan: InfraPlan, promotion: Promotion,
    readOnly?: 'check' | 'verify'): Promise<StateSnapshot | ImageChangeError | undefined>;
};

function releaseEvidence(record: Record, plan: InfraPlan, acquired: SpokeAcquiredRelease) {
  const { platformId, version, descriptorDigest } = acquired.acquisition.release;
  return MarketplaceReleasePinSchema.safeParse({
    ...switchEvidence(record, plan), release: { platformId, version, descriptorDigest }, receiptId: acquired.receipt.id,
  }).data;
}

export function deploymentExecution(store: DeploymentStore, siteOrigin: string, teamId: string,
  readConnection: ReadConnection, worker: DeploymentWorker) {
  const now = () => new Date().toISOString();
  async function write(record: Record, update: DeploymentWrite) {
    const assignments = new Map<string, string>();
    if (update.state === 'succeeded' && update.observed?.length) {
      const previous = await store.latestAppDeployment(record);
      if (previous) {
        const formerlyApplied = new Map(previous.observed?.map((entry) => [entry.service, entry]));
        for (const { service, deploymentId, digest } of update.observed) {
          const before = formerlyApplied.get(service);
          if (before?.deploymentId === deploymentId && before.digest === digest) {
            const carried = previous.workerReportAssignments;
            assignments.set(service, carried && Object.hasOwn(carried, service) ? carried[service]! : previous.id);
          }
        }
      }
    }
    return store.writeAppDeployment({ ...record, ...update,
      ...(assignments.size ? { workerReportAssignments: Object.fromEntries(assignments) } : {}),
      updatedAt: now(), revision: record.revision + 1 });
  }

  async function soleAppEnvironment(record: Record) {
    const environments = await store.listAppEnvironments(teamId, record.appId);
    for (const { name } of environments) {
      if (name === record.environment) continue;
      const latest = await store.latestAppDeployment({ teamId, appId: record.appId, environment: name });
      if (latest?.action !== 'remove' || latest.state !== 'succeeded') return false;
    }
    return environments.some(({ name }) => name === record.environment);
  }

  const operation = (record: Record, review: DeploymentReview) => deploymentOperation(siteOrigin, record, review);
  async function resolve(review: DeploymentReview, actorId: string, retrying = false): Promise<
    { target: HostingTarget; prior: Record | undefined; change: ImageChange | undefined } |
    { target: undefined; prior: undefined; change: undefined } | PriorError> {
    const { action, scope, targetConnection, blockers } = review.plan;
    const plan = review.providerPlan;
    if (scope.teamId !== teamId || !scope.appId || !scope.environment || blockers.length) return 'settings_changed';
    const owner = await store.getTeamMember(teamId, actorId);
    if (!owner.ok || owner.value.role !== 'owner') return 'settings_changed';
    const app = await store.findAppDraft(teamId, { id: scope.appId });
    const environments = await store.listAppEnvironments(teamId, scope.appId);
    const settings = environments.find(({ name }) => name === scope.environment);
    if (!app || !settings) return 'settings_changed';
    if (review.unusedEnvironmentRemoval) {
      if (action !== 'remove' || review.previousDeploymentId || settings.revision !== review.mappingRevision ||
          await hasDeploymentWork(store, { teamId, personId: actorId, appId: app.id, environment: scope.environment }, review.plan.id)) return 'pin_changed';
      if (await store.hasAppRemovalDependants(app.id, scope.environment)) return 'removal_dependants';
      return { target: undefined, prior: undefined, change: undefined };
    }
    if (!plan || plan.teamId !== teamId || plan.instanceId !== scope.appId ||
        plan.environments.length !== 1 || plan.environments[0]?.name !== scope.environment) return 'settings_changed';
    if ((action === 'deploy' || action === 'redeploy') &&
        settings.mappings.dependencies?.some(selection => selection.mode !== 'managed' &&
          !review.dependencyPlacements?.some(({ id }) => id === selection.id))) return 'settings_changed';
    const settingsChanged = settings.revision !== review.mappingRevision;
    if (settingsChanged && (review.dependencyPlacements?.length ||
        !(retrying && action === 'deploy' && !review.previousDeploymentId && app.acquisition))) return 'settings_changed';
    const updating = action !== 'deploy' || Boolean(review.previousDeploymentId);
    const active = await store.latestAppDeployment({ teamId, appId: scope.appId, environment: scope.environment });
    if (action === 'deploy' && review.firstAdministrator && active?.id !== review.plan.id && active?.observed?.length) return 'pin_changed';
    if (active?.action === 'remove' || action !== 'remove' &&
      (active?.action === 'stop_keep_data') !== (action === 'resume')) return 'pin_changed';
    if (action === 'remove' && await store.hasAppRemovalDependants(scope.appId, scope.environment)) return 'removal_dependants';
    const prior = updating ? active : undefined;
    if (updating && (!prior?.observed?.length || prior.id !== review.previousDeploymentId)) return 'pin_changed';
    const renewable = review.dependencyPlacements?.filter(({ id, renewable }) =>
      renewable && (!review.renewDependencyId || review.renewDependencyId === id));
    if (action === 'redeploy' && review.renewDependencyId && (review.redeployService || renewable?.length !== 1)) return 'settings_changed';
    if (action === 'redeploy' && !review.redeployService && renewable?.length) {
      if (!prior?.projectId) return 'pin_changed';
      for (const { capability, placement } of renewable) {
        if (placement.mode !== 'shared') continue;
        const current = await approvedDependencyRequest(store, { installationId: scope.installationId, teamId,
          appId: scope.appId, environment: scope.environment }, placement.requestId, capability);
        const { mode: _, omittedImage: _image, ...expected } = placement;
        if (!isDeepStrictEqual(current, expected)) return 'settings_changed';
      }
    }
    if (action === 'apply_configuration' && (!review.configurationWrite || !review.redeployService ||
      review.configurationWrite.projectId !== prior?.projectId ||
      review.configurationWrite.value !== review.plan.configurationChange?.value)) return 'pin_changed';
    if (review.memoryResize) {
      const selected = plan.environments[0]?.services.find(({ name }) => name === review.redeployService);
      if (action !== 'redeploy' || plan.provider !== 'railway' || review.configurationWrite || review.renewDependencyId ||
          !selected || review.memoryResize.projectId !== prior?.projectId ||
          plan.environments[0]?.services.length !== prior.observed?.length ||
          selected.limits.memoryMB !== review.memoryResize.memoryMiB || selected.limits.cpu !== review.memoryResize.cpu ||
          review.plan.serviceMemoryChange?.service !== selected.name ||
          review.plan.serviceMemoryChange.memoryMiB !== review.memoryResize.memoryMiB ||
          review.plan.serviceMemoryChange.previousMemoryMiB !== review.memoryResize.previousMemoryMiB) return 'pin_changed';
    }
    const fleetRemoval = plan.provider === 'server' && action === 'remove';
    const connection = fleetRemoval ? undefined : await readConnection({ teamId, personId: actorId, appId: app.id }, targetConnection);
    const workspace = review.providerTarget;
    if (!workspace || (fleetRemoval ? targetConnection !== 'server' :
      connection?.integrationId !== plan.provider || connection.id !== targetConnection || connection.status !== 'verified' ||
        !connection.allowedResources?.includes(workspace))) return 'connection_changed';
    const target: HostingTarget = { id: app.id, name: app.slug, teamId, provider: plan.provider, workspaceId: workspace };
    if (review.appIntegrations) target.appIntegrations = review.appIntegrations;
    if (target.provider === 'server' && (!target.appIntegrations?.server || !worker.serverApp ||
        !['deploy', 'redeploy', 'rollback_images', 'remove'].includes(action))) return 'settings_changed';
    if (target.provider === 'server') {
      const previous = prior && await store.readAppDeploymentEvidence({ ...prior, personId: actorId });
      const previousPin = (previous?.review as DeploymentReview | undefined)?.appIntegrations?.server?.planDigest;
      if (prior && !previousPin) return 'pin_changed';
      target.serverOperation = { id: review.plan.id, ...(previousPin ? { previous: previousPin } : {}) };
    }
    if (action === 'remove' && !review.retainedPlacement) return { target, prior, change: undefined };
    if (review.buildId) {
      const build = await store.readAppBuild(review.buildId);
      const origin = scope.environment === 'production' && review.stagingDeploymentId ? 'staging' : scope.environment;
      const historical = action === 'apply_configuration' || retainedLifecycleAction(action) ||
        review.rollbackTargetId && (action === 'rollback_images' || action === 'redeploy');
      const verified = historical ? verifiedBuildPin(build) : scopedBuildPin(build, app, origin);
      if (!build || !verified || verified.digest !== review.plan.proposed?.digest || build.teamId !== teamId || build.appId !== app.id ||
        (build.environment !== 'staging' && build.environment !== 'production') || app.acquisition) return 'settings_changed';
      target.build = { id: build.id, environment: build.environment, images: verified.images };
    }
    let change: ImageChange | undefined;
    let previousRelease: MarketplaceReleasePin | undefined;
    let promotion: Promotion | undefined;
    let candidate: SpokeAcquiredRelease | undefined;
    if (app.acquisition) {
      const receiptId = review.artifactReceiptId ?? app.acquisition.receiptId;
      if (action === 'deploy' && !review.previousDeploymentId && receiptId !== app.acquisition.receiptId) {
        return 'settings_changed';
      }
      const acquired = await store.readSpokeAcquisition(teamId, receiptId);
      const receipt = acquired && acquiredDeployment(acquired);
      if (!acquired || !receipt || receipt.source.digest !== review.plan.proposed?.digest ||
        receipt?.source.recipeDigest !== review.plan.proposed?.recipeDigest ||
        receipt?.source.releaseId !== review.plan.proposed?.releaseId) return 'settings_changed';
      // A new draft revision can describe the same deployment. An already started acquisition may
      // resume only after rebuilding the exact approved provider plan for the same connection.
      if (settingsChanged) {
        const rebuilt = compileAcquiredPlan(app, settings, receipt, plan.provider, worker.dependencyCapabilities);
        if (settings.mappings.connectionId !== targetConnection || rebuilt.issues.length ||
          !matchesApprovedPlan(nameDeploymentDomains(rebuilt.plan, '', app.slug, plan.environments[0]), plan)) return 'settings_changed';
      }
      const { platformId, version, descriptorDigest, images } = acquired.acquisition.release;
      candidate = acquired;
      target.artifact = { selection: { platformId, version, descriptorDigest }, images, receiptId: acquired.receipt.id };
      if (action === 'stage_release' || action === 'promote_release') {
        const environment = action === 'stage_release' ? 'staging' : 'production';
        if (scope.environment !== environment || !prior?.projectId || !review.artifactReceiptId) return 'pin_changed';
        const found = await store.readAppDeploymentEvidence({ teamId, appId: app.id, environment, id: prior.id, personId: actorId });
        const applied = found?.review as DeploymentReview | undefined;
        const earlier = await store.readSpokeAcquisition(teamId, applied?.artifactReceiptId ?? app.acquisition.receiptId);
        if (!earlier || earlier.receipt.pin.digest !== review.plan.expected?.digest ||
          earlier.acquisition.release.platformId !== platformId || earlier.acquisition.variant !== acquired.acquisition.variant) return 'pin_changed';
        previousRelease = applied?.providerPlan && releaseEvidence(prior, applied.providerPlan, earlier);
        if (!previousRelease) return 'pin_changed';
        if (action === 'stage_release' && applied) {
          const originalSchema = acquiredDeployment(earlier)?.manifest.spec.dataRecovery?.schema;
          const probe = receipt.manifest.spec.dataRecovery;
          if (originalSchema !== probe?.schema) {
            const pointId = review.plan.restorePointId;
            const recovery = await stagingSchemaRecovery(store, { teamId, appId: app.id, environment, personId: actorId },
              app, prior, applied, probe, pointId);
            if (!('checkpoint' in recovery) || !isDeepStrictEqual(recovery, review.stagingRecovery) || !prior.restoredVolume) return 'recovery_required';
            previousRelease.recovery = { checkpointId: recovery.checkpoint.id, volumeInstanceId: prior.restoredVolume };
          } else if (review.stagingRecovery) return 'recovery_required';
        }
      }
    }
    if (action === 'rollback_images') {
      if (!prior || !review.rollbackTargetId || (!target.artifact && !target.build)) return 'pin_changed';
      const address = { teamId, appId: app.id, environment: scope.environment, personId: actorId };
      const [installed, selected] = await Promise.all([
        rollbackDeployment(store, address, prior.id), rollbackDeployment(store, address, review.rollbackTargetId),
      ]);
      if (!installed || !selected || installed.pin.digest !== review.plan.expected?.digest ||
        selected.pin.digest !== review.plan.proposed?.digest || selected.record.projectId !== prior.projectId ||
        selected.review.providerPlan.planHash !== plan.planHash || selected.review.providerTarget !== workspace ||
        installed.review.providerTarget !== workspace) return 'pin_changed';
      const { blockers: compatibility, probe } = await rollbackCompatibility(store, app, installed, selected);
      if (compatibility.length || !isDeepStrictEqual(probe, review.rollbackProbe)) return 'recovery_required';
      const previous = switchEvidence(prior, installed.review.providerPlan);
      if (!previous) return 'pin_changed';
      change = { origin: 'rollback', previous, ...(probe ? { probe } : {}),
        ...(review.rollbackWitness ? { witness: review.rollbackWitness } : {}) };
    }
    if (action === 'restore') {
      if (!prior || !review.restore || !target.artifact) return 'pin_changed';
      const selected = await restoreSelection(store, { teamId, appId: app.id, environment: scope.environment, personId: actorId },
        app, review.restore.checkpoint.id, review.restore.fallback?.id);
      if (selected.status !== 200 || !isDeepStrictEqual(selected.restore, review.restore) ||
          selected.selected.review.providerPlan.planHash !== plan.planHash || selected.installed.record.id !== prior.id ||
          candidate?.receipt.id !== selected.artifactReceiptId || selected.selected.pin.digest !== review.plan.proposed?.digest) return 'pin_changed';
    }
    if (action === 'deploy' && app.kind === 'starter_template' && scope.environment === 'production') {
      const stage = { teamId, appId: app.id, environment: 'staging', personId: actorId };
      const latest = await store.latestAppDeployment(stage);
      const staged = latest && latest.id === review.stagingDeploymentId ? await rollbackDeployment(store, stage, latest.id) : undefined;
      if (prior || !latest || !staged || !target.build || latest.action === 'remove' || latest.action === 'stop_keep_data' ||
        staged.record.revision !== latest.revision || staged.review.providerTarget !== workspace ||
        staged.review.plan.targetConnection !== targetConnection || staged.review.buildId !== target.build.id ||
        staged.pin.digest !== review.plan.proposed?.digest || staged.review.mappingRevision !== review.stagingMappingRevision ||
        environments.find(({ name }) => name === 'staging')?.revision !== review.stagingMappingRevision) return 'staging_changed';
    }
    if (action === 'promote_release') {
      const stageAddress = { teamId, appId: app.id, environment: 'staging' };
      const currentStage = await store.latestAppDeployment(stageAddress);
      if (!currentStage?.projectId || currentStage.action === 'stop_keep_data' || currentStage.action === 'remove' ||
        currentStage.id !== review.stagingDeploymentId || currentStage.projectId !== prior?.projectId ||
        environments.find(({ name }) => name === 'staging')?.revision !== review.stagingMappingRevision) return 'staging_changed';
      const found = await store.readAppDeploymentEvidence({ ...stageAddress, id: currentStage.id, personId: actorId });
      const stagedReview = found?.review as DeploymentReview | undefined;
      const stagePlan = stagedReview?.providerPlan;
      if (!stagePlan || stagedReview?.plan.proposed?.digest !== review.plan.proposed?.digest ||
        stagedReview.providerTarget !== workspace || stagedReview.mappingRevision !== review.stagingMappingRevision) return 'staging_changed';
      if (candidate && previousRelease) {
        if ((stagedReview.artifactReceiptId ?? app.acquisition?.receiptId) !== candidate.receipt.id) return 'staging_changed';
        const staged = releaseEvidence(currentStage, stagePlan, candidate);
        if (!staged) return 'staging_changed';
        promotion = { origin: 'acquired', reviewedStagingPlan: stagePlan, previous: previousRelease, staged };
      } else if (target.build && stagedReview.buildId === target.build.id && scope.environment === 'production' && prior) {
        const former = await store.readAppDeploymentEvidence({ teamId, appId: app.id, environment: 'production', id: prior.id, personId: actorId });
        const applied = former?.review as DeploymentReview | undefined;
        const previous = applied?.providerPlan && switchEvidence(prior, applied.providerPlan);
        const staged = switchEvidence(currentStage, stagePlan);
        if (!previous || !staged || applied?.plan.proposed?.digest !== review.plan.expected?.digest) return 'pin_changed';
        promotion = { origin: 'build', reviewedStagingPlan: stagePlan, previous, staged };
      }
      if (!promotion) return 'settings_changed';
    }
    if (action === 'deploy' && review.imageUpdate) {
      const { previousRevision, previousPlanHash, provisionerService, witness } = review.imageUpdate;
      if (!prior || prior.revision !== previousRevision || plan.provider !== 'railway' || review.firstAdministrator ||
          review.localDependencyReviews?.length || app.kind === 'starter_template' || Boolean(candidate) !== Boolean(review.artifactReceiptId)) return 'pin_changed';
      const found = await store.readAppDeploymentEvidence({ ...prior, personId: actorId });
      const applied = found?.review as DeploymentReview | undefined;
      const former = applied?.providerPlan;
      const previous = former && switchEvidence(prior, former);
      if (!previous || !applied || former?.planHash !== previousPlanHash || applied.providerTarget !== workspace ||
          applied.plan.targetConnection !== targetConnection || applied.plan.proposed?.digest !== review.plan.expected?.digest ||
          (provisionerService
            ? !candidate || provisionerService !== credentialProviderUpgrade(former.environments[0], plan.environments[0])
            : !sameDeploymentRecipe(former.environments[0], plan.environments[0]) &&
              !(candidate && optionalSecretUpgrade(former.environments[0], plan.environments[0]))) ||
          !isDeepStrictEqual(applied.dependencyPlacements, review.dependencyPlacements)) return 'pin_changed';
      const bindingVariables: { [service: string]: string[] } = Object.create(null);
      for (const dependency of review.dependencyPlacements ?? []) {
        const { placement, capability, inputs, credentialOutputs } = dependency;
        if (placement.mode === 'shared') {
          const { mode: _mode, omittedImage: _image, ...saved } = placement;
          const latest = await approvedDependencyRequest(store, { installationId: scope.installationId, teamId,
            appId: scope.appId, environment: scope.environment }, placement.requestId, capability, saved, Boolean(credentialOutputs));
          if (!isDeepStrictEqual(latest, saved)) return 'settings_changed';
        }
        for (const { service, input } of inputs) (bindingVariables[service] ??= []).push(input);
      }
      change = { origin: 'image-update', previous, update: { bindingVariables, ...(provisionerService ? { provisionerService } : {}) }, ...(witness ? { witness } : {}) };
    } else if (action === 'deploy' && prior) {
      if (scope.environment !== 'staging' || app.acquisition) return 'settings_changed';
      const found = await store.readAppDeploymentEvidence({ teamId, appId: app.id, environment: 'staging', id: prior.id, personId: actorId });
      const applied = found?.review as DeploymentReview | undefined;
      const previous = applied?.providerPlan && switchEvidence(prior, applied.providerPlan);
      const placement = review.plan.serverFabricPlacement;
      const pinnedFleetUpdate = target.provider === 'server' && !target.build && app.compose && !app.compose.repositorySource &&
        placement?.appExecutionProfile === fleetRegistryProfile && placement.fabricId === applied?.plan.serverFabricPlacement?.fabricId &&
        review.plan.proposed?.kind === 'release' && sameDeploymentRecipe(applied?.providerPlan?.environments[0], plan.environments[0]);
      if (!target.build && !pinnedFleetUpdate) return 'settings_changed';
      if (!previous || applied?.providerTarget !== workspace || applied.plan.proposed?.kind !== (pinnedFleetUpdate ? 'release' : 'source') ||
        applied.plan.proposed.digest !== review.plan.expected?.digest) return 'pin_changed';
      if (!pinnedFleetUpdate) change = { origin: 'build-stage', previous };
    }
    if (action === 'stage_release') {
      if (!previousRelease) return 'settings_changed';
      change = { origin: 'acquired-stage', previous: previousRelease, ...(review.stagingRecovery ? { recovery: review.stagingRecovery } : {}) };
    }
    for (const placement of action === 'remove' ? [] : [plan.environments[0], promotion?.reviewedStagingPlan.environments[0]]) {
      if (!placement) continue;
      const environment = placement.name;
      const selections = existingVolumeSelections(placement);
      if (selections.length && ((environment !== 'production' && environment !== 'staging') ||
        !await worker.checkVolumes({ target, environment, selections }))) return 'volume_changed';
    }
    return { target, prior, change: promotion ?? change };
  }

  function requestRollback(target: HostingTarget, plan: InfraPlan, change: Rollback | ReviewedUpdate, readOnly?: 'check' | 'verify') {
    const { origin: _origin, ...input } = change;
    return worker.rollback({ target, plan, ...input, ...(readOnly ? { readOnly } : {}) });
  }

  async function checkImageChange(target: HostingTarget, plan: InfraPlan, change: Exclude<ImageChange, { origin: 'acquired-stage' }>, readOnly?: 'check' | 'verify') {
    if (change.origin === 'rollback' || change.origin === 'image-update') {
      const result = await requestRollback(target, plan, change, readOnly);
      if (typeof result === 'string') return result;
      return result && isDeepStrictEqual(result.witness, change.witness) ? result.snapshot : undefined;
    }
    return change.origin === 'build-stage' ? worker.stageBuild(target, plan, change.previous, readOnly)
      : worker.promote(target, plan, change, readOnly);
  }

  async function execute(id: string) {
    const current = await store.readAppDeployment(id);
    if (!current) return;
    const saved = await store.readWorkspaceReview(id, current.actorId);
    const review = saved?.document as DeploymentReview | undefined;
    if (current.state === 'succeeded' && current.firstAdministrator === 'pending') {
      const address = review?.kind === 'deployment' ? review.firstAdministrator : undefined;
      const expired = Date.now() - Date.parse(current.updatedAt) >= 60 * 60_000;
      const result = !address || !worker.inviteFirstAdministrator || expired ? 'unconfirmed'
        : await worker.inviteFirstAdministrator(current, address);
      if (result) await store.writeAppDeployment({ ...current, firstAdministrator: result, updatedAt: now(), revision: current.revision + 1 });
      return;
    }
    if (current.state !== 'queued' && current.state !== 'applying') return;
    if (review?.kind !== 'deployment') {
      await write(current, { state: current.attempts ? 'uncertain' : 'cancelled', attempts: current.attempts, reason: 'settings_changed' });
      return;
    }
    const resolved = await resolve(review, current.actorId, current.attempts > 0);
    if (typeof resolved === 'string') {
      await write(current, { state: current.attempts && (current.action !== 'deploy' || current.previous) ? 'uncertain'
        : resolved === 'settings_changed' && !current.attempts ? 'cancelled' : 'failed',
        attempts: current.attempts, reason: resolved });
      return;
    }
    const { target, prior, change } = resolved;
    if (!target) {
      await write(current, { state: 'succeeded', attempts: current.attempts });
      return;
    }
    const plan = review.providerPlan!;
    const environment = plan.environments[0]!;
    const reportServices = worker.reportTarget && reportableWorkerServices(environment);
    if (reportServices?.length && worker.reportTarget && (environment.name === 'production' || environment.name === 'staging') &&
        current.action !== 'stop_keep_data' && current.action !== 'remove') {
      target.workerReport = { ...worker.reportTarget, deploymentId: current.id, environment: environment.name, services: reportServices };
    }
    if (current.action === 'remove' && target.provider !== 'server') {
      if (!prior || !review.removal || !worker.removeEnvironment) {
        await write(current, { state: 'failed', reason: 'pin_changed', attempts: current.attempts });
        return;
      }
      const projectRemoval = current.removal?.projectRemoval;
      const exclusive = await soleAppEnvironment(current);
      if (projectRemoval?.confirmedAt && !exclusive) {
        await write(current, { state: 'uncertain', reason: 'settings_changed', attempts: current.attempts });
        return;
      }
      const applying = await write(current, { state: 'applying', attempts: current.attempts + 1 });
      if (applying) {
        const result = await runEnvironmentRemoval(worker.removeEnvironment, target, plan, prior, review.removal, projectRemoval);
        if (!exclusive && result.removal?.projectRemoval) delete result.removal.projectRemoval;
        if (!result.removal && applying.removal && !projectRemoval?.confirmedAt) {
          const { projectRemoval: _eligibility, ...previous } = applying.removal;
          result.removal = previous;
        }
        await write(applying, { ...result, attempts: applying.attempts });
      }
      return;
    }
    if (current.action !== 'remove' && retainedLifecycleAction(current.action)) {
      if (!prior || !review.retainedPlacement || !worker.retainedLifecycle) {
        await write(current, { state: 'failed', reason: 'pin_changed', attempts: current.attempts });
        return;
      }
      const applying = await write(current, { state: 'applying', attempts: current.attempts + 1 });
      if (applying) await write(applying, { ...await runRetainedLifecycle(worker.retainedLifecycle, current.action,
        target, plan, prior, review.retainedPlacement), attempts: applying.attempts });
      return;
    }
    if (current.action === 'restore' && review.restore) {
      const recovery = review.restore;
      const sourceVolumeInstanceId = recovery.previous.recovery?.volumeInstanceId ?? recovery.checkpoint.target.volumeInstanceId;
      const request = { ...recovery, target, plan, bindingVariables: {}, sourceVolumeInstanceId };
      const inspected = current.restoredVolume ? { volumeInstanceId: current.restoredVolume }
        : await worker.restore({ ...request, reviewStep: 'inspect' });
      if (typeof inspected !== 'object' || inspected.volumeInstanceId === sourceVolumeInstanceId) {
        await write(current, { state: 'uncertain', attempts: current.attempts,
          reason: typeof inspected === 'string' ? inspected : 'restore_volume' });
        return;
      }
      const restoredVolume = inspected.volumeInstanceId;
      const applying = await write(current, { state: 'applying', attempts: current.attempts + 1, restoredVolume });
      if (!applying) return;
      const result = await worker.restore({ ...request, reviewStep: 'apply', replacementVolumeId: restoredVolume });
      const snapshot = typeof result === 'object' ? result.snapshot : undefined;
      const observation = snapshot?.projectExternalId === recovery.previous.projectId && result && typeof result === 'object' &&
        result.volumeInstanceId === restoredVolume ? deploymentObservation(plan, snapshot, target.workspaceId) : undefined;
      const fresh = observation?.observed.every(({ service, deploymentId }) =>
        recovery.previous.services.some((item) => item.name === service && item.deploymentId !== deploymentId));
      await write(applying, fresh ? { state: 'succeeded', attempts: applying.attempts, ...observation }
        : { state: 'uncertain', attempts: applying.attempts, reason: typeof result === 'string' ? result : 'unconfirmed' });
      return;
    }
    if (target.provider === 'server' && worker.serverApp) {
      const mode = current.action === 'remove' ? 'remove' : current.action === 'rollback_images' ? 'rollback' : current.action === 'redeploy' ? 'redeploy' : 'apply';
      const asynchronous = Boolean(review.plan.serverFabricPlacement);
      const alreadyRunning = current.attempts && (asynchronous || mode !== 'redeploy')
        ? await worker.serverApp('observe', target, plan, review) : undefined;
      if (mode === 'remove' && alreadyRunning === 'removed') {
        await write(current, { state: 'succeeded', attempts: current.attempts, reason: undefined });
        return;
      }
      if (alreadyRunning === 'released') {
        await write(current, { state: 'cancelled', attempts: current.attempts, reason: undefined });
        return;
      }
      const resumed = mode !== 'remove' && typeof alreadyRunning === 'object' && deploymentObservation(plan, alreadyRunning, target.workspaceId);
      if (resumed) {
        await write(current, { state: 'succeeded', attempts: current.attempts, ...resumed });
        return;
      }
      if (alreadyRunning === 'pending') return;
      const applying = asynchronous && current.state === 'applying' ? current :
        await write(current, { state: 'applying', attempts: current.attempts + 1 });
      if (!applying) return;
      const result = await worker.serverApp(mode, target, plan, review);
      if (result === 'pending') return;
      const observation = mode !== 'remove' && typeof result === 'object' && deploymentObservation(plan, result, target.workspaceId);
      await write(applying, observation ? { state: 'succeeded', attempts: applying.attempts, ...observation }
        : { state: 'uncertain', attempts: applying.attempts, reason: 'unconfirmed' });
      return;
    }
    if (current.action === 'rollback_images' && (change?.origin !== 'rollback' || !change.witness)) {
      await write(current, { state: 'failed', attempts: current.attempts, reason: 'pin_changed' });
      return;
    }
    if ((current.action === 'redeploy' || current.action === 'apply_configuration') && prior) {
      await applyReviewedRedeploy(current, review, target, prior, worker, write);
      return;
    }
    if (change?.origin === 'image-update' && !change.witness) {
      await write(current, { state: 'failed', attempts: current.attempts, reason: 'pin_changed' });
      return;
    }
    if (change) { await executeReleaseSwitch(current, plan, target, change, { write, worker, checkImageChange }); return; }
    if (current.attempts) {
      const resumed = await worker.observe(target);
      if (resumed === false || resumed?.services.some(({ environment, status }) => environment === current.environment &&
        ['pending', 'building', 'deploying'].includes(status))) {
        await write(current, { state: 'uncertain', attempts: current.attempts, reason: 'unconfirmed' });
        return;
      }
    }
    const applying = await write(current, { state: 'applying', attempts: current.attempts + 1 });
    if (!applying) return;
    const grants = review.localDependencyReviews ?? [];
    const dependencyScope = { installationId: review.plan.scope.installationId, teamId,
      appId: current.appId, environment: current.environment };
    for (const grant of grants) {
      const fresh = await previewLocalDependencyReview(store, dependencyScope, current.actorId,
        grant.approval.requestId, grant.capability, grant.approval.approvalId, Boolean(grant.credentials));
      if (!isDeepStrictEqual(fresh, grant)) {
        await write(applying, { state: 'failed', attempts: applying.attempts, reason: 'settings_changed' });
        return;
      }
    }
    for (const grant of grants) {
      const accepted = await applyLocalDependencyReview(store, dependencyScope, current.actorId, grant, worker.localIdentityReady);
      if (accepted !== true) {
        if (accepted === false) await write(applying, { state: 'failed', attempts: applying.attempts, reason: 'settings_changed' });
        return;
      }
    }
    for (const { capability, placement, credentialOutputs } of review.dependencyPlacements ?? []) {
      if (placement.mode !== 'shared') continue;
      const saved = await approvedDependencyRequest(store, {
        installationId: review.plan.scope.installationId, teamId, appId: current.appId, environment: current.environment,
      }, placement.requestId, capability, undefined, Boolean(credentialOutputs));
      const { mode: _, omittedImage: _image, ...grant } = placement;
      if (!isDeepStrictEqual(grant, saved)) {
        await write(applying, { state: 'failed', attempts: applying.attempts, reason: 'settings_changed' });
        return;
      }
    }
    const result = await worker.apply(target, plan, review.dependencyPlacements);
    const accepted = result?.verified && !result.failures.length && result.instanceId === target.id && result.planHash === plan.planHash;
    const snapshot = accepted ? await worker.observe(target) : undefined;
    const observation = snapshot ? deploymentObservation(plan, snapshot, target.workspaceId) : undefined;
    const refused = result && (!accepted || snapshot);
    const reason = result?.failures.some(({ code }) => code === 'secret-unavailable') ? 'secret_required'
      : result?.failures.some(({ code }) => code === 'readiness-path-rejected') ? 'production_configuration'
      : result?.failures.some(({ code }) => code === 'retained-image-unavailable') ? 'registry' : refused ? 'runtime' : 'unconfirmed';
    await write(applying, observation ? { state: 'succeeded', attempts: applying.attempts, ...observation }
      : { state: refused ? 'failed' : 'uncertain', attempts: applying.attempts, reason });
  }
  const { kick, close } = operationQueue({
    pending: () => store.pendingAppDeployments(teamId),
    run: (entry) => store.withAppDeploymentExecution(entry.appId, () => execute(entry.id)),
    reportFailure: () => console.warn('The spoke could not reconcile a queued deployment.'),
  });

  return {
    previewRetainedLifecycle: (async (review, personId) => {
      const resolved = await resolve(review, personId);
      if (typeof resolved === 'string') return { blocker: issue(resolved) };
      if (!review.providerPlan || !resolved.target || !resolved.prior) return { blocker: issue('unconfirmed') };
      const { action } = review.plan;
      if (action === 'remove') {
        if (review.providerPlan.provider === 'server') {
          const found = await store.readAppDeploymentEvidence({ ...resolved.prior, personId, id: resolved.prior.id });
          const previous = found?.review as DeploymentReview | undefined;
          const placement = previous?.kind === 'deployment' && await worker.reviewServerRemoval?.(resolved.target, review.providerPlan, previous);
          return placement ? { serverRemoval: placement } : { blocker: { code: 'precondition_failed',
            message: 'The running placement must be verified on a Server Fleet runner that supports app removal.' } };
        }
        if (!worker.removeEnvironment) return { blocker: issue('unconfirmed') };
        const result = await inspectEnvironmentRemoval(worker.removeEnvironment, resolved.target, review.providerPlan,
          resolved.prior, review.retainedPlacement);
        return typeof result === 'string' ? { blocker: issue(result) } : { removal: result };
      }
      if (!worker.retainedLifecycle || action !== 'stop_keep_data' && action !== 'resume') return { blocker: issue('unconfirmed') };
      const result = await inspectRetainedLifecycle(worker.retainedLifecycle, action,
        resolved.target, review.providerPlan, resolved.prior, review.retainedPlacement);
      return typeof result === 'string' ? { blocker: issue(result) } : { placement: result };
    }) satisfies InspectRetainedLifecycle,
    async previewRestore(review: DeploymentReview, personId: string) {
      const resolved = await resolve(review, personId);
      if (typeof resolved === 'string') return issue(resolved);
      if (!review.restore || !review.providerPlan || !resolved.target) return issue('pin_changed');
      const result = await worker.restore({ ...review.restore, target: resolved.target, plan: review.providerPlan,
        bindingVariables: {}, reviewStep: 'prepare' });
      if (typeof result === 'string') return issue(result);
      const source = review.restore.previous.recovery?.volumeInstanceId ?? review.restore.checkpoint.target.volumeInstanceId;
      if (result?.volumeInstanceId !== source) return issue('restore_volume');
    },
    async previewImageChange(review: DeploymentReview, personId: string): Promise<NonNullable<Operation['blockers']>[number] | undefined> {
      const resolved = await resolve(review, personId);
      if (typeof resolved === 'string') return issue(resolved);
      if (!resolved.change || resolved.change.origin === 'acquired-stage' || !review.providerPlan) return issue('staging_changed');
      if (resolved.target.provider === 'server') return;
      const checked = await checkImageChange(resolved.target, review.providerPlan, resolved.change, 'check');
      return typeof checked === 'string' ? issue(checked) : checked ? undefined : issue('unconfirmed');
    },
    async previewRollback(review: DeploymentReview, personId: string) {
      const resolved = await resolve(review, personId);
      if (typeof resolved === 'string') return { blocker: issue(resolved) };
      if (!resolved.target || (resolved.change?.origin !== 'rollback' && resolved.change?.origin !== 'image-update') || !review.providerPlan) return { blocker: issue('pin_changed') };
      if (resolved.target.provider === 'server') {
        const blocker = await worker.checkFleetVault?.(review.providerPlan);
        if (blocker) return { blocker };
        const compatible = resolved.change.origin === 'rollback' && !resolved.change.probe && await worker.serverApp?.('rollback-check', resolved.target, review.providerPlan, review);
        return compatible ? { witness: { volumes: [] } } : { blocker: issue('pin_changed') };
      }
      const checked = await requestRollback(resolved.target, review.providerPlan, resolved.change, 'check');
      if (typeof checked === 'string') return { blocker: issue(checked) };
      return checked ? { witness: checked.witness } : { blocker: issue('unconfirmed') };
    },
    async previewRedeploy(review: DeploymentReview, personId: string): Promise<NonNullable<Operation['blockers']>[number] | undefined> {
      const resolved = await resolve(review, personId);
      if (typeof resolved === 'string') return { code: 'precondition_failed', message: deploymentProblems[resolved].message };
      if (!resolved.prior?.observed) return issue('pin_changed');
      if (resolved.target.provider === 'server') {
        const blocker = review.providerPlan && await worker.checkFleetVault?.(review.providerPlan);
        if (blocker) return blocker;
        const current = review.providerPlan && await worker.serverApp?.('observe', resolved.target, review.providerPlan);
        return typeof current === 'object' && deploymentObservation(review.providerPlan!, current, resolved.target.workspaceId) ? undefined : issue('pin_changed');
      }
      const status = await worker.redeploy({ ...reviewedRedeployInput(review, resolved.target, resolved.prior), checkOnly: true });
      if (status === 'ready') return;
      return status === 'registry' ? issue('registry')
        : status === 'stale' ? issue('pin_changed')
        : { code: 'provider_unavailable', message: 'Platfolio could not check the deployed images. Check the worker and request a fresh review.' };
    },
    async apply(review: DeploymentReview, saved: StoredWorkspaceReview, approvalId: string) {
      if (saved.teamId !== teamId) return { status: 404 } as const;
      const previous = await store.readAppDeployment(saved.id);
      if (previous) return operation(previous, review);
      if (Date.parse(saved.expiresAt) <= Date.now()) return { status: 412, reason: 'Review and approve the current deployment again' } as const;
      if (review.plan.blockers.length) return { status: 422, reason: 'Resolve the deployment blockers' } as const;
      const resolved = await resolve(review, saved.actorId);
      if (typeof resolved === 'string') return { status: 412, reason: deploymentProblems[resolved].message } as const;
      const action = AppDeploymentRecordSchema.shape.action.safeParse(review.plan.action).data;
      if (!action) return { status: 422, reason: 'Choose a supported deployment action.' } as const;
      if (action !== 'deploy' && action !== 'redeploy' && action !== 'apply_configuration' && action !== 'stage_release' && action !== 'promote_release' &&
        (action !== 'rollback_images' || !review.rollbackWitness) && (action !== 'restore' || !review.restore) &&
        (action === 'remove' ? !review.unusedEnvironmentRemoval && (review.providerPlan?.provider === 'server'
          ? !review.plan.serverFabricPlacement || !worker.serverApp : !review.removal || !worker.removeEnvironment)
          : !retainedLifecycleAction(action) || !review.retainedPlacement || !worker.retainedLifecycle)) {
        return { status: 422, reason: 'Choose a supported deployment action.' } as const;
      }
      const blocker = action !== 'remove' && review.providerPlan && await worker.checkFleetVault?.(review.providerPlan);
      if (blocker) return { status: 412, reason: blocker.message } as const;
      const queued = await store.reserveAppDeployment({ id: saved.id, teamId, actorId: saved.actorId, approvalId,
        appId: review.plan.scope.appId!, environment: review.plan.scope.environment!, createdAt: now(), mappingRevision: review.mappingRevision, action,
        ...(action === 'deploy' && review.firstAdministrator ? { inviteFirstAdministrator: true } : {}),
        ...(review.previousDeploymentId ? { previous: review.previousDeploymentId } : {}) });
      if (!queued) return { status: 409, reason: 'Check the current settings and existing deployment before applying again' } as const;
      kick();
      return operation(queued, review);
    },
    async read(review: DeploymentReview, id: string) {
      const record = await store.readAppDeployment(id);
      return record?.teamId === teamId ? operation(record, review) : undefined;
    },
    async cancel(review: DeploymentReview, saved: StoredWorkspaceReview) {
      if (saved.teamId !== teamId) return { status: 404 } as const;
      const member = await store.getTeamMember(teamId, saved.actorId);
      if (!member.ok || member.value.role !== 'owner') return { status: 403 } as const;
      const record = await store.readAppDeployment(saved.id);
      if (!record || record.teamId !== teamId) return { status: 404 } as const;
      if (record.state === 'cancelled') return operation(record, review);
      const cancel = () => write(record, { state: 'cancelled', attempts: record.attempts, reason: undefined });
      const stopped = canCancelBeforeDispatch(record) ? await cancel() : await store.withAppDeploymentExecution(record.appId, async () => {
        const allowed = await canCancelPrepared(record, review, () => store.latestAppDeployment(record), async () => {
          const resolved = await resolve(review, saved.actorId, true);
          return typeof resolved === 'string' ? undefined : resolved.target;
        }, (target) => worker.observe(target));
        if (allowed) return cancel();
      });
      if (stopped) return operation(stopped, review);
      const current = await store.readAppDeployment(saved.id);
      if (current?.state === 'cancelled') return operation(current, review);
      return { status: 409, code: 'operation_not_cancellable', reason: 'The worker has started. Follow the operation for its result.' } as const;
    },
    async deployment(address: AppDeploymentAddress): Promise<DeploymentRead | undefined> {
      if (address.teamId !== teamId) return;
      const found = await store.readAppDeploymentEvidence(address);
      if (!found) return;
      const { record } = found;
      const review = found.review as DeploymentReview;
      const { scope, proposed } = review.plan;
      const evidence = deploymentEvidence(record, review);
      const receipt = evidence.length < 100 ? await deploymentReceiptEvidence(store, siteOrigin, record, review) : undefined;
      if (receipt) evidence.push(receipt);
      const placement = deploymentPlacementEvidence(record);
      if (placement && evidence.length < 100) evidence.push(placement);
      return deploymentRead({ id: record.id, scope, state: record.state, evidence,
        ...(address.personId === record.actorId ? { operationId: record.id } : {}),
        ...(record.state === 'succeeded' && privateFleetReleasePin(review) ? { publicationVersionRequired: true } : {}),
        ...(proposed && record.action !== 'remove' ? { desired: proposed, ...(record.state === 'succeeded' ? { applied: proposed } : {}) } : {}) },
      record, record.action, record.reason && deploymentProblem(record.reason, record.action).label);
    },
    async confirmRailwayAppProjectRemoval(review: DeploymentReview, saved: StoredWorkspaceReview, projectName: string) {
      if (!saved.approvalId || saved.teamId !== teamId || review.plan.action !== 'remove' ||
          review.providerPlan?.provider !== 'railway' || !review.removal || !worker.removeEnvironment) return { status: 404 } as const;
      const record = await store.readAppDeployment(saved.id);
      if (!record || record.teamId !== teamId || record.actorId !== saved.actorId || record.action !== 'remove') return { status: 404 } as const;
      const owner = await store.getTeamMember(teamId, saved.actorId);
      if (!owner.ok || owner.value.role !== 'owner') return { status: 403 } as const;
      const removal = record.removal;
      const candidate = removal?.projectRemoval;
      const changed = { status: 409, reason: 'This Railway project is no longer eligible. Check the saved removal again.' } as const;
      if (!removal || !candidate || removal.projectId !== review.removal.placement.projectId ||
          removal.environmentId !== review.removal.placement.environmentId) return changed;
      if (projectName !== candidate.name) return { status: 409, reason: 'Enter the exact Railway project name shown in the removal review.' } as const;
      if (candidate.confirmedAt) return operation(record, review);
      if (record.state !== 'uncertain' || record.reason !== 'removal_pending' || !removal.volumesPendingDeletion.length ||
          !await soleAppEnvironment(record)) return changed;
      const resolved = await resolve(review, saved.actorId, true);
      if (typeof resolved === 'string' || resolved.target?.provider !== 'railway' ||
          resolved.prior?.projectId !== removal.projectId) return changed;
      const queued = await write(record, { state: 'queued', attempts: record.attempts, reason: undefined,
        removal: { ...removal, projectRemoval: { name: candidate.name, confirmedAt: now() } } });
      if (!queued) return changed;
      kick();
      return operation(queued, review);
    },
    async retry(review: DeploymentReview, saved: StoredWorkspaceReview) {
      const record = await store.readAppDeployment(saved.id);
      if (!record || record.teamId !== teamId) return { status: 404 } as const;
      if (record.state !== 'failed' && record.state !== 'uncertain') return operation(record, review);
      if (record.reason && needsReview(record.reason, record.action)) {
        return { status: 409, reason: deploymentProblem(record.reason, record.action).message } as const;
      }
      const target = await resolve(review, saved.actorId, record.attempts > 0);
      if (typeof target === 'string') return { status: 409, reason: deploymentProblems[target].message } as const;
      const blocker = review.providerPlan && await worker.checkFleetVault?.(review.providerPlan);
      if (blocker) return { status: 409, reason: blocker.message } as const;
      const queued = await write(record, { state: 'queued', attempts: record.attempts, reason: undefined });
      if (!queued) return { status: 409, reason: 'Reload the deployment to confirm its current state' } as const;
      kick();
      return operation(queued, review);
    },
    close,
  };
}
