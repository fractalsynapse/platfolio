import { appBucketInputs, isR2Input, type AppIntegrationEvidence } from '../../contracts/src/app-provider-integrations.ts';
import type { AppEnvironmentDraft } from '../../contracts/src/app-environment.ts';
import type { HostingTarget, ReviewedMemoryResize } from '../../contracts/src/customer-hosting-commands.ts';
import type { GeneratedDomainNamer } from '../../contracts/src/infra.ts';
import { fleetRegistryProfile } from '../../contracts/src/fleet-registry-pull.ts';
import { isDeepStrictEqual } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import { existingVolumeSelections, type ImageRollbackResult, type InfraPlan, type Issue, type RailwayRetainedPlacement, type ReviewedImageRollback, type Store } from '@platfolio/contracts';
import type { CheckVolumes } from './app-environments.ts';
import { appSourcePin, type AppDraftScope } from './app-drafts.ts';
import { acquiredDeployment } from './acquired-release.ts';
import { compileAcquiredPlan, compileHostingPlan, credentialProviderUpgrade, nameDeploymentDomains, optionalSecretUpgrade, sameDeploymentRecipe } from './hosting-plan.ts';
import type { DependencyCapabilities } from './deployment-dependencies.ts';
import type { DependencyPlacement } from '../../contracts/src/deployment-dependency-placement.ts';
import { workspaceEndpointDigest } from '../../kernel/src/deployment-dependencies.ts';
import { approvedDependencyRequest, previewLocalDependencyReview, type LocalDependencyReview, type LocalIdentityReadiness } from './dependency-request.ts';
import { appAccessKeyOutput } from '../../contracts/src/app-access-authority.ts';
import { reviewAppConfiguration } from './app-configuration-review.ts';
import { scopedBuildPin, verifiedBuildPin } from './verified-build.ts';
import { buildImageName, buildImagesMatchPlan } from '../../contracts/src/spoke-registry-key.ts';
import { rollbackCompatibility, rollbackDeployment } from './image-rollback.ts';
import { imageReleaseCandidate, type CheckRetainedRelease } from './stage-release-review.ts';
import { planStagingRelease, type ReviewReservation } from './staging-release-plan.ts';
import type { StagingRecovery } from './staging-schema-recovery.ts';
import { reviewAppRestore, type AppRestore, type CheckRestore } from './app-restore.ts';
import { retainedLifecycleAction, retainedLifecycleReviews, type InspectRetainedLifecycle } from './retained-lifecycle-review.ts';
import { switchEvidence } from './deployment-evidence.ts';
import { renewalServices } from './reviewed-redeploy.ts';
import type { RailwayEnvironmentRemoval } from '@platfolio/contracts';

type Plan = components['schemas']['Plan'];
type Connection = components['schemas']['Connection'];
type Intent = components['schemas']['LifecyclePlanInput'];
export type DeploymentAddress = AppDraftScope & { appId: string; environment: string };
type Address = DeploymentAddress;
export type ReviewStore = Pick<Store, 'getTeam' | 'getTeamMember' | 'findAppDraft' | 'listAppEnvironments' | 'workspaceReviewCompleted' |
  'readSpokeAcquisition' | 'listSpokeAcquisitions' | 'findVerifiedAppBuild' | 'readAppBuild' | 'findWorkspaceReviewByRequest' | 'reserveWorkspaceReview' |
  'latestAppDeployment' | 'readAppDeploymentEvidence' | 'listAppWork' | 'readAppDeployment' | 'appCheckpoints'> & Partial<Pick<Store, 'serviceRequests' | 'serviceDrafts' | 'hasAppRemovalFence'>>;
export type ReadConnection = (scope: AppDraftScope & { appId?: string }, connectionId?: string) => Promise<Connection | undefined>;

export type ReviewAppIntegrations = (target: HostingTarget, plan: InfraPlan, receiptId?: string) => Promise<{
  evidence?: AppIntegrationEvidence;
  placement?: Plan['serverFabricPlacement'];
  blocker?: Plan['blockers'][number];
}>;

export type DeploymentReview = {
  kind: 'deployment';
  plan: Plan;
  providerPlan?: InfraPlan;
  providerTarget?: string;
  dependencyPlacements?: DependencyPlacement[];
  localDependencyReviews?: LocalDependencyReview[];
  firstAdministrator?: string;
  appIntegrations?: AppIntegrationEvidence | undefined;
  buildId?: string;
  artifactReceiptId?: string;
  previousDeploymentId?: string;
  stagingDeploymentId?: string;
  rollbackTargetId?: string;
  rollbackProbe?: ReviewedImageRollback['probe'];
  rollbackWitness?: ImageRollbackResult['witness'];
  imageUpdate?: { previousRevision: number; previousPlanHash: string; provisionerService?: string; witness?: ImageRollbackResult['witness'] };
  restore?: AppRestore;
  stagingRecovery?: StagingRecovery;
  retainedPlacement?: RailwayRetainedPlacement;
  removal?: RailwayEnvironmentRemoval;
  unusedEnvironmentRemoval?: true;
  stagingMappingRevision?: string;
  redeployService?: string;
  renewDependencyId?: string;
  configurationWrite?: { projectId: string; name: string; value: string };
  memoryResize?: ReviewedMemoryResize;
  mappingRevision: string;
};

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function projection(plan: InfraPlan, change: 'create' | 'update' = 'create', readinessOverrides?: Set<string>): NonNullable<Plan['services']> {
  const target = plan.environments[0]!;
  return [
    ...target.services.map(({ name, digest, healthPath }) => {
      const visible = target.domains.some(({ service }) => service === name);
      return { service: name, kind: visible ? 'web' as const : 'worker' as const, change, public: visible, imageDigest: digest,
        ...(healthPath && readinessOverrides?.has(name) ? { healthPath } : {}) };
    }),
    ...target.databases.map(({ name }) => ({ service: name, kind: 'storage' as const, change: change === 'update' ? 'reuse' as const : 'create' as const })),
  ];
}

export function deploymentReviews(store: ReviewStore, siteOrigin: string, installationId: string, readConnection: ReadConnection,
  checkRedeploy?: (review: DeploymentReview, personId: string) => Promise<Plan['blockers'][number] | undefined>,
  checkRetained?: CheckRetainedRelease,
  checkImageChange?: (review: DeploymentReview, personId: string) => Promise<Plan['blockers'][number] | undefined>, checkVolumes?: CheckVolumes,
  checkRollback?: (review: DeploymentReview, personId: string) => Promise<{ witness: ImageRollbackResult['witness'] } | { blocker: Plan['blockers'][number] }>,
  checkRestore?: CheckRestore, inspectRetainedLifecycle?: InspectRetainedLifecycle,
  providers?: (provider: string) => { validatePlan(plan: InfraPlan): Issue[]; nameGeneratedDomains?: GeneratedDomainNamer } | undefined,
  reviewIntegrations?: ReviewAppIntegrations, dependencyCapabilities?: DependencyCapabilities, localIdentityReady?: LocalIdentityReadiness) {
  const response = (review: DeploymentReview) =>
    ({ status: 201, body: review.plan, location: review.plan.review!.href } as const);

  async function verifyVolumePins(plan: InfraPlan | undefined, workspace: string | undefined, appName: string, blockers: Plan['blockers']) {
    const placement = plan?.environments[0];
    if (!plan || !workspace || !placement) return;
    const environment = placement.name;
    const selections = existingVolumeSelections(placement);
    if (!selections.length) return;
    if (!checkVolumes || (environment !== 'staging' && environment !== 'production') || !await checkVolumes({
      target: { id: plan.instanceId, teamId: plan.teamId, name: appName, workspaceId: workspace, provider: plan.provider },
      environment, selections,
    })) blockers.push({ code: 'precondition_failed', message: 'Check that each selected disk still belongs to its app and mount before deploying.' });
  }
  async function scopedIntegrations(plan: InfraPlan | undefined, workspaceId: string | undefined, name: string,
    blockers: Plan['blockers'], changes: Plan['changes'], receiptId?: string) {
    if (!plan || !workspaceId || blockers.length || (plan.provider !== 'server' && !appBucketInputs(plan).length)) return;
    const selected = await reviewIntegrations?.({ id: plan.instanceId, teamId: plan.teamId, name, provider: plan.provider, workspaceId }, plan, receiptId);
    if (selected?.blocker || !selected?.evidence) {
      blockers.push(selected?.blocker ?? { code: 'provider_unavailable', message: 'The required app integration is unavailable.' });
      return;
    }
    const { server, r2 } = selected.evidence;
    if (server) {
      changes.push(selected.placement ? 'Place the app on an eligible runner in the approved Server fleet.' :
        'Use Compose project ' + server.project + ' on the authorized Server connection.');
      if (selected.placement?.appExecutionProfile) changes.push('Pull the reviewed private image digests using the assigned runner’s spoke registry grant.');
      if (server.ingress) changes.push('Verify HTTPS at ' + server.ingress.hostname + '.');
    }
    if (r2) changes.push('Attach the verified Cloudflare R2 bucket ' + r2.bucket + ' to ' + r2.service + ' using its Vault grant.');
    return selected;
  }
  const reserve: ReviewReservation = async (review, address, requestKey, intentDigest) => {
    const { id, digest, expiresAt } = review.plan;
    const { teamId, personId: actorId } = address;
    const saved = await store.reserveWorkspaceReview({ id, teamId, actorId, requestKey, intentDigest, digest, expiresAt, document: review });
    return saved ? response(saved.document as DeploymentReview) : { status: 409, reason: 'Request a fresh deployment review.' } as const;
  };
  const retained = retainedLifecycleReviews(store, siteOrigin, installationId, readConnection, reserve, inspectRetainedLifecycle);
  async function resizeMemory(address: Address, input: Intent, requestKey: string, settings: AppEnvironmentDraft,
    current: Awaited<ReturnType<Store['latestAppDeployment']>>) {
    const { service, memoryMiB } = input;
    if (input.action !== 'redeploy' || !service || !memoryMiB || !Number.isSafeInteger(memoryMiB * 2 ** 20) || memoryMiB < 1 || !Number.isInteger(memoryMiB) ||
        !input.previousDeploymentId || input.renewDependencyId || input.candidateReleaseId || input.stagingDeploymentId ||
        input.restorePointId || input.firstAdministrator || input.approveWorkspaceRequests?.length) {
      return { status: 422, reason: 'Choose one deployed Railway service and its new memory limit.' } as const;
    }
    const { teamId, personId, appId, environment } = address;
    const scope = { installationId, teamId, appId, environment };
    const intentDigest = hash(['resize memory', scope, service, memoryMiB, input.previousDeploymentId, input.expectedAppliedDigest, input.hostingConnectionId]);
    const previous = await store.findWorkspaceReviewByRequest(teamId, personId, requestKey);
    if (previous) return previous.intentDigest === intentDigest ? response(previous.document as DeploymentReview)
      : { status: 409, reason: 'The memory change differs from the saved review.' } as const;
    const found = current && await store.readAppDeploymentEvidence({ ...address, id: current.id });
    const applied = found?.review as DeploymentReview | undefined;
    const original = applied?.providerPlan;
    const placement = original?.environments[0];
    const deployed = placement?.services.find(({ name }) => name === service);
    if (!current || current.state !== 'succeeded' || current.id !== input.previousDeploymentId ||
        !current.projectId || !applied || original?.provider !== 'railway' ||
        !placement || !deployed || !switchEvidence(current, original) ||
        current.observed?.length !== placement.services.length ||
        placement.services.some(({ name, digest }) => !current.observed?.some((item) => item.service === name && item.digest === digest)) ||
        input.expectedAppliedDigest && input.expectedAppliedDigest !== applied.plan.proposed?.digest) {
      return { status: 412, reason: 'Open the current verified Railway deployment before reviewing its memory limit.' } as const;
    }
    if (deployed.limits.memoryMB === memoryMiB) return { status: 422, reason: 'The service already has the requested memory limit.' } as const;
    const target = applied.providerTarget;
    const connection = await readConnection(address, applied.plan.targetConnection);
    if (!target || !connection || connection.id !== applied.plan.targetConnection ||
        connection.id !== settings.mappings.connectionId || input.hostingConnectionId && input.hostingConnectionId !== connection.id ||
        connection.integrationId !== 'railway' || connection.status !== 'verified' || !connection.allowedResources?.includes(target)) {
      return { status: 412, reason: 'Verify the original Railway connection before resizing this service.' } as const;
    }
    const memoryResize = { projectId: current.projectId, cpu: deployed.limits.cpu, previousMemoryMiB: deployed.limits.memoryMB, memoryMiB };
    const environments = [{ ...placement, services: placement.services.map((container) => container.name === service
      ? { ...container, limits: { ...container.limits, memoryMB: memoryMiB } } : container) }];
    const { template: platform, version } = original.manifestRef;
    const providerPlan = { ...original, environments, planHash: hash({ platform, version, environments }) };
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    const pin = applied.plan.proposed;
    const review: DeploymentReview = {
      kind: 'deployment', mappingRevision: settings.revision, previousDeploymentId: current.id,
      providerPlan, providerTarget: target, redeployService: service, memoryResize,
      ...(applied.appIntegrations ? { appIntegrations: applied.appIntegrations } : {}),
      ...(applied.dependencyPlacements ? { dependencyPlacements: applied.dependencyPlacements } : {}),
      ...(applied.buildId ? { buildId: applied.buildId } : {}),
      ...(applied.artifactReceiptId ? { artifactReceiptId: applied.artifactReceiptId } : {}),
      plan: {
        id, scope, expiresAt, digest: 'sha256:' + hash([id, intentDigest, expiresAt, memoryResize, providerPlan.planHash]),
        action: 'redeploy', approval: 'human', blockers: [], targetConnection: connection.id,
        ...(pin ? { expected: pin, proposed: pin } : {}),
        services: projection(providerPlan, 'update').filter((entry) => entry.service === service),
        serviceMemoryChange: { service, previousMemoryMiB: memoryResize.previousMemoryMiB, memoryMiB },
        changes: [
          `Set ${service} to ${memoryMiB} MiB per replica. The current deployment plan records ${memoryResize.previousMemoryMiB} MiB.`,
          'Redeploy the selected container with its current image and CPU limit.',
        ],
        review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href },
      },
    };
    const blocker = checkRedeploy ? await checkRedeploy(review, personId)
      : { code: 'provider_unavailable' as const, message: 'Connect the workspace worker to check the current limits.' };
    if (blocker) review.plan.blockers.push(blocker);
    return reserve(review, address, requestKey, intentDigest);
  }

  async function redeploy(address: Address, input: Intent, requestKey: string, mappingRevision: string, appSlug: string, settings: AppEnvironmentDraft) {
    const current = await store.latestAppDeployment(address);
    const found = current && await store.readAppDeploymentEvidence({ ...address, id: current.id });
    const applied = found?.review as DeploymentReview | undefined;
    const pin = applied?.plan.proposed;
    const installedPlan = applied?.providerPlan;
    if (!current?.observed || applied?.kind !== 'deployment' || !pin || !installedPlan) {
      return { status: 422, reason: 'Deploy this environment and verify it before requesting a cold redeploy.' } as const;
    }
    if (input.expectedAppliedDigest && input.expectedAppliedDigest !== pin.digest) {
      return { status: 412, reason: 'The applied pin changed. Open the current deployment and review it again.' } as const;
    }
    const renewal = input.renewDependencyId ? applied.dependencyPlacements?.find(({ id, renewable }) =>
      renewable && id === input.renewDependencyId) : undefined;
    if (input.renewDependencyId && (!renewal || !input.expectedAppliedDigest || input.service || installedPlan.provider !== 'railway')) {
      return { status: 422, reason: 'Choose a renewable dependency from the current deployment in this environment.' } as const;
    }
    const affected = renewal ? renewalServices([renewal]) : undefined;
    const environment = installedPlan.environments[0];
    const r2Mappings = !renewal && installedPlan.provider === 'railway' && reviewIntegrations && environment
      ? environment.services.flatMap(service => settings.mappings.services.find(mapping => mapping.service === service.name)?.inputs
        .flatMap(input => input.source === 'secret' && input.input === input.name && isR2Input(input.name)
          ? [{ service: service.name, name: input.name }] : []) ?? []) : [];
    const plan = r2Mappings.length && environment ? {
      ...installedPlan, environments: [{ ...environment, services: environment.services.map(service => ({
        ...service, secrets: [...service.secrets.filter(({ name }) => !isR2Input(name)),
          ...r2Mappings.filter(input => input.service === service.name).map(({ name }) => ({ name, source: 'customer-held' as const }))],
      })) }],
    } : installedPlan;
    const selected = projection(plan).filter(({ service, kind }) => kind !== 'storage' &&
      (!input.service || input.service === service) && (!affected || affected.has(service)));
    if (!selected.length) return { status: 422, reason: 'Choose a deployed container in this environment.' } as const;
    const { teamId, personId } = address;
    const intentDigest = hash(['redeploy', address, mappingRevision, current.id, input.service, input.hostingConnectionId,
      ...(renewal ? [renewal] : [])]);
    const previous = await store.findWorkspaceReviewByRequest(teamId, personId, requestKey);
    if (previous) return previous.intentDigest === intentDigest ? response(previous.document as DeploymentReview)
      : { status: 409, reason: 'The applied deployment changed. Start a fresh review.' } as const;
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    const connection = await readConnection(address, applied.plan.targetConnection);
    const target = applied.providerTarget;
    const sameConnection = target && connection && connection.id === applied.plan.targetConnection && connection.status === 'verified' &&
      connection.allowedResources?.includes(target) && (!input.hostingConnectionId || input.hostingConnectionId === connection.id);
    const { redeployService: _previousService, renewDependencyId: _previousRenewal,
      configurationWrite: _configurationWrite, memoryResize: _memoryResize, ...appliedReview } = applied;
    const { configurationChange: _configurationChange, serviceMemoryChange: _serviceMemoryChange, ...appliedPlan } = applied.plan;
    const review: DeploymentReview = { ...appliedReview, providerPlan: plan, mappingRevision, previousDeploymentId: current.id,
      ...(input.service ? { redeployService: input.service } : {}), ...(renewal ? { renewDependencyId: renewal.id } : {}),
      plan: { ...appliedPlan, id, action: 'redeploy', expiresAt, digest: 'sha256:' + hash([id, intentDigest, expiresAt, pin.digest, plan.planHash]),
        review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href },
        expected: pin, proposed: pin, services: selected.map((service) => ({ ...service, change: 'reuse' })),
        evidence: [{ source: 'provider', freshness: 'current', observedAt: current.updatedAt, result: 'verified', reference: current.id }],
        changes: ['Pull the applied images again for ' + selected.map(({ service }) => service).join(', ') + '.',
          'Keep the environment configuration, domains, bindings, and attached storage.'],
        blockers: sameConnection ? [] : [{ code: 'provider_authorization_required', message: 'Reconnect the hosting provider used by this deployment.' }],
      },
    };
    if (plan.provider === 'server' && selected.length !== plan.environments[0]?.services.length) {
      review.plan.blockers.push({ code: 'unsupported_capability', message: 'Redeploy the full Server environment.' });
    }
    const renewable = renewal ? [renewal] : review.dependencyPlacements?.filter(placement => placement.renewable);
    if (!input.service && renewable?.length) {
      if (!current.projectId) review.plan.blockers.push({ code: 'precondition_failed', message: 'Verify the Railway project before renewing deployment credentials.' });
      review.plan.changes.push(renewal ? 'Renew the credential for ' + renewal.id +
        '. Verify the replacement on the current release before retiring the previous credential.'
        : 'Renew deployment credentials on the current deployment and verify any bundled companion before restarting its consumers.');
      review.plan.digest = 'sha256:' + hash([review.plan.digest, renewable, current.projectId]);
    }
    delete review.plan.serverFabricPlacement;
    const integrations = await scopedIntegrations(plan, target, appSlug, review.plan.blockers, review.plan.changes, review.artifactReceiptId);
    review.appIntegrations = integrations?.evidence;
    if (integrations?.placement) review.plan.serverFabricPlacement = integrations.placement;
    if (input.service && review.appIntegrations?.r2 && input.service !== review.appIntegrations.r2.service) {
      review.plan.blockers.push({ code: 'unsupported_capability', message: 'Choose the R2 consumer or redeploy the full environment.' });
    }
    if (review.appIntegrations) review.plan.digest = 'sha256:' + hash([review.plan.digest, review.appIntegrations, ...(review.plan.serverFabricPlacement ? [review.plan.serverFabricPlacement] : [])]);
    if (!review.plan.blockers.length && sameConnection && checkRedeploy) {
      const blocker = await checkRedeploy(review, personId);
      if (blocker) review.plan.blockers.push(blocker);
    }
    return reserve(review, address, requestKey, intentDigest);
  }

  async function promote(address: Address, input: Intent, requestKey: string,
    app: NonNullable<Awaited<ReturnType<Store['findAppDraft']>>>, settings: Awaited<ReturnType<Store['listAppEnvironments']>>[number],
    stagingSettings: Awaited<ReturnType<Store['listAppEnvironments']>>[number] | undefined) {
    const { teamId, personId, appId, environment } = address;
    if (environment !== 'production' || !input.stagingDeploymentId || !input.expectedAppliedDigest ||
      input.candidateReleaseId || input.previousDeploymentId || input.restorePointId || input.service) {
      return { status: 422, reason: 'Open this app’s verified staging deployment to prepare production promotion.' } as const;
    }
    const intentDigest = hash(['promote_release', address, settings.revision, stagingSettings?.revision,
      input.stagingDeploymentId, input.expectedAppliedDigest, input.hostingConnectionId]);
    const previous = await store.findWorkspaceReviewByRequest(teamId, personId, requestKey);
    if (previous) return previous.intentDigest === intentDigest ? response(previous.document as DeploymentReview)
      : { status: 409, reason: 'This request key already identifies another release review.' } as const;
    const stagingAddress = { ...address, environment: 'staging' };
    const [current, staged, stagedEvidence] = await Promise.all([
      store.latestAppDeployment(address), store.latestAppDeployment(stagingAddress),
      store.readAppDeploymentEvidence({ ...stagingAddress, id: input.stagingDeploymentId }),
    ]);
    if (!stagedEvidence) return { status: 404 } as const;
    const stagedReview = stagedEvidence.review as DeploymentReview;
    if (!stagingSettings || staged?.id !== input.stagingDeploymentId || !staged.observed?.length || stagedReview.kind !== 'deployment' ||
      stagedReview.mappingRevision !== stagingSettings.revision || !stagedReview.plan.proposed) {
      return { status: 412, reason: 'Staging changed. Open and verify the current staging deployment again.' } as const;
    }
    const found = current && await store.readAppDeploymentEvidence({ ...address, id: current.id });
    const applied = found?.review as DeploymentReview | undefined;
    if (!current?.observed?.length || applied?.kind !== 'deployment' || !applied.plan.proposed) {
      return { status: 422, reason: 'Verify the current production deployment before promoting a release.' } as const;
    }
    if (applied.plan.proposed.digest !== input.expectedAppliedDigest) {
      return { status: 412, reason: 'The production pin changed. Read the current deployment before reviewing again.' } as const;
    }
    if (applied.plan.proposed.digest === stagedReview.plan.proposed.digest) {
      return { status: 422, reason: 'Production already has the verified staging pin.' } as const;
    }
    const candidate = app.acquisition && stagedReview.plan.proposed.releaseId
      ? await imageReleaseCandidate(store, address, app, settings, applied, current, {
        releaseId: stagedReview.plan.proposed.releaseId, receiptId: stagedReview.artifactReceiptId ?? app.acquisition.receiptId,
      }, dependencyCapabilities)
      : await buildPromotionCandidate(app, settings, applied, stagedReview);
    if (candidate.status !== undefined) return candidate;
    const { blockers, providerPlan } = candidate;
    const acquired = 'acquisition' in candidate ? candidate.acquisition : undefined;
    const buildId = 'buildId' in candidate ? candidate.buildId : undefined;
    const proposed = 'release' in candidate && candidate.release ? candidate.release.source : stagedReview.plan.proposed;
    const connection = await readConnection(address, applied.plan.targetConnection);
    const target = applied.providerTarget;
    if (!target || target !== stagedReview.providerTarget || connection?.id !== applied.plan.targetConnection || connection?.status !== 'verified' ||
      !connection.allowedResources?.includes(target) || (input.hostingConnectionId ?? settings.mappings.connectionId ?? connection.id) !== connection.id) {
      blockers.push({ code: 'provider_authorization_required', message: 'Reconnect the Railway workspace shared by staging and production.' });
    }
    const services = providerPlan?.environments[0]?.services;
    if (!current.projectId || current.projectId !== staged.projectId || stagedReview.plan.proposed.digest !== proposed.digest ||
      !services || services.length !== staged.observed.length || services.some(({ name, digest }) =>
        !staged.observed?.some(({ service, digest: observed }) => service === name && observed === digest))) {
      blockers.push({ code: 'precondition_failed', message: 'Verify the same image set in staging in the production app’s Railway project.' });
    }
    if (!blockers.length) {
      await verifyVolumePins(stagedReview.providerPlan, target, app.slug, blockers);
      await verifyVolumePins(providerPlan, target, app.slug, blockers);
    }
    if (acquired && !blockers.length && !await checkRetained?.(address, acquired.receiptId)) {
      blockers.push({ code: 'artifact_verification_failed', message: 'Sync the staging release to the spoke registry before promotion.' });
    }
    const team = await store.getTeam(teamId);
    if (!team.ok) return { status: 404 } as const;
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    const appPath = '/dashboard/teams/' + encodeURIComponent(team.value.name) + '/apps/' + encodeURIComponent(app.slug) + '/environments/';
    const plan: Plan = {
      id, expiresAt, digest: 'sha256:' + hash([id, intentDigest, expiresAt, current.id, staged.id, proposed.digest, providerPlan?.planHash]),
      action: 'promote_release', approval: 'human', scope: { installationId, teamId, appId, environment },
      ...(applied.plan.targetConnection ? { targetConnection: applied.plan.targetConnection } : {}),
      expected: applied.plan.proposed, proposed, blockers: blockers.slice(0, 100),
      review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href },
      evidence: [
        { source: 'provider', freshness: 'current', observedAt: current.updatedAt, result: 'verified', reference: current.id,
          link: { rel: 'production-deployment', href: new URL(appPath + 'production/deployments/' + current.id, siteOrigin).href } },
        { source: 'provider', freshness: 'current', observedAt: staged.updatedAt, result: 'verified', reference: staged.id,
          link: { rel: 'staging-deployment', href: new URL(appPath + 'staging/deployments/' + staged.id, siteOrigin).href } },
      ],
      changes: [acquired ? 'Promote the exact acquired release images verified in staging.' : 'Promote the exact source-build images verified in staging.',
        'Use existing production settings, bindings, domains, and attached data.'],
      ...(providerPlan ? { services: projection(providerPlan, 'update').slice(0, 100) } : {}),
    };
    const review: DeploymentReview = { kind: 'deployment', plan, mappingRevision: settings.revision, previousDeploymentId: current.id,
      stagingDeploymentId: staged.id, stagingMappingRevision: stagingSettings.revision,
      ...(acquired ? { artifactReceiptId: acquired.receiptId } : {}), ...(buildId ? { buildId } : {}),
      ...(providerPlan ? { providerPlan } : {}), ...(target ? { providerTarget: target } : {}) };
    if (!plan.blockers.length) {
      const blocker = await checkImageChange?.(review, personId);
      if (blocker) plan.blockers.push(blocker);
      if (!checkImageChange) plan.blockers.push({ code: 'provider_unavailable', message: 'Reconnect the spoke worker to check production readiness.' });
    }
    return reserve(review, address, requestKey, intentDigest);
  }

  async function rollback(address: Address, input: Intent, requestKey: string,
    app: NonNullable<Awaited<ReturnType<Store['findAppDraft']>>>, mappingRevision: string) {
    const { teamId, personId, appId, environment } = address;
    const selected = input.previousDeploymentId;
    if (!selected || !input.expectedAppliedDigest || (environment !== 'staging' && environment !== 'production') ||
      input.candidateReleaseId || input.stagingDeploymentId || input.restorePointId || input.service) {
      return { status: 422, reason: 'Select a previous verified deployment in this environment.' } as const;
    }
    const intentDigest = hash(['rollback_images', address, mappingRevision, selected, input.expectedAppliedDigest, input.hostingConnectionId]);
    const replay = await store.findWorkspaceReviewByRequest(teamId, personId, requestKey);
    if (replay) return replay.intentDigest === intentDigest ? response(replay.document as DeploymentReview)
      : { status: 409, reason: 'This request key belongs to a different deployment review.' } as const;
    const current = await store.latestAppDeployment(address);
    const candidate = await rollbackDeployment(store, address, selected);
    if (!candidate) return { status: 404 } as const;
    const installed = current && await rollbackDeployment(store, address, current.id);
    if (!installed || installed.pin.digest !== input.expectedAppliedDigest || installed.review.mappingRevision !== mappingRevision) {
      return { status: 412, reason: 'The current deployment or settings changed. Reopen the environment to review the rollback.' } as const;
    }
    if (current.id === selected || installed.pin.digest === candidate.pin.digest || candidate.record.projectId !== current.projectId ||
      candidate.review.providerTarget !== installed.review.providerTarget || candidate.review.plan.targetConnection !== installed.review.plan.targetConnection) {
      return { status: 422, reason: 'Choose a different verified pin from this environment and hosting project.' } as const;
    }
    const team = await store.getTeam(teamId);
    if (!team.ok) return { status: 404 } as const;
    const path = '/dashboard/teams/' + encodeURIComponent(team.value.name) + '/apps/' + encodeURIComponent(app.slug) +
      '/environments/' + environment;
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    const { blockers, probe, currentLabel, candidateLabel } = await rollbackCompatibility(store, app, installed, candidate);
    const target = installed.review.plan.targetConnection;
    const workspace = installed.review.providerTarget;
    if (!target || !workspace || input.hostingConnectionId && input.hostingConnectionId !== target) {
      blockers.unshift({ code: 'provider_authorization_required', message: 'Reconnect the hosting provider used by this deployment.' });
    }
    const plan: Plan = { id, expiresAt, digest: 'sha256:' + hash([id, intentDigest, expiresAt]), action: 'rollback_images', approval: 'human',
      scope: { installationId, teamId, appId, environment }, ...(target ? { targetConnection: target } : {}),
      expected: installed.pin, proposed: candidate.pin, blockers,
      review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href },
      evidence: [installed, candidate].map(({ record }) => ({ source: 'provider', freshness: 'current', observedAt: record.updatedAt,
        result: 'verified', reference: record.id, link: { rel: record.id === selected ? 'rollback-target' : 'current-deployment',
          label: record.id === selected ? candidateLabel : currentLabel, href: new URL(path + '/deployments/' + record.id, siteOrigin).href } })),
      services: projection(candidate.review.providerPlan, 'update').slice(0, 100),
      changes: ['Restore the previous verified images in ' + environment + '.', 'Retain the environment settings, dependencies and attached storage.'],
    };
    const review: DeploymentReview = { kind: 'deployment', plan, mappingRevision, previousDeploymentId: current.id,
      rollbackTargetId: selected, providerPlan: candidate.review.providerPlan, ...(workspace ? { providerTarget: workspace } : {}),
      ...(candidate.review.artifactReceiptId ? { artifactReceiptId: candidate.review.artifactReceiptId } : {}),
      ...(candidate.review.buildId ? { buildId: candidate.review.buildId } : {}), ...(probe ? { rollbackProbe: probe } : {}) };
    const integrations = await scopedIntegrations(review.providerPlan, workspace, app.slug, blockers, plan.changes, review.artifactReceiptId);
    review.appIntegrations = integrations?.evidence;
    if (integrations?.placement) plan.serverFabricPlacement = integrations.placement;
    if (!blockers.length) {
      const checked = await checkRollback?.(review, personId);
      if (!checked || 'blocker' in checked) blockers.push(checked?.blocker ??
        { code: 'provider_unavailable', message: 'Reconnect the spoke worker to verify the rollback target.' });
      else {
        review.rollbackWitness = checked.witness;
        plan.evidence!.push({ source: 'registry', freshness: 'current', result: 'verified', reference: 'Retained image digests' });
        plan.evidence!.push({ source: 'provider', freshness: 'current', result: 'verified', reference: 'Storage and data compatibility' });
      }
    }
    plan.digest = 'sha256:' + hash([id, intentDigest, expiresAt, installed.record.id, candidate.record.id,
      candidate.review.providerPlan.planHash, review.rollbackProbe, review.rollbackWitness, review.appIntegrations, ...(plan.serverFabricPlacement ? [plan.serverFabricPlacement] : [])]);
    return reserve(review, address, requestKey, intentDigest);
  }

  async function buildPromotionCandidate(app: NonNullable<Awaited<ReturnType<Store['findAppDraft']>>>,
    settings: Awaited<ReturnType<Store['listAppEnvironments']>>[number], applied: DeploymentReview, staged: DeploymentReview) {
    const build = staged.buildId ? await store.readAppBuild(staged.buildId) : undefined;
    const verified = scopedBuildPin(build, app, 'staging');
    if (!build || !verified || verified.digest !== staged.plan.proposed?.digest || !staged.providerPlan ||
      !buildImagesMatchPlan(staged.providerPlan, 'staging', verified.images) || applied.plan.proposed?.kind !== 'source') {
      return { status: 422, reason: 'Deploy and verify the app’s own source build in staging before promotion.' } as const;
    }
    const images = new Map(verified.images.map((image) => [image.service, buildImageName(image) + '@' + image.digest]));
    const compiled = compileHostingPlan(app, settings, (name) => images.get(name), Boolean(build.preparation), applied.providerPlan?.provider, dependencyCapabilities);
    const blockers = [...compiled.issues];
    if (compiled.dependencyPlacements?.length || applied.dependencyPlacements?.length) {
      blockers.push({ code: 'unsupported_capability', message: 'Use a deployment review to reconcile deployment dependencies before switching images.' });
    }
    const original = applied.providerPlan?.environments[0];
    const providerPlan = original && nameDeploymentDomains(compiled.plan, '', app.slug, original);
    if (providerPlan && (!sameDeploymentRecipe(original, providerPlan.environments[0]) ||
      !buildImagesMatchPlan(providerPlan, 'production', verified.images))) {
      blockers.push({ code: 'unsupported_capability', message: 'This source build changes the production recipe. Review its settings and storage before upgrading.' });
    }
    return { buildId: build.id, blockers, ...(providerPlan ? { providerPlan } : {}) };
  }

  async function updateImages(address: Address, input: Intent, requestKey: string,
    app: NonNullable<Awaited<ReturnType<Store['findAppDraft']>>>, settings: AppEnvironmentDraft,
    current: Awaited<ReturnType<Store['latestAppDeployment']>>) {
    if (input.firstAdministrator || input.approveWorkspaceRequests?.length || input.stagingDeploymentId ||
        input.restorePointId || input.service || app.kind === 'starter_template' ||
        Boolean(app.acquisition) !== Boolean(input.candidateReleaseId)) {
      return { status: 422, reason: 'Review only a replacement image or a newer acquired release for this deployment.' } as const;
    }
    const scope = { installationId, teamId: address.teamId, appId: address.appId, environment: address.environment };
    const intentDigest = hash(['update images', scope, input.previousDeploymentId, input.expectedAppliedDigest,
      input.candidateReleaseId, input.hostingConnectionId]);
    const previous = await store.findWorkspaceReviewByRequest(address.teamId, address.personId, requestKey);
    if (previous) return previous.intentDigest === intentDigest ? response(previous.document as DeploymentReview)
      : { status: 409, reason: 'The update request changed. Request a fresh review.' } as const;
    const found = current && await store.readAppDeploymentEvidence({ ...address, id: current.id });
    const applied = found?.review as DeploymentReview | undefined;
    const original = applied?.providerPlan;
    const placement = original?.environments[0];
    if (!current || current.id !== input.previousDeploymentId || !applied || !original || !placement ||
        !switchEvidence(current, original) || applied.plan.proposed?.digest !== input.expectedAppliedDigest) {
      return { status: 412, reason: 'Open the current verified deployment before reviewing its replacement images.' } as const;
    }
    if (original.provider !== 'railway' || applied.appIntegrations ||
        (!app.acquisition && (!app.compose || app.compose.repositorySource || applied.buildId))) {
      return { status: 422, reason: 'Review an image-only update for a Railway Compose upload or acquired release.' } as const;
    }
    const connection = await readConnection(address, applied.plan.targetConnection);
    const target = applied.providerTarget;
    const sameConnection = target && connection && connection.id === applied.plan.targetConnection &&
      connection.id === settings.mappings.connectionId && (!input.hostingConnectionId || input.hostingConnectionId === connection.id) &&
      connection.integrationId === original.provider && connection.status === 'verified' && connection.allowedResources?.includes(target);
    const candidate = input.candidateReleaseId
      ? await imageReleaseCandidate(store, address, app, settings, applied, current,
        { releaseId: input.candidateReleaseId, keepDependencies: true }, dependencyCapabilities) : undefined;
    if (candidate?.status) return { status: candidate.status, ...('reason' in candidate ? { reason: candidate.reason } : {}) };
    const compiled = !candidate ? compileHostingPlan(app, settings, undefined, false, original.provider, dependencyCapabilities) : undefined;
    const providerPlan = candidate?.providerPlan ?? nameDeploymentDomains(compiled?.plan, '', app.slug, placement);
    const blockers: Plan['blockers'] = [...(candidate?.blockers ?? compiled?.issues ?? [])];
    if (!sameConnection) blockers.push({ code: 'provider_authorization_required', message: 'Reconnect the existing hosting target for this deployment.' });
    const provisionerService = candidate && credentialProviderUpgrade(placement, providerPlan?.environments[0]);
    const optionalSecrets = candidate && optionalSecretUpgrade(placement, providerPlan?.environments[0]);
    if (!provisionerService && !optionalSecrets && !sameDeploymentRecipe(placement, providerPlan?.environments[0])) {
      blockers.push({ code: 'unsupported_capability', message: 'Keep the current services, configuration, domains and storage for an image-only update.' });
    }
    const dependencies = applied.dependencyPlacements ?? [];
    const proposedDependencies = candidate?.dependencyPlacements ?? compiled?.dependencyPlacements ?? [];
    let compatible = dependencies.length === proposedDependencies.length;
    for (const { placement, callbackPaths, ...declaration } of proposedDependencies) {
      const existing = dependencies.find(({ id }) => id === declaration.id);
      const { placement: saved, callback, ...declared } = existing ?? {};
      const { mode: _mode, omittedImage: _image, ...retained } = saved?.mode === 'shared' ? saved : {};
      const approval = placement.mode === 'shared'
        ? await approvedDependencyRequest(store, scope, placement.requestId, declaration.capability, 'approvalId' in retained ? retained : undefined, Boolean(declaration.credentialOutputs)) : undefined;
      const proposed = placement.mode === 'shared' && approval ? { ...placement, ...approval } : placement;
      if (!isDeepStrictEqual(declaration, declared) || !isDeepStrictEqual(proposed, saved) ||
          !isDeepStrictEqual(callbackPaths, callback?.paths)) compatible = false;
    }
    if (!compatible) blockers.push({ code: 'precondition_failed', message: 'Keep the current approved service bindings for an image-only update.' });
    if (!providerPlan?.environments[0]?.services.some(({ name, digest }) =>
        placement.services.some((service) => service.name === name && service.digest !== digest))) {
      blockers.push({ code: 'precondition_failed', message: 'Choose replacement images that differ from the current digests.' });
    }
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    const { proposed: expected } = applied.plan;
    const review: DeploymentReview = {
      kind: 'deployment', previousDeploymentId: current.id, mappingRevision: settings.revision,
      imageUpdate: { previousRevision: current.revision, previousPlanHash: original.planHash, ...(provisionerService ? { provisionerService } : {}) },
      ...(candidate ? { artifactReceiptId: candidate.acquisition.receiptId } : {}),
      ...(providerPlan ? { providerPlan } : {}), ...(target ? { providerTarget: target } : {}),
      ...(dependencies.length ? { dependencyPlacements: dependencies } : {}),
      plan: {
        id, digest: 'sha256:' + hash([id, intentDigest, expiresAt, dependencies, provisionerService]), expiresAt, action: 'deploy', scope, approval: 'human',
        blockers: blockers.slice(0, 100),
        changes: ['Switch the existing deployment to the reviewed images.',
          ...(provisionerService ? ['Generate a shared-service provisioner credential in the spoke Vault for ' + provisionerService + '.'] : []),
          ...(optionalSecrets ?? []).map(({ service, name }) => `Allow the optional Vault input ${name} on ${service}.`),
          'Keep the current hosting project, domains, configuration, storage and service bindings.'],
        ...(providerPlan ? { services: projection(providerPlan, 'update').slice(0, 100) } : {}),
        ...(expected ? { expected } : {}), ...(candidate ? { proposed: candidate.release.source } : {}),
        ...(connection ? { targetConnection: connection.id } : {}),
        evidence: [{ source: 'provider', freshness: 'current', observedAt: current.updatedAt, result: 'verified', reference: current.id }],
        review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href },
      },
    };
    if (!review.plan.blockers.length) {
      const checked = await checkRollback?.(review, address.personId);
      if (checked && 'witness' in checked) {
        review.imageUpdate!.witness = checked.witness;
        review.plan.digest = 'sha256:' + hash([review.plan.digest, checked.witness]);
      } else {
        review.plan.blockers.push(checked?.blocker ?? { code: 'provider_unavailable', message: 'Reconnect the spoke worker to verify the current deployment.' });
      }
    }
    return reserve(review, address, requestKey, intentDigest);
  }

  return async function preview(address: Address, input: Intent, key: string) {
    const { teamId, personId, appId, environment } = address;
    const member = await store.getTeamMember(teamId, personId);
    if (!member.ok) return { status: 404 } as const;
    if (member.value.role !== 'owner') return { status: 403 } as const;
    const app = await store.findAppDraft(teamId, { id: appId });
    const environments = await store.listAppEnvironments(teamId, appId);
    const settings = environments.find(({ name }) => name === environment);
    if (!app || !settings) return { status: 404 } as const;
    if (input.action !== 'deploy' && (input.firstAdministrator || input.approveWorkspaceRequests?.length)) {
      return { status: 422, reason: 'Review invitations and new service approvals with the deployment.' } as const;
    }
    if (input.renewDependencyId && input.action !== 'redeploy') {
      return { status: 422, reason: 'Review the credential renewal separately from other deployment changes.' } as const;
    }
    if (retainedLifecycleAction(input.action)) return retained(address, input, hash(key), settings.revision);
    const currentDeployment = await store.latestAppDeployment(address);
    const currentAction = currentDeployment?.action;
    if (currentAction === 'remove') return { status: 422, reason: 'This environment has been removed.' } as const;
    if (currentAction === 'stop_keep_data') {
      return { status: 422, reason: 'Resume the stopped environment before changing its deployment.' } as const;
    }
    if (input.memoryMiB !== undefined) return resizeMemory(address, input, hash(key), settings, currentDeployment);
    if (input.action === 'restore') return reviewAppRestore(store, siteOrigin, installationId, address, app, input, hash(key), settings.revision, checkRestore);
    if (input.action === 'apply_configuration') {
      return reviewAppConfiguration(store, siteOrigin, installationId, readConnection, address, input, settings, hash(key), checkRedeploy);
    }
    if (input.action === 'deploy' && input.previousDeploymentId) return updateImages(address, input, hash(key), app, settings, currentDeployment);
    if (input.action === 'rollback_images') return rollback(address, input, hash(key), app, settings.revision);
    if (input.action === 'stage_release') return planStagingRelease(address, input, hash(key), app, settings,
      { store, siteOrigin, installationId, readConnection, checkRetained, dependencyCapabilities, verifyVolumePins, hash, projection, reserve, response });
    if (input.action === 'promote_release') return promote(address, input, hash(key), app, settings, environments.find(({ name }) => name === 'staging'));
    if (input.action === 'redeploy' && !input.candidateReleaseId && !input.stagingDeploymentId &&
      !input.previousDeploymentId && !input.restorePointId) {
      return redeploy(address, input, hash(key), settings.revision, app.slug, settings);
    }
    const pinnedFleetUpdate = Boolean(input.expectedAppliedDigest && app.compose && !app.compose.repositorySource && !app.acquisition);
    if (input.action !== 'deploy' || input.candidateReleaseId || input.stagingDeploymentId ||
      input.previousDeploymentId || input.restorePointId || input.service ||
      input.expectedAppliedDigest && (environment !== 'staging' || app.acquisition || !app.compose?.repositorySource && !pinnedFleetUpdate)) {
      return { status: 422, reason: 'Choose a first deployment or a reviewed image update for staging.' } as const;
    }
    const connection = input.hostingConnectionId ?? settings.mappings.connectionId;
    const source = appSourcePin(app.compose);
    const needsStarterStaging = app.kind === 'starter_template' && environment === 'production';
    const stagingAddress = { ...address, environment: 'staging' };
    const stagingSettings = needsStarterStaging ? environments.find(({ name }) => name === 'staging') : undefined;
    const currentStage = stagingSettings ? await store.latestAppDeployment(stagingAddress) : undefined;
    const staged = currentStage && currentStage.action !== 'remove' && currentStage.action !== 'stop_keep_data'
      ? await rollbackDeployment(store, stagingAddress, currentStage.id) : undefined;
    if (needsStarterStaging && (!staged?.review.buildId || staged.review.mappingRevision !== stagingSettings?.revision ||
        staged.review.plan.targetConnection !== connection || staged.record.revision !== currentStage?.revision)) {
      return { status: 422, reason: 'Verify the starter build in Staging with this hosting connection before deploying Production.' } as const;
    }
    const imageSelections = settings.mappings.services.flatMap(({ service, runtime, placement, imageSource }) =>
      runtime === 'container' && placement?.kind !== 'omit' && imageSource ? [{ service, source: imageSource.kind }] : []);
    const requiresPreparation = imageSelections.length > 0;
    const prepared = requiresPreparation && source?.sourceTag ? { tag: source.sourceTag, entries: imageSelections } : undefined;
    const build = staged?.review.buildId ? await store.readAppBuild(staged.review.buildId)
      : source && (!requiresPreparation || prepared) ? await store.findVerifiedAppBuild({
      teamId, appId, environment, pinDigest: source.digest, ...(prepared ? { prepared } : {}),
    }) : undefined;
    const verified = staged ? scopedBuildPin(build, app, 'staging') : verifiedBuildPin(build);
    if (staged && verified?.digest !== staged.pin.digest) {
      return { status: 412, reason: 'The source build changed. Deploy the current build in Staging before using it in Production.' } as const;
    }
    const intentDigest = hash(['deployment', address, settings.revision, connection, verified?.digest,
      ...(staged ? [staged.record.id, staged.review.mappingRevision] : []),
      ...(input.firstAdministrator ? [input.firstAdministrator] : []),
      ...(input.approveWorkspaceRequests?.length ? [[...input.approveWorkspaceRequests].sort()] : []),
      ...(input.expectedAppliedDigest ? [input.expectedAppliedDigest] : [])]);
    const requestKey = hash(key);
    const previous = await store.findWorkspaceReviewByRequest(teamId, personId, requestKey);
    if (previous) return previous.intentDigest === intentDigest ? response(previous.document as DeploymentReview)
      : { status: 409, reason: 'The saved hosting settings changed. Start a fresh review.' } as const;

    const prior = input.expectedAppliedDigest ? await store.latestAppDeployment(address) : undefined;
    const previousEvidence = prior && await store.readAppDeploymentEvidence({ ...address, id: prior.id });
    const applied = previousEvidence?.review as DeploymentReview | undefined;
    if (input.expectedAppliedDigest && (!prior?.observed?.length || !applied?.providerPlan ||
      applied.plan.proposed?.kind !== (pinnedFleetUpdate ? 'release' : 'source') ||
      applied.plan.proposed.digest !== input.expectedAppliedDigest)) {
      return { status: 412, reason: 'The staging deployment changed. Reopen Configuration before reviewing the new images.' } as const;
    }
    if (prior && verified?.digest === input.expectedAppliedDigest) {
      return { status: 422, reason: 'Staging already runs this verified build.' } as const;
    }

    const available = connection ? await readConnection(address, connection) : undefined;
    const observed = available?.id === connection ? available : undefined;
    const target = observed?.status === 'verified' ? observed.allowedResources?.[0] : undefined;
    const packageRecord = app.acquisition && await store.readSpokeAcquisition(teamId, app.acquisition.receiptId);
    let release: ReturnType<typeof acquiredDeployment>;
    try { release = packageRecord ? acquiredDeployment(packageRecord) : undefined; }
    catch { return { status: 422, reason: 'The saved release recipe could not be verified.' } as const; }
    const images = new Map(verified?.images.map((image) => [image.service, buildImageName(image) + '@' + image.digest]));
    const provider = observed?.integrationId;
    if (pinnedFleetUpdate && provider !== 'server') {
      return { status: 422, reason: 'Choose the approved Server fleet for this pinned staging update.' } as const;
    }
    const compiled = app.acquisition ? compileAcquiredPlan(app, settings, release, provider, dependencyCapabilities) :
      compileHostingPlan(app, settings, (name) => images?.get(name), Boolean(build?.preparation && verified), provider, dependencyCapabilities);
    const team = await store.getTeam(teamId);
    if (!team.ok) return { status: 404 } as const;
    const configured = applied?.providerPlan?.environments[0];
    const adapter = provider && providers?.(provider);
    const named = nameDeploymentDomains(compiled.plan, team.value.name, app.slug, configured,
      adapter ? adapter.nameGeneratedDomains?.bind(adapter) : undefined);
    const blockers = [...compiled.issues];
    const scope = { installationId, teamId, appId, environment };
    const dependencyPlacements: DependencyPlacement[] = [];
    const combinedRequests = new Set(input.approveWorkspaceRequests);
    const localDependencyReviews = new Map<string, LocalDependencyReview>();
    const connectionNames = new Map<string, string>();
    for (const { placement, callbackPaths, ...dependency } of compiled.dependencyPlacements ?? []) {
      let approval = placement.mode === 'shared' ? await approvedDependencyRequest(store, scope, placement.requestId, dependency.capability, undefined, Boolean(dependency.credentialOutputs)) : undefined;
      if (!approval && placement.mode === 'shared' && combinedRequests.has(placement.requestId)) {
        const local = localDependencyReviews.get(placement.requestId) ?? await previewLocalDependencyReview(store, scope, personId,
          placement.requestId, dependency.capability, randomUUID(), Boolean(dependency.credentialOutputs));
        if (local?.capability === dependency.capability) {
          approval = local.approval;
          if (dependency.capability === 'oidc@1' && !localDependencyReviews.has(placement.requestId) &&
              (!local.approval.local || !localIdentityReady ||
                !await localIdentityReady({ ...local.provider, personId }, local.approval.local.deploymentId))) {
            blockers.push({ code: 'precondition_failed', field: 'dependencies.' + dependency.id,
              message: 'Verify Shared Identity on the selected workspace service before approving the deployment.' });
          }
          localDependencyReviews.set(placement.requestId, local);
        }
      }
      if (placement.mode === 'shared' && !approval) {
        blockers.push({ code: 'precondition_failed', field: 'dependencies.' + dependency.id,
          message: 'Choose a current approved service request for this app environment.' });
        continue;
      }
      if (dependency.adapterDigest === workspaceEndpointDigest && !approval?.local) {
        blockers.push({ code: 'precondition_failed', field: 'dependencies.' + dependency.id,
          message: 'Select an approved running service from this workspace for the endpoint mapping.' });
        continue;
      }
      if (dependency.credentialOutputs && !approval?.local?.credentialProvider) {
        blockers.push({ code: 'precondition_failed', field: 'dependencies.' + dependency.id,
          message: 'Select an approved running credential provider from this workspace.' });
        continue;
      }
      let callback: DependencyPlacement['callback'];
      if (callbackPaths) {
        const domains = named?.environments[0]?.domains.filter(domain => domain.service === dependency.inputs[0]?.service) ?? [];
        const host = domains[0]?.host;
        if (!host || domains.length !== 1 || host.endsWith('.invalid')) {
          blockers.push({ code: 'precondition_failed', field: 'dependencies.' + dependency.id,
            message: 'Choose one exact HTTPS application hostname for the callbacks.' });
          continue;
        }
        callback = { paths: callbackPaths, definitionDigest: settings.mappings.definitionDigest, consumerOrigin: 'https://' + host };
      }
      dependencyPlacements.push({ ...dependency, ...(callback ? { callback } : {}),
        placement: placement.mode === 'shared' ? { ...placement, ...approval! } : placement });
      if (approval?.local) {
        const provider = await store.serviceDrafts?.publishedService(installationId, approval.serviceId);
        if (provider?.publication?.planId === approval.local.publicationId && provider.input.version === approval.contractVersion) {
          connectionNames.set(approval.requestId, provider.input.name + ' · ' + approval.contractVersion);
        }
      }
    }
    if ([...combinedRequests].some((id) => !dependencyPlacements.some(({ placement }) =>
      placement.mode === 'shared' && placement.requestId === id))) {
      blockers.push({ code: 'precondition_failed', message: 'Review only eligible workspace requests selected for this deployment.' });
    }
    if (input.firstAdministrator && (currentDeployment || app.kind === 'shared_service' || !dependencyPlacements.some(({ capability, inputs }) =>
      capability === 'oidc@1' && inputs.some(({ output }) => output === appAccessKeyOutput)))) {
      blockers.push({ code: 'unsupported_capability', message: 'A first administrator invitation requires a new deployment with managed App access.' });
    }
    if (target && providers && !adapter && provider !== 'server') {
      blockers.push({ code: 'provider_unavailable', message: 'Connect a registered hosting provider.' });
    }
    if (target && named && adapter) {
      for (const issue of adapter.validatePlan(named)) {
        blockers.push({ code: 'unsupported_capability', field: issue.path.join('.').slice(0, 160), message: issue.message });
      }
    }
    if (!app.acquisition && requiresPreparation && !verified) {
      blockers.push({ code: 'artifact_verification_failed', message: 'Prepare and verify the selected images in the private registry before deploying.' });
    }
    if (compiled.plan && !named) blockers.push({ code: 'invalid_request', message: 'Shorten the team or service name to fit the provider address.' });
    const omitted = new Set(dependencyPlacements.flatMap(({ placement }) => placement.mode === 'shared' && placement.omittedImage ? [placement.omittedImage] : []));
    if (verified && compiled.plan && !buildImagesMatchPlan(compiled.plan, environment,
      verified.images.filter(image => !omitted.has(buildImageName(image) + '@' + image.digest)))) {
      blockers.push({ code: 'artifact_verification_failed', message: 'Match each verified build image to a container in this environment.' });
    }
    if (!target || settings.mappings.connectionId && connection !== settings.mappings.connectionId) {
      blockers.unshift({ code: 'provider_authorization_required', message: 'Verify the selected hosting connection and save it in the environment settings.' });
    }
    if (prior) {
      if (!verified && !pinnedFleetUpdate) blockers.push({ code: 'artifact_verification_failed', message: 'Build and verify the source images for staging first.' });
      if (target !== applied?.providerTarget || provider !== applied?.providerPlan?.provider) blockers.push({ code: 'provider_authorization_required', message: 'Reconnect the hosting provider used by staging.' });
      if (compiled.plan && !sameDeploymentRecipe(applied?.providerPlan?.environments[0], named?.environments[0])) {
        blockers.push({ code: 'unsupported_capability', message: 'The candidate changes the staging recipe. Review its configuration and storage before upgrading.' });
      }
    }
    if (app.starterReviewId && !await store.workspaceReviewCompleted(teamId, app.starterReviewId)) {
      blockers.push({ code: 'precondition_failed', message: 'Complete the starter repository handoff before deploying.' });
    }
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    const href = new URL('/dashboard/changes/' + id, siteOrigin).href;
    const changes = prior
      ? ['Switch staging to the reviewed images. Keep its configuration and storage.', 'Production keeps its current pin.']
      : [`Review the exact saved definition ${settings.mappings.definitionDigest} for ${environment}.`];
    if (app.compose?.hostingDefaults) {
      const { filename, digest } = app.compose.hostingDefaults;
      changes.push(`Hosting defaults from ${filename} · ${digest}`);
    }
    for (const change of compiled.dependencyChanges ?? []) {
      const request = / with service request ([A-Za-z0-9._~-]+)\.$/.exec(change);
      const connectionName = request?.[1] && connectionNames.get(request[1]);
      changes.push(request && connectionName ? change.slice(0, request.index) + ' through ' + connectionName + '.' : change);
    }
    if (target && observed?.label) changes.unshift(`Use the verified hosting connection ${observed.label}.`);
    for (const entry of localDependencyReviews.values()) {
      changes.unshift(`Approve ${entry.name} ${entry.approval.contractVersion} for ${app.displayName} in ${environment} before deploying.`);
    }
    if (input.firstAdministrator) changes.unshift('Invite the reviewed first administrator after deployment verification.');
    if (staged) {
      changes.unshift('Deploy the images verified in Staging.');
      if (target !== staged.review.providerTarget) {
        blockers.push({ code: 'provider_authorization_required', message: 'Choose the same verified hosting target used by Staging.' });
      }
    }
    const providerPlan = named && dependencyPlacements.length
      ? { ...named, planHash: hash([named.planHash, dependencyPlacements]) } : named;
    if (!blockers.length) await verifyVolumePins(providerPlan, target, app.slug, blockers);
    if (providerPlan && !prior) {
      for (const { service, placement, omitDevelopmentSettings } of settings.mappings.services) {
        if (placement?.kind === 'omit') changes.push(`Leave ${service} out of this deployment.`);
        if (placement?.kind === 'pre_deploy') changes.push(`Run ${service} before ${placement.consumerService} deploys, using the consumer image and mapped inputs.`);
        if (omitDevelopmentSettings?.length) changes.push(`Omit local settings from ${service}: ${omitDevelopmentSettings.join(', ')}.`);
      }
      for (const service of providerPlan.environments[0]!.services) {
        changes.push(service.port === undefined ? `${service.name} runs as a private background worker.` :
          `${service.name} uses container port ${service.port}.`);
        if (service.bundledPostgres) changes.push(`Connect ${service.name} to ${service.bundledPostgres.service} using its Vault password.`);
        if (service.sharedIdentity) changes.push(`${service.name} reserves Shared Identity. Credentials require a separate binding approval.`);
      }
      for (const { host, service } of providerPlan.environments[0]!.domains) {
        changes.push(host.endsWith('.generated.invalid') ? `Assign a provider address to ${service}.` : `Reserve ${host} for ${service}.`);
      }
      for (const volume of providerPlan.environments[0]!.volumes ?? []) changes.push(`Create ${volume.name} for ${volume.service} at ${volume.mountPath}.`);
    }
    const artifactReceiptId = release && packageRecord?.receipt.id;
    const integrations = await scopedIntegrations(providerPlan, target, app.slug, blockers, changes, artifactReceiptId);
    const appIntegrations = integrations?.evidence;
    const serverFabricPlacement = integrations?.placement;
    if (pinnedFleetUpdate && !blockers.length &&
      (serverFabricPlacement?.appExecutionProfile !== fleetRegistryProfile ||
        serverFabricPlacement.fabricId !== applied?.plan.serverFabricPlacement?.fabricId)) {
      blockers.push({ code: 'precondition_failed', message: 'Review the pinned private images on the fleet that runs this staging app.' });
    }
    const proposed: Plan['proposed'] = release?.source ?? verified ?? source ??
      (serverFabricPlacement?.subject.kind === 'app_environment' && providerPlan ? {
        kind: 'release', releaseId: serverFabricPlacement.subject.releaseId, digest: serverFabricPlacement.servicePlanDigest,
        recipeDigest: serverFabricPlacement.servicePlanDigest, composeDigest: settings.mappings.definitionDigest,
        images: providerPlan.environments[0]!.services.map(({ name, digest }) => ({ service: name, digest })),
      } : undefined);
    const readinessOverrides = new Set(settings.mappings.services.filter(({ healthPath }) => healthPath !== undefined).map(({ service }) => service));
    const plan: Plan = {
      id, digest: 'sha256:' + hash([id, intentDigest, expiresAt, target, providerPlan?.planHash,
        ...(settings.mappings.dependencies?.length ? [settings.mappings.dependencies] : []),
        ...(dependencyPlacements.length ? [dependencyPlacements] : []),
        ...(localDependencyReviews.size ? [[...localDependencyReviews.values()]] : []),
        ...(appIntegrations ? [appIntegrations] : []), ...(serverFabricPlacement ? [serverFabricPlacement] : []), ...(artifactReceiptId ? [artifactReceiptId] : [])]),
      expiresAt, action: 'deploy',
      scope: { installationId, teamId, appId, environment }, approval: 'human', blockers: blockers.slice(0, 100), changes: changes.slice(0, 100),
      ...(input.firstAdministrator ? { firstAdministratorRequested: true } : {}),
      ...(connection ? { targetConnection: connection } : {}),
      ...(serverFabricPlacement ? { serverFabricPlacement } : {}),
      ...(providerPlan ? { services: projection(providerPlan, prior ? 'update' : 'create', readinessOverrides).slice(0, 100) } : {}),
      ...(proposed ? { proposed } : {}), ...(prior && applied?.plan.proposed ? { expected: applied.plan.proposed } : {}),
      review: { rel: 'review', href },
    };
    const review: DeploymentReview = { kind: 'deployment', plan, mappingRevision: settings.revision,
      ...(input.firstAdministrator ? { firstAdministrator: input.firstAdministrator } : {}),
      ...(localDependencyReviews.size ? { localDependencyReviews: [...localDependencyReviews.values()] } : {}),
      ...(staged ? { stagingDeploymentId: staged.record.id, stagingMappingRevision: staged.review.mappingRevision } : {}),
      ...(prior ? { previousDeploymentId: prior.id } : {}), ...(build && verified ? { buildId: build.id } : {}),
      ...(artifactReceiptId ? { artifactReceiptId } : {}),
      ...(appIntegrations ? { appIntegrations } : {}),
      ...(dependencyPlacements.length ? { dependencyPlacements } : {}),
      ...(providerPlan ? { providerPlan } : {}), ...(target ? { providerTarget: target } : {}) };
    if (prior && !pinnedFleetUpdate && !plan.blockers.length) {
      const blocker = await checkImageChange?.(review, personId);
      if (blocker) plan.blockers.push(blocker);
      if (!checkImageChange) plan.blockers.push({ code: 'provider_unavailable', message: 'Reconnect the spoke worker to check staging.' });
    }
    return reserve(review, address, requestKey, intentDigest);
  };
}
