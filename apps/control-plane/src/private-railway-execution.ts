import { CONTRACT_VERSION, KEEP_DATA_FEATURE, HostingProjectNotFound, HttpRailwayTransport, MarketplaceRecoveryBlocked, RailwayInfraProvider,
  ReleaseSwitchBlocked, existingVolumeSelections, physicalServiceName,
  planIssues, type CustomerHostingCommand, type DeleteOptions, type HostingTarget, type InfraPlan, type InfraProvider,
  type ImageRollbackResult, type ReviewedImageRollback, type MarketplaceRecoveryDeclaration, type MarketplaceReleasePin, type RailwayProviderOptions, type ServicePlan, type StateSnapshot } from '@platfolio/contracts';
import type { HostingPlugin } from '@platfolio/kernel';
import { railwayImageRollback } from './reviewed-image-rollback.ts';
import { privateAppBackups } from './private-app-backups.ts';
import type { IdentityClientRequest } from '../../../packages/contracts/src/shared-identity-execution.ts';
import { buildImageName, buildImagesMatchPlan } from '../../../packages/contracts/src/spoke-registry-key.ts';
import type { AppDomainTarget, AppSecretTarget, ReviewedRedeploy, ReviewedRedeployResult } from '../../../packages/contracts/src/customer-hosting-commands.ts';

type WorkspaceGrant = { token: string; workspaceId: string; projectId?: string };
type Artifact = NonNullable<HostingTarget['artifact']>;
export type RegistryCredential = { username: string; password: string };
export type RetainedSource = { images: ReadonlyMap<string, string>; credential(): Promise<RegistryCredential> };
export type ReleaseSources = {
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
type RestoreCommand = Extract<CustomerHostingCommand, { action: 'hosting-recovery-apply' }>['body'];

export function runPrivateImageChange(hosting: ReturnType<typeof privateRailwayExecution>,
  command: Extract<CustomerHostingCommand, { action: 'hosting-promote-release' | 'hosting-promote-build' | 'hosting-stage-build' | 'hosting-rollback-images' }>) {
  if (command.action === 'hosting-rollback-images') return hosting.rollbackImages(command.body);
  if (command.action === 'hosting-stage-build') return hosting.stageBuild(command.body);
  if (command.action === 'hosting-promote-build') return hosting.promoteBuild(command.body);
  const { target, plan, previous, staged, bindingVariables, stagedBindingVariables, ...review } = command.body;
  return hosting.promoteRelease(target, plan, previous, staged, bindingVariables, stagedBindingVariables, review);
}

export function privateRailwayExecution(team: string, readGrant: () => Promise<WorkspaceGrant>,
  sources: ReleaseSources, transport: NonNullable<RailwayProviderOptions['transport']> = new HttpRailwayTransport()): HostingPlugin & {
    appDomains(input: AppDomainTarget): ReturnType<RailwayInfraProvider['appDomains']>;
    appSecretConfiguration(input: AppSecretTarget, secrets: readonly { name: string; services: readonly string[] }[],
      value?: string): ReturnType<RailwayInfraProvider['appSecretConfiguration']>;
    configureIdentity(target: NonNullable<IdentityClientRequest['railway']>, environment: string, callback: string, variables?: Readonly<Record<string, string>> | 'check'): Promise<void>;
    switchStagingRelease(target: HostingTarget, plan: InfraPlan, previous: MarketplaceReleasePin,
      bindingVariables?: Readonly<Record<string, string[]>>, recovery?: StagingCommand['recovery']): ReturnType<RailwayInfraProvider['switchStagingImages']>;
    promoteRelease(target: HostingTarget, plan: InfraPlan, previous: MarketplaceReleasePin, staged: MarketplaceReleasePin,
      bindingVariables: Readonly<Record<string, string[]>>, stagedBindingVariables: Readonly<Record<string, string[]>>,
      review?: ReviewedPromotion): ReturnType<RailwayInfraProvider['switchProductionImages']>;
    stageBuild(command: BuildStaging): ReturnType<RailwayInfraProvider['switchStagingBuildImages']>;
    promoteBuild(command: BuildPromotion): ReturnType<RailwayInfraProvider['switchProductionImages']>;
    rollbackImages(command: ReviewedImageRollback): Promise<ImageRollbackResult>;
    backups: ReturnType<typeof privateAppBackups>;
    verifyVolumes(command: VolumeCheck): Promise<boolean>;
    listVolumes(command: VolumeChoices): ReturnType<RailwayInfraProvider['listExistingVolumes']>;
    observeSettled(target: HostingTarget): ReturnType<RailwayInfraProvider['readState']>;
    redeployReviewed(command: ReviewedRedeploy): Promise<ReviewedRedeployResult>;
    readRecoveryInventory(target: HostingTarget, plan: InfraPlan, pin: MarketplaceReleasePin,
      retainedImages: (artifact: Artifact) => Promise<ReadonlyMap<string, string> | undefined>,
      probe?: MarketplaceRecoveryDeclaration): ReturnType<RailwayInfraProvider['readStagingRecoveryInventory']>;
    restoreRecovery(command: RestoreCommand, verifyRetained: (artifact: Artifact) => Promise<boolean>): Promise<{
      volumeInstanceId: string; snapshot?: Awaited<ReturnType<RailwayInfraProvider['readState']>>;
    }>;
  } {
  const operations = new Set<string>();
  const describe: InfraProvider['describe'] = () => ({
    provider: 'railway', contract: CONTRACT_VERSION,
    operations: ['describe', 'validatePlan', 'applyPlan', 'readState', 'deleteInstance', 'redeploy'],
    features: [KEEP_DATA_FEATURE, 'volumes'],
  });
  const refuse = async (): Promise<never> => { throw new Error('The hosting plugin requires an authorized instance'); };

  async function provider(target: HostingTarget, credentials?: Map<string, RegistryCredential>): Promise<RailwayInfraProvider> {
    const grant = await readGrant().catch(() => { throw new Error('The connected workspace grant is unavailable.'); });
    if (grant.projectId) throw new Error('Connect a workspace grant to manage this instance');
    if (target.workspaceId && target.workspaceId !== grant.workspaceId) throw new Error('The approved workspace changed.');
    const credential = { kind: 'workspace' as const, token: grant.token };
    return new RailwayInfraProvider({
      transport, workspaceId: grant.workspaceId,
      credentials: { workspace: async () => credential, forEnvironment: async () => credential },
      project: { instanceId: target.id, name: target.name },
      deployAfterResources: Boolean(target.artifact || target.build),
      ...(credentials ? { registryCredentials: (image: string) => credentials.get(image) } : {}),
      deployTimeoutMs: 600_000,
    });
  }

  async function perform<T>(target: HostingTarget, operation: (driver: RailwayInfraProvider, credentials: Map<string, RegistryCredential>) => Promise<T>,
    credentials = new Map<string, RegistryCredential>(), upstreamRedeploy = false): Promise<T> {
    if (operations.has(target.id)) throw new Error('A hosting operation is already in progress');
    operations.add(target.id);
    try {
      return await operation(await provider(target, target.artifact || target.build || credentials.size || upstreamRedeploy ? credentials : undefined), credentials);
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
    recovery?: StagingCommand['recovery']) {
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
      const retained = await sources.retained(artifact, reviewedStage || promotion?.reviewedStagingPlan && promotion.readOnly !== 'verify' ? true : undefined);
      if (!retained) throw new MarketplaceRecoveryBlocked('recovery-image-unavailable');
      const aliases = aliasServices(artifact, retained, services);
      if (!promotion?.readOnly) await authorize(artifact, retained, aliases.map(({ image, digest }) => image + '@' + digest), credentials);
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
      if (recovery && (!previous.recovery || previous.recovery.checkpointId !== recovery.checkpoint.id ||
          previous.recovery.volumeInstanceId !== await driver.verifyStagingRestoreVolume(target.id, recovery.checkpoint))) {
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
    async redeployReviewed({ target, environment, service, previous, checkOnly }) {
      if (target.teamId !== team || target.provider !== 'railway' || target.build && target.artifact ||
        target.build && target.build.environment !== environment &&
        !(target.build.environment === 'staging' && environment === 'production')) return 'stale';
      const selected = previous.filter((row) => !service || row.service === service);
      if (!selected.length || new Set(previous.map((row) => row.service)).size !== previous.length) return 'stale';
      return perform<ReviewedRedeployResult>(target, async (driver, credentials) => {
        const snapshot = await observed(driver, target);
        const entries = selected.map((row) => {
          const actual = snapshot.find(({ name, environment: current }) => current === environment && name === physicalServiceName(row.service, environment));
          return actual && actual.deploymentId === row.deploymentId && actual.deployedDigest === row.digest &&
            actual.image.endsWith('@' + row.digest) ? { ...row, image: actual.image } : undefined;
        });
        if (entries.some((entry) => entry === undefined)) return 'stale';
        const pins = entries.filter((entry) => entry !== undefined);
        try {
          if (!target.artifact && sources.upstream) {
            const upstream = await sources.upstream.forImages(pins.map(({ image }) => image));
            for (const [image, credential] of upstream) credentials.set(image, credential);
          }
          if (target.build) {
            const built = new Map(target.build.images.map((image) => [image.service, buildImageName(image) + '@' + image.digest]));
            if (!sources.built || target.build.images.some((image) =>
              pins.some((pin) => pin.service === image.service && built.get(pin.service) !== pin.image))) return 'stale';
            if (checkOnly) {
              if (!sources.verifyBuild) return 'registry';
              await sources.verifyBuild(target);
            } else {
              const credential = await sources.built(target);
              for (const { service: name, image } of pins) if (built.get(name) === image) credentials.set(image, credential);
            }
          }
          if (target.artifact) {
            const upstream = pins.filter(({ image }) => target.artifact!.images.includes(image));
            const local = pins.filter(({ image }) => !target.artifact!.images.includes(image));
            if (local.length) {
              const retained = await sources.retained(target.artifact, true);
              if (!retained) return 'registry';
              const available = new Set(retained.images.values());
              if (local.some(({ image }) => !available.has(image))) return 'stale';
              if (!checkOnly) {
                const credential = await retained.credential();
                for (const { image } of local) credentials.set(image, credential);
              }
            }
            if (upstream.length) {
              const credential = await sources.published(target.artifact, true);
              for (const { image } of upstream) credentials.set(image, credential);
            }
          }
        } catch { return 'registry'; }
        if (checkOnly) return 'ready';
        for (const pin of pins) {
          const result = await driver.redeploy({ instanceId: target.id, environment, service: pin.service }, pin.image, pin.deploymentId);
          if (!result.verified) return 'uncertain';
        }
        return 'submitted';
      }, undefined, Boolean(sources.upstream)).catch(() => 'uncertain');
    },
    switchStagingRelease(target, plan, previous, variables, recovery) {
      return switchRelease(target, plan, previous, variables, undefined, recovery);
    },
    promoteRelease(target, plan, previous, staged, bindingVariables, stagedBindingVariables, review) {
      return switchRelease(target, plan, previous, bindingVariables, { staged, stagedBindingVariables, ...review });
    },
    rollbackImages: railwayImageRollback(team, { perform, sources, requireBoundVolumes, aliasServices, authorize }),
    backups: privateAppBackups(team, sources, perform),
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
    restoreRecovery({ target, plan, previous, checkpoint, probe, bindingVariables, sourceVolumeInstanceId, reviewStep, replacementVolumeId }, verifyRetained) {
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
          await driver.switchRecoveredStagingImages(target.id, previous, aliases, bindingVariables, true);
          return { volumeInstanceId };
        }
        if (reviewStep === 'apply' && volumeInstanceId !== replacementVolumeId) {
          throw new MarketplaceRecoveryBlocked('recovery-backup-unavailable');
        }
        await authorize(artifact, retained, aliases.map(({ image, digest }) => image + '@' + digest), credentials);
        const snapshot = await driver.switchRecoveredStagingImages(target.id, previous, aliases, bindingVariables);
        const observed = await driver.readStagingRecoveryProbe(snapshot, probe);
        if (observed.recordDigest !== data.recordDigest ||
            volumeInstanceId !== await driver.verifyStagingRestoreVolume(target.id, checkpoint, sourceVolumeInstanceId, Boolean(reviewStep))) {
          throw new MarketplaceRecoveryBlocked('recovery-data-mismatch');
        }
        return { volumeInstanceId, snapshot };
      });
    },
    async configureIdentity(target, environment, callback, variables) {
      if (target.teamId !== team || !target.artifact.images.includes(target.image)) throw new Error('Invalid hosting scope');
      await perform(target, async (driver, credentials) => {
        const retained = await sources.retained(target.artifact);
        const alias = retained?.images.get(target.image);
        const services = alias ? await observed(driver, target) : [];
        const web = services.find((service) => service.environment === environment && service.name === physicalServiceName('web', environment));
        const image = alias && web?.image === alias ? alias : target.image;
        if (variables !== 'check') await authorize(target.artifact, retained, [image], credentials);
        await driver.configureIdentityClient({ instanceId: target.id, environment, image, planHash: target.planHash, callback,
          ...(variables === 'check' ? { checkOnly: true } : variables ? { variables } : {}) });
      });
    },
    bindInstance(target) {
      if (target.provider !== 'railway' || target.teamId !== team || target.artifact && target.build) return undefined;
      return {
        describe, validatePlan: planIssues,
        async applyPlan(plan) {
          if (plan.instanceId !== target.id || plan.teamId !== target.teamId || plan.provider !== target.provider) {
            return Promise.reject(new Error('Plan did not match the authorized instance'));
          }
          if (target.artifact) {
            const planned = new Set(plan.environments.flatMap(({ services }) => services.map(({ image, digest }) => `${image}@${digest}`)));
            if (planned.size !== target.artifact.images.length || target.artifact.images.some((image) => !planned.has(image))) {
              return Promise.reject(new Error('The plan images do not match this acquisition'));
            }
          }
          const build = target.build;
          if (build && (!sources.built || !buildImagesMatchPlan(plan, build.environment, build.images))) {
            return Promise.reject(new Error('The approved plan must use the verified build images in the selected environment'));
          }
          const directImages = !target.artifact && plan.environments.flatMap(({ services }) => services.map(({ image, digest }) => `${image}@${digest}`));
          const upstream = directImages ? await sources.upstream?.forImages(directImages) : undefined;
          return perform(target, async (driver, credentials) => {
            async function applyDirect() {
              const applied = await driver.applyPlan(plan);
              if (applied.verified && upstream?.size) {
                const actual = await observed(driver, target);
                const verified = new Map(Array.from(upstream).filter(([image]) => actual.some((service) =>
                  service.status === 'live' && service.image === image && image.endsWith('@' + service.deployedDigest))));
                if (verified.size) await sources.upstream?.confirmPull(verified).catch(() => undefined);
              }
              return applied;
            }
            if (build) {
              const credential = await sources.built!(target);
              for (const image of build.images) credentials.set(buildImageName(image) + '@' + image.digest, credential);
              return applyDirect();
            }
            const artifact = target.artifact;
            if (!artifact) return applyDirect();
            const retained = await sources.retained(artifact);
            const services = await observed(driver, target);
            const environments = plan.environments.map((environment) => ({
              ...environment,
              services: environment.services.map((service) => {
                const published = service.image + '@' + service.digest;
                const alias = retained?.images.get(published);
                const name = physicalServiceName(service.name, environment.name);
                const existing = services.find((entry) => entry.environment === environment.name && entry.name === name)
                  ?? services.find((entry) => entry.environment === environment.name && entry.name === service.name);
                if (existing?.image && existing.image !== published && existing.image !== alias) {
                  throw new Error('The existing service source did not match this acquired release');
                }
                return alias && (!existing?.image || existing.image === alias)
                  ? { ...service, image: alias.slice(0, alias.lastIndexOf('@')) } : service;
              }),
            }));
            await authorize(artifact, retained, environments.flatMap(({ services }) => services.map(({ image, digest }) => image + '@' + digest)), credentials);
            const applied = await driver.applyPlan({ ...plan, environments });
            if (!applied.verified || !retained) return applied;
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
                    failures: [...applied.failures, { step: `services.${name}`, code: 'retained-image-unverified',
                      message: 'Railway did not confirm the retained image digest. Check the spoke registry and retry.' }] };
                }
              }
            }
            return applied;
          }, upstream).catch(() => {
            console.warn('Private hosting Railway apply failed.');
            throw new Error('Railway could not apply the plan.');
          });
        },
        async readState(id) { return (await provider(target)).readState(id); },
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
