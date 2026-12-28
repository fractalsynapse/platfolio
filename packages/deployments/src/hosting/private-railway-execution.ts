import { matchesRailwayMemoryLimit } from '../../../contracts/src/railway-service.ts';
import { r2Input } from '../../../contracts/src/app-provider-integrations.ts';
import { CONTRACT_VERSION, KEEP_DATA_FEATURE, HostingProjectNotFound, HttpRailwayTransport, MarketplaceRecoveryBlocked, RailwayInfraProvider,
  ReleaseSwitchBlocked, existingVolumeSelections, physicalServiceName,
  planIssues, type CustomerHostingCommand, type DeleteOptions, type HostingTarget, type InfraPlan, type InfraProvider,
  type ImageRollbackResult, type ReviewedImageRollback, type MarketplaceRecoveryDeclaration, type MarketplaceReleasePin, type RailwayProviderOptions, type ServicePlan, type StateSnapshot } from '@platfolio/contracts';
import type { HostingPlugin } from '@platfolio/kernel';
import { inventoryValueLooksSensitive } from '@platfolio/manifest';
import { railwayImageRollback } from './reviewed-image-rollback.ts';
import { authorizeReviewedImages } from './reviewed-image-access.ts';
import { privateAppBackups } from './private-app-backups.ts';
import { privateAppRestore } from './private-app-restore.ts';
import { privateRetainedLifecycle } from './private-retained-lifecycle.ts';
import { privateRailwayApplyEvidence } from './private-railway-apply-evidence.ts';
import type { IdentityHostingTarget } from '../../../contracts/src/customer-hosting-commands.ts';
import { buildImageName, buildImagesMatchPlan } from '../../../contracts/src/spoke-registry-key.ts';
import type { AppDomainTarget, AppSecretTarget, ReviewedRedeploy, ReviewedRedeployResult } from '../../../contracts/src/customer-hosting-commands.ts';
import { workerReportGrants, workerReportVariables } from '../../../contracts/src/worker-report-grant.ts';
import { isPreparedRailwayService } from '../../../contracts/src/railway-prepared-service.ts';
import type { IdentityActivationInputs, SuccessorIdentityInputs } from '../../../contracts/src/service-binding-peer.ts';
import { starterWebRailwayPlacement } from './customer-railway.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { PreparedDependencies } from './dependency-provisioning.ts';
import type { dependencyRenewal } from './dependency-renewal.ts';

type WorkspaceGrant = { token: string; workspaceId: string; projectId?: string };
type Artifact = NonNullable<HostingTarget['artifact']>;
export type RegistryCredential = { username: string; password: string };
export type RetainedSource = { images: ReadonlyMap<string, string>; credential(): Promise<RegistryCredential> };
export type ReleaseSources = {
  refreshAppSecret?(appId: string, input: { environment: string; service: string; name: string }): boolean;
  appSecret?(appId: string, input: Parameters<NonNullable<RailwayProviderOptions['appSecret']>>[0]): Promise<string | undefined>;
  built?(target: HostingTarget): Promise<RegistryCredential>;
  verifyBuild?(target: HostingTarget): Promise<void>;
  upstream?: { forImages(images: readonly string[]): Promise<Map<string, RegistryCredential>>;
    confirmPull(images: ReadonlyMap<string, RegistryCredential>): Promise<void> };
  retained(artifact: Artifact, verify?: boolean): Promise<RetainedSource | undefined>;
  published(artifact: Artifact, verify?: boolean): Promise<RegistryCredential>;
};
type StagingCommand = Extract<CustomerHostingCommand, { action: 'hosting-staging-release' }>['body'];
type ReviewedPromotion = Pick<Extract<CustomerHostingCommand, { action: 'hosting-promote-release' }>['body'], 'reviewedStagingPlan' | 'readOnly'>;
type BuildStaging = Extract<CustomerHostingCommand, { action: 'hosting-stage-build' }>['body'];
type BuildPromotion = Extract<CustomerHostingCommand, { action: 'hosting-promote-build' }>['body'];
type VolumeCheck = Extract<CustomerHostingCommand, { action: 'hosting-volume-check' }>['body'];
type VolumeChoices = Extract<CustomerHostingCommand, { action: 'hosting-volume-choices' }>['body'];
type IdentityPlacement = Omit<Parameters<RailwayInfraProvider['configureIdentityClient']>[0], 'variables' | 'checkOnly' | 'verifyOnly'>;
type SuccessorPlacement = { mode: 'inspect' | 'verify' } | { mode: 'place'; variables: SuccessorIdentityInputs; expectedDeploymentId: string } |
  { mode: 'activate'; variables: IdentityActivationInputs; expectedDeploymentId: string };

export function runPrivateImageChange(hosting: ReturnType<typeof privateRailwayExecution>,
  command: Extract<CustomerHostingCommand, { action: 'hosting-promote-release' | 'hosting-promote-build' | 'hosting-stage-build' | 'hosting-rollback-images' }>) {
  if (command.action === 'hosting-rollback-images') return hosting.rollbackImages(command.body);
  if (command.action === 'hosting-stage-build') return hosting.stageBuild(command.body);
  if (command.action === 'hosting-promote-build') return hosting.promoteBuild(command.body);
  const { target, plan, previous, staged, bindingVariables, stagedBindingVariables, ...review } = command.body;
  return hosting.promoteRelease(target, plan, previous, staged, bindingVariables, stagedBindingVariables, review);
}

export function privateRailwayExecution(team: string, readGrant: () => Promise<WorkspaceGrant>,
  sources: ReleaseSources, transport: NonNullable<RailwayProviderOptions['transport']> = new HttpRailwayTransport(), workerKey?: string): HostingPlugin & {
    appDomains(input: AppDomainTarget): ReturnType<RailwayInfraProvider['appDomains']>;
    appSecretConfiguration(input: AppSecretTarget, secrets: readonly { name: string; services: readonly string[] }[],
      value?: string): ReturnType<RailwayInfraProvider['appSecretConfiguration']>;
    configureIdentity(target: IdentityHostingTarget, environment: string, callback: string,
      variables?: Readonly<Record<string, string>> | 'check' | 'verify'): Promise<string>;
    configureIdentitySuccessor(target: IdentityHostingTarget, environment: string, callback: string, placement: SuccessorPlacement): Promise<string>;
    observeIdentity(target: IdentityHostingTarget, environment: string, callback: string, requiredInputs?: readonly string[]): Promise<string>;
    switchStagingRelease(target: HostingTarget, plan: InfraPlan, previous: MarketplaceReleasePin,
      bindingVariables?: Readonly<Record<string, string[]>>, recovery?: StagingCommand['recovery'], readOnly?: StagingCommand['readOnly']): ReturnType<RailwayInfraProvider['switchStagingImages']>;
    promoteRelease(target: HostingTarget, plan: InfraPlan, previous: MarketplaceReleasePin, staged: MarketplaceReleasePin,
      bindingVariables: Readonly<Record<string, string[]>>, stagedBindingVariables: Readonly<Record<string, string[]>>,
      review?: ReviewedPromotion): ReturnType<RailwayInfraProvider['switchProductionImages']>;
    stageBuild(command: BuildStaging): ReturnType<RailwayInfraProvider['switchStagingBuildImages']>;
    promoteBuild(command: BuildPromotion): ReturnType<RailwayInfraProvider['switchProductionImages']>;
    rollbackImages(command: ReviewedImageRollback): Promise<ImageRollbackResult>;
    backups: ReturnType<typeof privateAppBackups>;
    retainedLifecycle: ReturnType<typeof privateRetainedLifecycle>;
    verifyVolumes(command: VolumeCheck): Promise<boolean>;
    listVolumes(command: VolumeChoices): ReturnType<RailwayInfraProvider['listExistingVolumes']>;
    observeSettled(target: HostingTarget): ReturnType<RailwayInfraProvider['readState']>;
    redeployReviewed(command: ReviewedRedeploy, renewDependencies?: ReturnType<typeof dependencyRenewal>): Promise<ReviewedRedeployResult>;
    applyDependencyPlan(target: HostingTarget, plan: InfraPlan, prepare: () => Promise<PreparedDependencies>): ReturnType<InfraProvider['applyPlan']>;
    readRecoveryInventory(target: HostingTarget, plan: InfraPlan, pin: MarketplaceReleasePin,
      retainedImages: (artifact: Artifact) => Promise<ReadonlyMap<string, string> | undefined>,
      probe?: MarketplaceRecoveryDeclaration): ReturnType<RailwayInfraProvider['readStagingRecoveryInventory']>;
    restoreRecovery: ReturnType<typeof privateAppRestore>;
  } {
  const operations = new Set<string>();
  const dependencyContext = new AsyncLocalStorage<{ appId: string; prepared: PreparedDependencies }>();
  const describe: InfraProvider['describe'] = () => ({
    provider: 'railway', contract: CONTRACT_VERSION,
    operations: ['describe', 'validatePlan', 'applyPlan', 'readState', 'deleteInstance', 'redeploy'],
    features: [KEEP_DATA_FEATURE, 'volumes'],
  });
  const refuse = async (): Promise<never> => { throw new Error('The hosting plugin requires an authorized instance'); };

  async function provider(target: HostingTarget, credentials?: Map<string, RegistryCredential>, requestTransport = transport): Promise<RailwayInfraProvider> {
    const grant = await readGrant().catch(() => { throw new Error('The connected workspace grant is unavailable.'); });
    if (grant.projectId
      ? target.name !== 'starter-web' || target.workspaceId !== grant.projectId
      : target.workspaceId && target.workspaceId !== grant.workspaceId) {
      throw new Error('The approved Railway target changed.');
    }
    const project = { instanceId: target.id, name: target.name, ...(grant.projectId ? {
      existingId: grant.projectId, environment: await starterWebRailwayPlacement(grant, requestTransport, target.id),
    } : {}) };
    const credential = { kind: 'workspace' as const, token: grant.token };
    const delivery = target.workerReport;
    if (delivery && !workerKey) throw new Error('Worker report delivery is unavailable.');
    const reports = delivery && workerKey ? workerReportGrants(delivery.installationId, team, workerKey) : undefined;
    const scopedDependencies = dependencyContext.getStore();
    const prepared = scopedDependencies?.appId === target.id ? scopedDependencies.prepared : undefined;
    const dependencyInput = ({ environment, service, name }: { environment: string; service: string; name: string }) =>
      environment === prepared?.plan.environments[0]?.name ? prepared.values.get(service)?.get(name) : undefined;
    return new RailwayInfraProvider({
      transport: requestTransport, workspaceId: grant.workspaceId,
      credentials: { workspace: async () => credential, forEnvironment: async () => credential },
      project,
      deployAfterResources: Boolean(target.artifact || target.build),
      ...(sources.refreshAppSecret || prepared ? { refreshAppSecret: (input) =>
        dependencyInput(input) !== undefined || Boolean(sources.refreshAppSecret?.(target.id, input)) } : {}),
      ...(sources.appSecret || prepared ? { appSecret: async (input) =>
        dependencyInput(input) ?? await sources.appSecret?.(target.id, input) } : {}),
      ...(prepared ? { deploymentPrerequisites: prepared.prerequisites, refreshDeploymentDependencies: prepared.refresh } : {}),
      ...(credentials ? { registryCredentials: (image: string) => credentials.get(image) } : {}),
      ...(delivery && reports ? { workerReportVariables: (environment: string, service: string) =>
        environment === delivery.environment && delivery.services.includes(service)
          ? workerReportVariables(delivery.endpoint, reports.issue(delivery.deploymentId, service)) : undefined } : {}),
      deployTimeoutMs: 600_000,
    });
  }

  async function perform<T>(target: HostingTarget, operation: (driver: RailwayInfraProvider, credentials: Map<string, RegistryCredential>) => Promise<T>,
    credentials = new Map<string, RegistryCredential>(), upstreamRedeploy = false, requestTransport = transport): Promise<T> {
    if (operations.has(target.id)) throw new Error('A hosting operation is already in progress');
    operations.add(target.id);
    try {
      return await operation(await provider(target, target.artifact || target.build || credentials.size || upstreamRedeploy ? credentials : undefined,
        requestTransport), credentials);
    }
    finally { operations.delete(target.id); }
  }

  function usesStagingBuild(target: HostingTarget, plan: InfraPlan, environment: 'staging' | 'production') {
    return target.build?.environment === 'staging' && Boolean(target.workspaceId) && !target.artifact &&
      target.teamId === team && target.provider === 'railway' && plan.teamId === team &&
      plan.instanceId === target.id && plan.provider === target.provider && buildImagesMatchPlan(plan, environment, target.build.images);
  }

  async function requireBoundVolumes(driver: RailwayInfraProvider, target: HostingTarget, plans: readonly InfraPlan[]) {
    for (const { name, volumes } of plans.flatMap(({ environments }) => environments)) {
      const selections = existingVolumeSelections({ volumes });
      if (selections.length && !await driver.verifyExistingVolumes(target.id, name, selections).catch(() => false)) {
        throw new ReleaseSwitchBlocked('existing-volume-changed');
      }
    }
  }

  function withBuildImages(target: HostingTarget, readOnly: BuildStaging['readOnly'], plans: readonly InfraPlan[],
    run: (driver: RailwayInfraProvider) => Promise<StateSnapshot>) {
    return perform(target, async (driver, credentials) => {
      await requireBoundVolumes(driver, target, plans);
      try {
        if (readOnly === 'check') {
          if (!sources.verifyBuild) throw new Error('Missing build registry verifier');
          await sources.verifyBuild(target);
        } else if (!readOnly) {
          if (!sources.built || !target.build) throw new Error('Missing build registry authorization');
          const credential = await sources.built(target);
          for (const image of target.build.images) credentials.set(buildImageName(image) + '@' + image.digest, credential);
        }
      } catch { throw new MarketplaceRecoveryBlocked('recovery-image-unavailable'); }
      return run(driver);
    });
  }

  async function observed(driver: RailwayInfraProvider, target: HostingTarget) {
    try { return (await driver.readState(target.id)).services; }
    catch (error) {
      if (!(error instanceof HostingProjectNotFound)) throw error;
      return [];
    }
  }

  async function authorize(artifact: Artifact, retained: RetainedSource | undefined, selected: readonly string[],
    credentials: Map<string, RegistryCredential>) {
    const published = selected.filter((image) => artifact.images.includes(image));
    const localPins = retained ? new Set(retained.images.values()) : undefined;
    const local = selected.filter((image) => localPins?.has(image));
    if (published.length) {
      const credential = await sources.published(artifact);
      for (const image of published) credentials.set(image, credential);
    }
    if (local.length && retained) {
      const credential = await retained.credential();
      for (const image of local) credentials.set(image, credential);
    }
  }

  async function withIdentityDeployment<T>(target: IdentityHostingTarget, environment: string, callback: string, writing: boolean,
    run: (driver: RailwayInfraProvider, input: IdentityPlacement) => Promise<T>) {
    const { artifact, build } = target;
    const service = target.service ?? 'web';
    if (target.teamId !== team || artifact && build || !(artifact?.images.includes(target.image) ||
        build?.images.some((image) => image.service === service && buildImageName(image) + '@' + image.digest === target.image))) {
      throw new Error('Invalid hosting scope');
    }
    return perform(target, async (driver, credentials) => {
      const retained = artifact && await sources.retained(artifact);
      const alias = retained?.images.get(target.image);
      const services = alias ? await observed(driver, target) : [];
      const web = services.find((row) => row.environment === environment && row.name === physicalServiceName(service, environment));
      const image = alias && web?.image === alias ? alias : target.image;
      if (writing) {
        if (artifact) await authorize(artifact, retained, [image], credentials);
        else if (sources.built) credentials.set(image, await sources.built(target));
      }
      return run(driver, { instanceId: target.id, environment, service, image, planHash: target.planHash, callback,
        ...(target.projectId ? { projectId: target.projectId } : {}) });
    });
  }

  function aliasServices(artifact: Artifact, retained: RetainedSource, services: readonly ServicePlan[]) {
    return services.map((service) => {
      const published = service.image + '@' + service.digest;
      const alias = retained.images.get(published);
      if (!artifact.images.includes(published) || !alias?.endsWith('@' + service.digest)) {
        throw new MarketplaceRecoveryBlocked('recovery-image-unavailable');
      }
      return { ...service, image: alias.slice(0, alias.lastIndexOf('@')) };
    });
  }

  function switchRelease(target: HostingTarget, plan: InfraPlan, previous: MarketplaceReleasePin,
    bindingVariables: Readonly<Record<string, string[]>> = {},
    promotion?: { staged: MarketplaceReleasePin; stagedBindingVariables: Readonly<Record<string, string[]>> } & ReviewedPromotion,
    recovery?: StagingCommand['recovery'], readOnly?: StagingCommand['readOnly']) {
    const artifact = target.artifact;
    const services = plan.environments.find(({ name }) => name === previous.environment)?.services;
    if (target.teamId !== team || target.provider !== 'railway' || plan.instanceId !== target.id ||
        plan.teamId !== team || plan.provider !== target.provider || !artifact || !services?.length ||
        (promotion ? previous.environment !== 'production' : previous.environment !== 'staging')) {
      throw new Error('The release does not match the authorized instance and environment.');
    }
    return perform(target, async (driver, credentials) => {
      const reviewedStage = Boolean(target.workspaceId && !promotion && !recovery);
      if (!recovery) await requireBoundVolumes(driver, target, promotion?.reviewedStagingPlan ? [plan, promotion.reviewedStagingPlan] : [plan]);
      const reviewedRecovery = recovery && target.workspaceId;
      const retained = await sources.retained(artifact, reviewedStage || reviewedRecovery ||
        promotion?.reviewedStagingPlan && promotion.readOnly !== 'verify' ? true : undefined);
      if (!retained) throw new MarketplaceRecoveryBlocked('recovery-image-unavailable');
      const aliases = aliasServices(artifact, retained, services);
      if (!promotion?.readOnly && !readOnly && !reviewedRecovery) await authorize(artifact, retained, aliases.map(({ image, digest }) => image + '@' + digest), credentials);
      if (promotion) {
        const { staged, stagedBindingVariables, reviewedStagingPlan, readOnly } = promotion;
        const stagingPlan = reviewedStagingPlan ?? plan;
        const staging = stagingPlan.environments.find(({ name }) => name === 'staging')?.services;
        if (!staging || stagingPlan.instanceId !== target.id || stagingPlan.teamId !== team || stagingPlan.provider !== target.provider ||
            (reviewedStagingPlan && (!target.workspaceId || plan.environments.length !== 1 || stagingPlan.environments.length !== 1)) ||
            stagingPlan.planHash !== staged.planHash || artifact.receiptId !== staged.receiptId ||
            artifact.selection.descriptorDigest !== staged.release.descriptorDigest) throw new Error('The staged evidence does not match the acquired release.');
        return driver.switchProductionImages(target.id, previous, aliases, staged, aliasServices(artifact, retained, staging), bindingVariables,
          stagedBindingVariables, { strictPrevious: Boolean(reviewedStagingPlan), ...(readOnly ? { readOnly } : {}) });
      }
      if (recovery && reviewedRecovery) {
        const { checkpoint, probe } = recovery;
        if (!checkpoint.data || checkpoint.data.schema !== probe.previousSchema || probe.schema === probe.previousSchema ||
            checkpoint.pin.receiptId !== previous.receiptId || checkpoint.pin.planHash !== previous.planHash ||
            checkpoint.pin.projectId !== previous.projectId || checkpoint.target.projectId !== previous.projectId ||
            checkpoint.pin.release.descriptorDigest !== previous.release.descriptorDigest ||
            checkpoint.backup.expiresAt && Date.parse(checkpoint.backup.expiresAt) <= Date.now()) {
          throw new MarketplaceRecoveryBlocked('recovery-placement-changed');
        }
        const verifyVolume = async () => {
          const volume = await driver.verifyRestoreVolume(target.id, checkpoint, checkpoint.target.volumeInstanceId, true);
          if (volume !== previous.recovery?.volumeInstanceId || previous.recovery.checkpointId !== checkpoint.id) {
            throw new MarketplaceRecoveryBlocked('recovery-backup-unavailable');
          }
        };
        await verifyVolume();
        if (!readOnly) await authorize(artifact, retained, aliases.map(({ image, digest }) => image + '@' + digest), credentials);
        const snapshot = await (readOnly ? driver.verifyRecoveredImages(target.id, previous, aliases, bindingVariables)
          : driver.switchRecoveredImages(target.id, previous, aliases, bindingVariables, { beforeWrite: verifyVolume }));
        if ((await driver.readStagingRecoveryProbe(snapshot, probe)).recordDigest !== checkpoint.data.recordDigest) {
          throw new MarketplaceRecoveryBlocked('recovery-data-mismatch');
        }
        await verifyVolume();
        return snapshot;
      }
      if (recovery && (!previous.recovery || previous.recovery.checkpointId !== recovery.checkpoint.id ||
          previous.recovery.volumeInstanceId !== await driver.verifyRestoreVolume(target.id, recovery.checkpoint))) {
        throw new MarketplaceRecoveryBlocked('recovery-backup-unavailable');
      }
      const snapshot = await driver.switchBoundStagingImages(target.id, previous, aliases, bindingVariables, reviewedStage);
      if (recovery && (await driver.readStagingRecoveryProbe(snapshot, recovery.probe)).recordDigest !== recovery.checkpoint.data?.recordDigest) {
        throw new MarketplaceRecoveryBlocked('recovery-data-mismatch');
      }
      return snapshot;
    });
  }

  return {
    appDomains({ target, ...input }) {
      if (target.teamId !== team || target.provider !== 'railway') return Promise.resolve(undefined);
      return perform(target, (driver) => driver.appDomains(target.id, input));
    },
    appSecretConfiguration({ target, environment, planHash, projectId }, secrets, value) {
      if (target.teamId !== team || target.provider !== 'railway') return Promise.resolve(undefined);
      return perform(target, (driver) => driver.appSecretConfiguration({
        instanceId: target.id, environment, planHash, secrets, ...(projectId ? { projectId } : {}),
        ...(value !== undefined ? { value } : {}),
      }));
    },
    describe, validatePlan: planIssues, applyPlan: refuse, readState: refuse, deleteInstance: refuse, redeploy: refuse,
    async redeployReviewed(command, renewDependencies) {
      const { target, environment, service, previous, checkOnly, configuration, dependencyRenewal, resize } = command;
      if (target.teamId !== team || target.provider !== 'railway' || target.build && target.artifact ||
        target.build && target.build.environment !== environment &&
        !(target.build.environment === 'staging' && environment === 'production')) return 'stale';
      if (configuration && (!service || configuration.value.includes('${') ||
        inventoryValueLooksSensitive(configuration.name, configuration.value))) return 'stale';
      if (dependencyRenewal) {
        if (!renewDependencies) return 'stale';
        return perform<ReviewedRedeployResult>(target, (driver, credentials) =>
          renewDependencies(driver, { ...command, dependencyRenewal }, (pins, check) =>
            authorizeReviewedImages(sources, target, pins, credentials, check)), undefined, Boolean(sources.upstream)).catch(() => 'pending');
      }
      const selected = previous.filter((row) => !service || row.service === service);
      if (!selected.length || new Set(previous.map((row) => row.service)).size !== previous.length) return 'stale';
      return perform<ReviewedRedeployResult>(target, async (driver, credentials) => {
        const reviewedProject = configuration?.projectId ?? resize?.projectId;
        const state = reviewedProject && await driver.readState(target.id);
        if (reviewedProject && (!state || state.projectExternalId !== reviewedProject)) return 'stale';
        const snapshot = state ? state.services : await observed(driver, target);
        const entries = (reviewedProject ? previous : selected).map((row) => {
          const actual = snapshot.find(({ name, environment: current }) => current === environment && name === physicalServiceName(row.service, environment));
          return actual && actual.deploymentId === row.deploymentId && actual.deployedDigest === row.digest &&
            actual.image.endsWith('@' + row.digest) ? { ...row, image: actual.image } : undefined;
        });
        if (entries.some((entry) => entry === undefined)) return 'stale';
        const pins = entries.filter((entry) => entry !== undefined).filter((entry) => !service || entry.service === service);
        const access = await authorizeReviewedImages(sources, target, pins, credentials, checkOnly);
        if (access !== 'ready') return access;
        if (checkOnly) {
          if (!resize || !service) return 'ready';
          const limits = await driver.reviewedServiceMemory({ instanceId: target.id, environment, projectId: resize.projectId, service });
          return limits?.cpu === resize.cpu && matchesRailwayMemoryLimit(limits.memoryBytes, resize.previousMemoryMiB)
            ? 'ready' : 'stale';
        }
        const r2 = resize ? undefined : target.appIntegrations?.r2;
        const attachedInputs: { name: string; value: string }[] = [];
        if (r2) {
          if (!pins.some(pin => pin.service === r2.service)) return 'stale';
          for (const name of Object.keys(r2Input)) {
            const value = await sources.appSecret?.(target.id, { environment, service: r2.service, name });
            if (!value) return 'stale';
            attachedInputs.push({ name, value });
          }
        }
        for (const pin of pins) {
          const result = await driver.redeploy({ instanceId: target.id, environment, service: pin.service }, pin.image, pin.deploymentId,
            configuration, pin.service === r2?.service ? attachedInputs : undefined, resize);
          if (!result.verified) return 'uncertain';
          if (configuration || resize) return result.configurationDeploymentId
            ? { configurationDeploymentId: result.configurationDeploymentId } : 'uncertain';
        }
        return 'submitted';
      }, undefined, Boolean(sources.upstream)).catch(() => 'uncertain');
    },
    switchStagingRelease(target, plan, previous, variables, recovery, readOnly) {
      return switchRelease(target, plan, previous, variables, undefined, recovery, readOnly);
    },
    promoteRelease(target, plan, previous, staged, bindingVariables, stagedBindingVariables, review) {
      return switchRelease(target, plan, previous, bindingVariables, { staged, stagedBindingVariables, ...review });
    },
    rollbackImages: railwayImageRollback(team, { perform, sources, requireBoundVolumes, aliasServices, authorize }),
    backups: privateAppBackups(team, sources, perform),
    retainedLifecycle: privateRetainedLifecycle(team, sources, perform),
    async stageBuild({ target, plan, previous, readOnly }) {
      if (previous.environment !== 'staging' || !usesStagingBuild(target, plan, 'staging')) throw new ReleaseSwitchBlocked('staging-changed');
      return withBuildImages(target, readOnly, [plan], (driver) => driver.switchStagingBuildImages(target.id, previous, plan.environments[0]!.services, readOnly));
    },
    async promoteBuild({ target, plan, previous, staged, reviewedStagingPlan, readOnly }) {
      if (reviewedStagingPlan.planHash !== staged.planHash || !usesStagingBuild(target, plan, 'production') ||
        !usesStagingBuild(target, reviewedStagingPlan, 'staging')) throw new ReleaseSwitchBlocked('staging-changed');
      return withBuildImages(target, readOnly, [plan, reviewedStagingPlan], (driver) => driver.switchProductionImages(target.id, previous, plan.environments[0]!.services, staged,
        reviewedStagingPlan.environments[0]!.services, {}, {}, { strictPrevious: true, reuseUnchanged: true, ...(readOnly ? { readOnly } : {}) }));
    },
    async verifyVolumes({ target, environment, selections }) {
      if (target.teamId !== team || target.provider !== 'railway' || !target.workspaceId) return false;
      try { return await (await provider(target)).verifyExistingVolumes(target.id, environment, selections); }
      catch { return false; }
    },
    async listVolumes({ target, environment, mounts }) {
      if (target.teamId !== team || target.provider !== 'railway' || !target.workspaceId) return;
      return (await provider(target)).listExistingVolumes(target.id, environment, mounts);
    },
    observeSettled(target) {
      if (target.teamId !== team || target.provider !== 'railway') throw new Error('The observation target is outside this spoke.');
      return perform(target, (driver) => driver.readState(target.id));
    },
    readRecoveryInventory(target, plan, pin, retainedImages, probe) {
      const artifact = target.artifact;
      const stage = plan.environments.find(({ name }) => name === 'staging');
      const database = stage?.databases[0];
      if (target.teamId !== team || target.provider !== 'railway' || target.id !== plan.instanceId ||
          plan.teamId !== team || plan.provider !== target.provider || pin.environment !== 'staging' ||
          plan.planHash !== pin.planHash || !artifact || artifact.receiptId !== pin.receiptId ||
          artifact.selection.descriptorDigest !== pin.release.descriptorDigest || !stage ||
          stage.services.length !== pin.services.length) {
        throw new MarketplaceRecoveryBlocked('recovery-placement-changed');
      }
      if (!database || stage.databases.length !== 1 || database.kind !== 'postgres' || stage.buckets.length || stage.volumes?.length ||
          !stage.services.some(({ references }) => references?.some((reference) => reference.database === database.name))) {
        throw new MarketplaceRecoveryBlocked('recovery-storage-unsupported');
      }
      return perform(target, async (driver) => {
        const retained = await retainedImages(artifact).catch(() => undefined);
        const images = new Map<string, string>();
        for (const service of stage.services) {
          const published = service.image + '@' + service.digest;
          const image = retained?.get(published);
          if (!artifact.images.includes(published) || !image?.endsWith('@' + service.digest) ||
              !pin.services.some(({ name, digest }) => name === service.name && digest === service.digest)) {
            throw new MarketplaceRecoveryBlocked('recovery-image-unavailable');
          }
          images.set(service.name, image);
        }
        const inventory = await driver.readStagingRecoveryInventory(target.id, pin, database.name, images);
        if (!probe) return inventory;
        const snapshot = await driver.readState(target.id);
        if (snapshot.projectExternalId !== pin.projectId || !pin.services.every(({ name, digest, deploymentId }) =>
          snapshot.services.some((service) => service.environment === 'staging' && service.name === physicalServiceName(name, 'staging') &&
            service.status === 'live' && service.deploymentId === deploymentId && service.deployedDigest === digest))) {
          throw new MarketplaceRecoveryBlocked('recovery-placement-changed');
        }
        return { ...inventory, data: await driver.readStagingRecoveryProbe(snapshot, probe) };
      });
    },
    restoreRecovery: privateAppRestore(team, { perform, sources, aliasServices, authorize }),
    async configureIdentity(target, environment, callback, variables) {
      return withIdentityDeployment(target, environment, callback, typeof variables !== 'string', (driver, input) =>
        driver.configureIdentityClient({ ...input,
          ...(variables === 'check' ? { checkOnly: true } : variables === 'verify' ? { verifyOnly: true } : variables ? { variables } : {}) }));
    },
    async observeIdentity(target, environment, callback, requiredInputs) {
      return withIdentityDeployment(target, environment, callback, false, (driver, input) => requiredInputs
        ? driver.observeProvisionedIdentityClient(input, requiredInputs) : driver.observeIdentityClient(input));
    },
    async configureIdentitySuccessor(target, environment, callback, placement) {
      return withIdentityDeployment(target, environment, callback, 'variables' in placement, (driver, input) =>
        driver.configureIdentitySuccessor({ ...input, ...(placement.mode === 'activate'
          ? { activate: true, variables: placement.variables, expectedDeploymentId: placement.expectedDeploymentId } : placement.mode === 'place'
          ? { variables: placement.variables, expectedDeploymentId: placement.expectedDeploymentId }
          : placement.mode === 'inspect' ? { checkOnly: true } : { verifyOnly: true }) }));
    },
    async applyDependencyPlan(target, plan, prepare) {
      const bound = this.bindInstance?.(target);
      if (!bound || !target.workspaceId || plan.instanceId !== target.id || plan.teamId !== team ||
          plan.provider !== 'railway') throw new Error('Dependency placement requires an authorized Railway environment.');
      await provider(target);
      const prepared = await prepare();
      const result = await dependencyContext.run({ appId: target.id, prepared }, () => bound.applyPlan(prepared.plan));
      if (result.verified && !result.failures.length) await prepared.complete();
      return result;
    },
    bindInstance(target) {
      if (target.provider !== 'railway' || target.teamId !== team || target.artifact && target.build) return undefined;
      return {
        describe, validatePlan: planIssues,
        async applyPlan(plan) {
          if (plan.instanceId !== target.id || plan.teamId !== target.teamId || plan.provider !== target.provider) {
            return Promise.reject(new Error('Plan did not match the authorized instance'));
          }
          const scoped = dependencyContext.getStore();
          const omitted = scoped?.appId === target.id ? scoped.prepared.omittedImages : new Set<string>();
          if (target.artifact) {
            const planned = new Set(plan.environments.flatMap(({ services }) => services.map(({ image, digest }) => `${image}@${digest}`)));
            const expected = target.artifact.images.filter(image => !omitted.has(image));
            if (planned.size !== expected.length || expected.some((image) => !planned.has(image)) || [...omitted].some(image => !target.artifact!.images.includes(image))) {
              return Promise.reject(new Error('The plan images do not match this acquisition'));
            }
          }
          const build = target.build;
          if (build && (!sources.built || !buildImagesMatchPlan(plan, build.environment,
            build.images.filter(image => !omitted.has(buildImageName(image) + '@' + image.digest))))) {
            return Promise.reject(new Error('The approved plan must use the verified build images in the selected environment'));
          }
          const directImages = !target.artifact && plan.environments.flatMap(({ services }) => services.map(({ image, digest }) => `${image}@${digest}`));
          const upstream = directImages ? await sources.upstream?.forImages(directImages) : undefined;
          const evidence = privateRailwayApplyEvidence(transport);
          return perform(target, async (driver, credentials) => {
            async function applyDirect() {
              evidence.enter('provider-apply');
              const applied = await driver.applyPlan(plan);
              if (applied.verified && upstream?.size) {
                evidence.enter('provider-verification');
                const actual = await observed(driver, target);
                const verified = new Map(Array.from(upstream).filter(([image]) => actual.some((service) =>
                  service.status === 'live' && service.image === image && image.endsWith('@' + service.deployedDigest))));
                if (verified.size) await sources.upstream?.confirmPull(verified).catch(() => undefined);
              }
              return applied;
            }
            if (build) {
              evidence.enter('registry-grant');
              const credential = await sources.built!(target);
              for (const image of build.images) credentials.set(buildImageName(image) + '@' + image.digest, credential);
              return applyDirect();
            }
            const artifact = target.artifact;
            if (!artifact) return applyDirect();
            evidence.enter('retained-release');
            const retained = await sources.retained(artifact, true).catch(() => null);
            if (retained === null || (!retained && target.workspaceId)) {
              return { instanceId: plan.instanceId, planHash: plan.planHash, verified: false,
                services: [], domains: [], noop: true,
                failures: [{ step: 'retained-release', code: 'retained-image-unavailable',
                  message: 'Restore access to the pinned image in the private registry, then retry.' }] };
            }
            evidence.enter('provider-read');
            const services = await observed(driver, target);
            const environments = plan.environments.map((environment) => ({
              ...environment,
              services: environment.services.map((service) => {
                const published = service.image + '@' + service.digest;
                const alias = retained?.images.get(published);
                const name = physicalServiceName(service.name, environment.name);
                const existing = services.find((entry) => entry.environment === environment.name && entry.name === name)
                  ?? services.find((entry) => entry.environment === environment.name && entry.name === service.name);
                const source = isPreparedRailwayService(existing) ? undefined : existing?.image;
                if (source && source !== published && source !== alias) {
                  throw new Error('The existing service source did not match this acquired release');
                }
                return alias && (!source || source === alias)
                  ? { ...service, image: alias.slice(0, alias.lastIndexOf('@')) } : service;
              }),
            }));
            evidence.enter('registry-grant');
            await authorize(artifact, retained, environments.flatMap(({ services }) => services.map(({ image, digest }) => image + '@' + digest)), credentials);
            evidence.enter('provider-apply');
            const applied = await driver.applyPlan({ ...plan, environments });
            if (!retained || (!applied.verified && !applied.failures.some(({ code }) => code === 'workload-image-drift'))) return applied;
            evidence.enter('provider-verification');
            const actual = await observed(driver, target);
            const retainedPins = new Set(retained.images.values());
            for (const environment of environments) {
              for (const service of environment.services) {
                const image = service.image + '@' + service.digest;
                if (!retainedPins.has(image)) continue;
                const name = physicalServiceName(service.name, environment.name);
                if (!actual.some((entry) => entry.name === name && entry.environment === environment.name &&
                    entry.image === image && entry.deployedDigest === service.digest && entry.status === 'live')) {
                  return { ...applied, verified: false, services: actual,
                    failures: [...applied.failures.filter(({ code }) => code !== 'workload-image-drift'),
                      { step: `services.${name}`, code: 'retained-image-unverified',
                      message: 'Railway did not confirm the retained image digest. Check the spoke registry and retry.' }] };
                }
              }
            }
            return applied;
          }, upstream, false, evidence.transport).catch(() => {
            evidence.report();
            if (evidence.readinessPathRejected()) {
              return { instanceId: plan.instanceId, planHash: plan.planHash, verified: false, noop: false, services: [], domains: [],
                failures: [{ step: 'healthPath', code: 'readiness-path-rejected',
                  message: 'Railway rejected the HTTP readiness path. Edit the path in Configuration, then review the deployment again.' }] };
            }
            throw new Error('Railway could not apply the plan.');
          });
        },
        async readState(id) { return (await provider(target)).readDeploymentState(id); },
        deleteInstance(id: string, options: DeleteOptions = { data: 'wipe' }) { return perform(target, (driver) => driver.deleteInstance(id, options)); },
        redeploy(input) {
          if (input.instanceId !== target.id) return Promise.reject(new Error('Hosting instance did not match the bound target'));
          return perform(target, async (driver, credentials) => {
            const artifact = target.artifact;
            if (artifact) {
              const retained = await sources.retained(artifact);
              const services = retained ? await observed(driver, target) : [];
              const selected = services.filter(({ environment, name }) => environment === input.environment &&
                (!input.service || name === physicalServiceName(input.service, environment)));
              await authorize(artifact, retained, selected.length ? selected.map(({ image }) => image) : artifact.images, credentials);
            }
            return driver.redeploy(input);
          });
        },
      };
    },
  };
}
