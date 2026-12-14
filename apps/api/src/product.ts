import { spokeImagePreparationWorker } from './spoke-image-preparation.ts';
import { releasePublications } from '@platfolio/deployments/release-publications';
import { bindReleasePublications } from './release-publications.ts';
import { webSessionPath } from '@platfolio/web-session/protocol';
import { webSessionGateway } from './web-session.ts';
import { readFileSync } from 'node:fs';
import { getRequestListener } from '@hono/node-server';
import { validateAgainst, validateResponse } from '@platfolio/api-contract';
import { accountProfiles } from '@platfolio/accounts';
import { avatarAssetPrefix } from '@platfolio/api-contract/avatars';
import { readProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { ImageRollbackResultSchema, ApplyResultSchema, EndpointKeySource, IdentityConfigSchema, JwksIdentityProvider, RailwayRetainedPlacementSchema,
  MarketplaceRecoveryResultSchema, MarketplaceRecoveryPreparedSchema, StateSnapshotSchema,
  RailwayEnvironmentRemovalSchema, RailwayEnvironmentRemovalResultSchema } from '@platfolio/contracts';
import { configuredIdentityMail, customerLaunch, type BootConfig } from '@platfolio/control-plane';
import type { ExtensionDescriptor } from '@platfolio/kernel';
import { MCP_METADATA_PATH, MCP_PATH, productMcp } from '@platfolio/mcp';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { sessionReader } from './operator-session.ts';
import { accountEmailRoutes } from './account-emails.ts';
import { accountProfileRoutes } from './account-profiles.ts';
import { readAvatarAsset } from './avatar-assets.ts';
import { invitationRoutes } from './invitations.ts';
import { describeProblem, productProblem } from './product-problem.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindPublicReader, marketplaceOrigin, publicReaders, toolArguments } from './public-operations.ts';
import { bindTeamOperations } from './team-operations.ts';
import { memberRoutes } from './team-members.ts';
import { bindWorkspaceReaders } from './workspaces.ts';
import { bindWorkspaceConnections } from './workspace-connection.ts';
import { bindWorkspaceReviews } from './workspace-reviews.ts';
import { bindWorkspaceLaunch } from './workspace-launch.ts';
import { bindWorkspaceBootstrap } from './workspace-bootstrap.ts';
import { bindPrivateSetup } from './private-setup.ts';
import { bindSetupMail } from './setup-mail.ts';
import { setupOperations } from './setup-operations.ts';
import { bindHubMarketplacePairing } from './marketplace-pairing.ts';
import { bindMarketplaceEnrollment } from './marketplace-enrollment.ts';
import { bindConnectionDirectory } from './connection-directory.ts';
import { bindHubRailwayReviews } from './hub-railway-reviews.ts';
import { bindMarketplaceConnectionReviews } from './marketplace-connection-reviews.ts';
import { bindReviewApplications } from './review-applications.ts';
import { bindMarketplacePublicationBridge } from './marketplace-publication-bridge.ts';
import { bindMarketplaceListingDecisions, marketplaceDecisionClient } from './marketplace-listing-decisions.ts';
import { bindMarketplaceListingBridge } from './marketplace-listing-bridge.ts';
import { bindMarketplaceAcquisitionBridge } from './marketplace-acquisition-bridge.ts';
import { starterReviews } from '@platfolio/deployments/starter-review';
import { deploymentExecution } from '@platfolio/deployments/execution';
import { appCheckpoints } from '@platfolio/deployments/checkpoints';
import { teamBackups } from '@platfolio/deployments/backups';
import { sourceBuilds } from '@platfolio/deployments/builds';
import type { BuildDispatchInput } from '../../../packages/contracts/src/app-build.ts';
import { bindRecordTool } from './record-tool.ts';
import { HostingVolumeChoicesSchema, ReviewedRedeployResultSchema } from '../../../packages/contracts/src/customer-hosting-commands.ts';
import type { ReadConnection } from '@platfolio/deployments/reviews';
import { bindAppDrafts } from './app-drafts.ts';
import { bindAppEnvironments, bindDeploymentReviews } from './app-environments.ts';
import { bindSpokeAcquisitions } from './spoke-acquisitions.ts';
import { bindSpokeRegistry } from './spoke-registry.ts';
import { bindSpokeRailwayConnection } from './spoke-railway-connection.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { bindSpokeGithubReviews } from './spoke-github-reviews.ts';
import { connectionReviewRoutes } from './connection-reviews.ts';
import { bindSpokeGithubConnection } from './spoke-github-connection.ts';
import { bindSpokeRailwayReviews } from './spoke-railway-reviews.ts';
import { bindBuildArtifacts } from './build-artifacts.ts';
import { bindWorkerProcessing } from './worker-processing.ts';
import { workerProcessing } from '@platfolio/deployments/worker-processing';
import { bindDeploymentReads } from './deployment-reads.ts';
import { bindSearch } from './search.ts';
import { appSecretWorker } from './app-secret-worker.ts';
import { bindAppHandover } from './app-handover.ts';
import { bindServiceDrafts } from './service-drafts.ts';
import { bindSharedServiceBridge } from './shared-service-bridge.ts';
import { bindServiceRelayBridge, startServiceRelayExpiry } from './service-relay-bridge.ts';
import { bindAppDomains } from './app-domains.ts';
import { bindAppHealth } from './app-health.ts';
import { bindAppCheckpoints } from './app-checkpoints.ts';
import { bindTeamBackups } from './team-backups.ts';
import { bindSpokeRecovery } from './spoke-recovery.ts';
import { bindNotificationSettings } from './notification-settings.ts';
import { bindNotificationInbox } from './notification-inbox.ts';
import { startNotificationDelivery } from '@platfolio/accounts/notification-delivery';
import { marketplaceNotificationCatalog, startMarketplaceNotifications } from './marketplace-notifications.ts';
import { startAppAvailability } from './observe-app-availability.ts';
import { bindHubFederation } from './hub-federation.ts';
import { bindAppAccess } from './app-access.ts';

function origin(value: string | undefined): string {
  if (!value) throw new Error('configure the public installation origins before starting the product API');
  const url = new URL(value);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.origin !== value || (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))) {
    throw new Error('installation origins must be HTTPS origins or loopback HTTP origins');
  }
  return url.origin;
}

export function productGateway(config: BootConfig, env: NodeJS.ProcessEnv, fetchKeys: typeof fetch = fetch,
  domainChecks?: Parameters<typeof bindWorkspaceLaunch>[8]): ExtensionDescriptor {
  const apiOrigin = origin(env.PLATFOLIO_API_ORIGIN);
  const siteOrigin = origin(env.PLATFOLIO_SITE_ORIGIN ?? config.cors?.allowedOrigins[0]);
  const id = env.PLATFOLIO_INSTALLATION_ID;
  const artifactOrigin = env.PLATFOLIO_MARKETPLACE_ARTIFACT_ORIGIN && origin(env.PLATFOLIO_MARKETPLACE_ARTIFACT_ORIGIN);
  if (!id) throw new Error('PLATFOLIO_INSTALLATION_ID is required for the product gateway');
  if (!config.role) throw new Error('an explicit installation role is required for the product gateway');
  const read = (name: string) => readFileSync(new URL(`../../../docs/${name}.yaml`, import.meta.url), 'utf8');
  const contract = readProductContract({ openapi: read('openapi'), sitemap: read('sitemap'), mcp: read('mcp') });
  const role = config.role === 'hub' ? 'hub' : 'spoke';
  const customDomainsEnabled = Boolean(role === 'hub' ? config.installation : config.customerLaunch) && env.PLATFOLIO_CUSTOM_DOMAINS !== 'off';
  const backupsEnabled = role === 'spoke' && Boolean(config.customerLaunch) && env.PLATFOLIO_CONTINUOUS_BACKUPS !== 'off';
  const hubSignInAvailable = role === 'spoke' && Boolean(config.customerLaunch && (config.spokeSignInRegistration || config.hubIdentity));
  const sharedServicesEnabled = env.PLATFOLIO_CROSS_SPOKE_SERVICES === 'on' &&
    (role === 'spoke' || Boolean(config.marketplaceEnabled && config.hubBootstrapKey));
  const installation: components['schemas']['Installation'] = {
    id, role, name: role === 'hub' ? 'Platfolio' : 'Private Platfolio', origin: siteOrigin,
    build: config.build.commit,
    capabilities: [...(config.marketplaceEnabled ? ['marketplace' as const] : []), ...(customDomainsEnabled ? ['custom_domains' as const] : []),
      ...(backupsEnabled ? ['continuous_backups' as const] : []), ...(sharedServicesEnabled ? ['cross_spoke_services' as const] : []),
      ...(hubSignInAvailable ? ['hub_sign_in' as const] : [])],
    commerceMode: config.stripeCheckout?.mode ?? 'off',
  };
  if (!validateResponse(contract.api, 'getInstallation', 200, installation).ok) {
    throw new Error('the installation configuration failed the product contract');
  }
  const trust = IdentityConfigSchema.parse({ issuer: config.issuer, audience: new URL(MCP_PATH, apiOrigin).href });
  const verifier = new JwksIdentityProvider({ config: trust, keySource: new EndpointKeySource(trust, fetchKeys, config.jwksUri) });

  return {
    id: 'product-gateways',
    requires: ['store', 'identity', 'email', 'installationDeployment', 'infra'],
    onBoot(context) {
      const teamBindings = bindTeamOperations(contract, context, id, siteOrigin);
      const workspace = bindWorkspaceConnections(contract, context, config, siteOrigin);
      const spokeRailway = bindSpokeRailwayConnection(contract, context, config, siteOrigin, fetchKeys);
      const spokeGithub = bindSpokeGithubConnection(contract, context, config, siteOrigin, apiOrigin, fetchKeys);
      const providerFlow = workspace ?? (spokeRailway && spokeGithub && {
        begin: bindProtectedOperation(contract, context, 'beginConnection', (input) =>
          (input.body as components['schemas']['ConnectionCreate']).integrationId === 'github'
            ? spokeGithub.authorize(input, false) : spokeRailway.authorize(input, false)),
        reauthorize: bindProtectedOperation(contract, context, 'reauthorizeConnection', (input) =>
          input.path.connectionId === 'github' ? spokeGithub.authorize(input, true) : spokeRailway.authorize(input, true)),
        callbackPath: spokeRailway.callbackPath,
        callbackAlias: spokeRailway.callbackAlias,
        callback: (request: Request, provider: string) =>
          provider === 'github' ? spokeGithub.callback(request, provider) : spokeRailway.callback(request, provider),
        close() { spokeRailway.close(); spokeGithub.close(); },
      });
      const connectionReviews = [
        workspace?.connections && bindHubRailwayReviews(contract, context, siteOrigin, id, workspace.connections),
        spokeGithub && bindSpokeGithubReviews(contract, context, siteOrigin, id, spokeGithub),
        spokeRailway && bindSpokeRailwayReviews(contract, context, siteOrigin, id, spokeRailway),
        bindMarketplaceConnectionReviews(contract, context, config, siteOrigin, id, fetchKeys),
      ].filter((binding) => binding !== undefined);
      const launch = workspace && bindWorkspaceLaunch(contract, context, config, siteOrigin, apiOrigin, id, workspace.connections,
        customDomainsEnabled, domainChecks);
      const readHosting: ReadConnection = async (scope) =>
        config.customerLaunch?.teamId === scope.teamId ? await spokeRailway?.status() : undefined;
      const customer = role === 'spoke' && config.customerLaunch;
      const worker = customer && customerLaunch(customer, fetchKeys);
      const processing = customer && workerProcessing(context.store, id, customer.teamId, customer.workerKey);
      const processingIngress = processing && bindWorkerProcessing(contract, processing);
      const checkpointService = customer && worker && appCheckpoints(context.store, id, siteOrigin, customer.teamId, readHosting,
        (input) => worker.call('hosting-app-backups', input), () => context.logger.warn('Could not check the saved app checkpoint.'));
      const checkpoints = checkpointService ? bindAppCheckpoints(contract, context, checkpointService) : undefined;
      const backupService = backupsEnabled && customer && worker && teamBackups(context.store, customer.teamId, id, siteOrigin, readHosting,
        (input) => worker.call('hosting-app-backups', input), () => context.logger.warn('Could not verify team backup coverage.'));
      const backups = backupService ? bindTeamBackups(contract, context, backupService) : undefined;
      const recovery = backupsEnabled && customer && customer.ownerSubject
        ? bindSpokeRecovery(contract, context, id, { issuer: config.issuer, subject: customer.ownerSubject, teamId: customer.teamId }, env, siteOrigin)
        : undefined;
      const domains = worker && customDomainsEnabled ? bindAppDomains(contract, context, worker, id, siteOrigin, readHosting) : undefined;
      const health = worker ? bindAppHealth(contract, context, worker, id, siteOrigin, readHosting) : undefined;
      const checkVolumes: NonNullable<Parameters<typeof bindAppEnvironments>[4]> = async (input) => {
        if (!worker || !customer || customer.teamId !== input.target.teamId) return false;
        const response = await worker.call('hosting-volume-check', input);
        return response.ok && response.body === true;
      };
      const listVolumes: NonNullable<Parameters<typeof bindAppEnvironments>[5]> = async (input) => {
        if (!worker || !customer || customer.teamId !== input.target.teamId) return;
        const response = await worker.call('hosting-volume-choices', input);
        if (response.ok) return HostingVolumeChoicesSchema.safeParse(response.body).data?.map(({ displayName, ...choice }) =>
          ({ ...choice, ...(displayName ? { displayName } : {}) }));
      };
      const sourceWorker = worker && spokeImagePreparationWorker(worker, spokeGithub?.readCompose);
      const builds = customer && sourceWorker && sourceBuilds(context.store, siteOrigin, id, customer.teamId, sourceWorker);
      const requestBuild = (personId: string, path: Record<string, unknown>, input: BuildDispatchInput, key: string) =>
        builds ? builds.request({ personId, teamId: String(path.teamId), appId: String(path.appId), environment: String(path.environment) },
          input, key) : Promise.resolve({ status: 404 as const });
      const buildRoute = builds && bindProtectedOperation(contract, context, 'requestBuild', ({ operator, path, body, headers }) =>
        requestBuild(operator.person.id, path, body as BuildDispatchInput, headers.get('Idempotency-Key')!));
      const listingClient = worker ? marketplaceDecisionClient(contract, worker) : undefined;
      const releaseService = worker ? releasePublications(context.store, siteOrigin, id, {
        ...(artifactOrigin ? { hubRegistry: new URL(artifactOrigin).host } : {}),
        ...(sourceWorker ? { sourceCi: { ...sourceWorker, ...(customer ? { teamId: customer.teamId } : {}) } } : {}),
        ...(listingClient ? { async readVisibility(teamId: string, listingId: string) {
          const result = await listingClient(teamId, { kind: 'visibility-read', listingId });
          return result.body && 'state' in result.body && 'revision' in result.body ? result.body.state : undefined;
        } } : {}),
        async submit(input) {
          const response = await worker.call('marketplace-submit-release', input);
          if (!response.ok) return { status: response.status ?? 503 };
          if (!validateResponse(contract.api, 'acceptPublication', 200, response.body).ok ||
              !response.body || typeof response.body !== 'object' || !('pin' in response.body)) return { status: 503 };
          return { status: 200, release: response.body as components['schemas']['Release'] };
        },
        async checkPublicSource(source) {
          const response = await worker.call('github-public-tag', source);
          if (response.ok && validateAgainst(contract.api,
            { $ref: '#/components/schemas/SourceReleaseMaterials' }, response.body).ok) {
            return response.body as components['schemas']['SourceReleaseMaterials'];
          }
        },
        async checkPublicImage(image) {
          const response = await worker.call('registry-check-public-image', { image });
          return response.ok && response.body === true;
        },
      }) : undefined;
      const publications = releaseService && bindReleasePublications(contract, context, releaseService);
      const listingDecisions = listingClient && publications ? bindMarketplaceListingDecisions(contract, context, id,
        siteOrigin, publications.execution.publishedTarget, listingClient) : undefined;
      const artifactIngress = builds && bindBuildArtifacts(contract, apiOrigin, builds, fetchKeys);
      const deploymentExecutor = customer && worker && deploymentExecution(context.store, siteOrigin, customer.teamId, readHosting, {
        checkVolumes,
        ...(processingIngress ? { reportTarget: { installationId: id, endpoint: apiOrigin + processingIngress.path } } : {}),
        async apply(target, plan) {
          const response = await worker.call('hosting-apply', { target, plan });
          if (response.ok) return ApplyResultSchema.safeParse(response.body).data;
        },
        async redeploy(input) {
          const response = await worker.call('hosting-redeploy-reviewed', input);
          if (response.ok) return ReviewedRedeployResultSchema.safeParse(response.body).data;
        },
        async retainedLifecycle(input) {
          const response = await worker.call('hosting-retained-lifecycle', input);
          if (response.ok) return (input.mode === 'resume' ? StateSnapshotSchema : RailwayRetainedPlacementSchema).safeParse(response.body).data;
          if (response.status !== 409) return;
          const code = (response.detail as { code?: unknown } | undefined)?.code;
          if (code === 'recovery-placement-changed') return 'pin_changed';
          if (code === 'recovery-image-unavailable') return 'registry';
        },
        async removeEnvironment(input) {
          const response = await worker.call('hosting-environment-removal', input);
          if (response.ok) return (input.mode === 'remove' ? RailwayEnvironmentRemovalResultSchema
            : RailwayEnvironmentRemovalSchema).safeParse(response.body).data;
          if (response.status === 409 && (response.detail as { code?: unknown } | undefined)?.code === 'recovery-placement-changed') {
            return 'pin_changed';
          }
        },
        async stage(target, plan, previous, recovery, readOnly) {
          const response = await worker.call('hosting-staging-release', { target, plan, previous,
            ...(recovery ? { recovery } : {}), ...(readOnly ? { readOnly } : {}) });
          if (response.ok) return StateSnapshotSchema.safeParse(response.body).data;
          const code = (response.detail as { code?: unknown } | undefined)?.code;
          if (response.status === 409 && code === 'staging-changed') return 'stale';
          if (response.status === 409 && code === 'existing-volume-changed') return 'volume_changed';
          if (response.status === 409 && code === 'recovery-image-unavailable') return 'registry';
          if (response.status === 409 && code === 'staging-unhealthy') return 'staging_unhealthy';
          if (response.status === 409 && code === 'recovery-writers-running') return 'restore_writers';
          if (response.status === 409 && code === 'recovery-data-mismatch') return 'restore_data';
          if (response.status === 409 && code === 'recovery-placement-changed') return 'stale';
          if (response.status === 409 && code === 'recovery-backup-unavailable') return 'restore_volume';
        },
        async stageBuild(target, plan, previous, readOnly) {
          const response = await worker.call('hosting-stage-build', { target, plan, previous, ...(readOnly ? { readOnly } : {}) });
          if (response.ok) return StateSnapshotSchema.safeParse(response.body).data;
          if (response.status !== 409) return;
          switch ((response.detail as { code?: unknown } | undefined)?.code) {
            case 'staging-changed': return 'staging_changed';
            case 'existing-volume-changed': return 'volume_changed';
            case 'staging-unhealthy': return 'staging_unhealthy';
            case 'recovery-image-unavailable': return 'registry';
          }
        },
        async promote(target, plan, promotion, readOnly) {
          const mode = readOnly ? { readOnly } : {};
          const response = promotion.origin === 'build'
            ? await worker.call('hosting-promote-build', { target, plan, previous: promotion.previous, staged: promotion.staged,
              reviewedStagingPlan: promotion.reviewedStagingPlan, ...mode })
            : await worker.call('hosting-promote-release', { target, plan, previous: promotion.previous, staged: promotion.staged,
              reviewedStagingPlan: promotion.reviewedStagingPlan, bindingVariables: {}, stagedBindingVariables: {}, ...mode });
          if (response.ok) return StateSnapshotSchema.safeParse(response.body).data;
          if (response.status !== 409) return;
          switch ((response.detail as { code?: unknown } | undefined)?.code) {
            case 'staging-changed': return 'staging_changed';
            case 'existing-volume-changed': return 'volume_changed';
            case 'production-changed': return 'pin_changed';
            case 'production-configuration': return 'production_configuration';
            case 'production-unhealthy': return 'production_unhealthy';
            case 'recovery-image-unavailable': return 'registry';
          }
        },
        async rollback(input) {
          const response = await worker.call('hosting-rollback-images', input);
          if (response.ok) return ImageRollbackResultSchema.safeParse(response.body).data;
          if (response.status !== 409) return;
          switch ((response.detail as { code?: unknown } | undefined)?.code) {
            case 'rollback-changed': return 'pin_changed';
            case 'existing-volume-changed': return 'volume_changed';
            case 'rollback-unhealthy': return 'rollback_unhealthy';
            case 'rollback-recovery-required': return 'recovery_required';
            case 'recovery-image-unavailable': return 'registry';
          }
        },
        async restore(input) {
          const response = await worker.call('hosting-recovery-apply', input);
          if (response.ok) return (input.reviewStep === 'apply' ? MarketplaceRecoveryResultSchema : MarketplaceRecoveryPreparedSchema).safeParse(response.body).data;
          if (response.status !== 409) return;
          switch ((response.detail as { code?: unknown } | undefined)?.code) {
            case 'recovery-approval-required': return 'restore_approval';
            case 'recovery-writers-running': return 'restore_writers';
            case 'recovery-backup-unavailable':
            case 'recovery-storage-unsupported': return 'restore_volume';
            case 'recovery-image-unavailable': return 'registry';
            case 'production-unhealthy':
            case 'staging-unhealthy':
            case 'recovery-data-mismatch': return 'restore_data';
            case 'recovery-placement-changed': return 'pin_changed';
          }
        },
        async observe(target) {
          const response = await worker.call('hosting-observe', target);
          if (!response.ok) return false;
          if (response.body === undefined) return;
          return StateSnapshotSchema.safeParse(response.body).data ?? false;
        },
      });
      const reviews = bindWorkspaceReviews(contract, context, config, siteOrigin, id, workspace?.connections, Boolean(deploymentExecutor), launch?.removal, recovery, sharedServicesEnabled);
      const starters = role === 'spoke' ? starterReviews(context.store, siteOrigin, id, spokeGithub?.starter) : undefined;
      const acquisitions = role === 'spoke' ? bindSpokeAcquisitions(contract, context, config, fetchKeys, id, siteOrigin) : undefined;
      const handover = worker ? bindAppHandover(contract, context, id, siteOrigin, worker, readHosting, acquisitions, domains) : undefined;
      const services = role === 'spoke' ? bindServiceDrafts(contract, context, id, siteOrigin, apiOrigin, sharedServicesEnabled,
        customer && worker ? { worker, teamId: customer.teamId, workspaceName: installation.name } : undefined) : undefined;
      const appAccess = worker ? bindAppAccess(contract, context, id, worker, siteOrigin) : undefined;
      const applications = bindReviewApplications(contract, context, connectionReviews, launch, starters, deploymentExecutor || undefined,
        builds || undefined, acquisitions?.retryOperation, domains, checkpointService ? checkpointService.retry : undefined, handover, services, appAccess?.reviews, publications?.execution, listingDecisions?.execution);
      const bootstrap = role === 'hub' ? bindWorkspaceBootstrap(contract, context, config, fetchKeys) : [];
      const enrollment = role === 'hub' && config.marketplaceEnabled && config.hubBootstrapKey
        ? [bindMarketplaceEnrollment(contract, context, config.hubBootstrapKey, apiOrigin),
          bindMarketplaceAcquisitionBridge(contract, context, config.hubBootstrapKey, apiOrigin),
          bindMarketplacePublicationBridge(contract, context.store, config.hubBootstrapKey, apiOrigin, undefined, Date.now, config.artifacts),
        ] : [];
      const pairings = role === 'hub' && config.marketplaceEnabled && config.hubBootstrapKey
        ? bindHubMarketplacePairing(contract, context, config.hubBootstrapKey, apiOrigin) : undefined;
      const listingBridge = role === 'hub' && config.marketplaceEnabled && config.hubBootstrapKey
        ? bindMarketplaceListingBridge(contract, context.store, config.hubBootstrapKey, apiOrigin) : [];
      const sharedServiceBridge = role === 'hub' && sharedServicesEnabled && config.hubBootstrapKey
        ? bindSharedServiceBridge(contract, context, config.hubBootstrapKey, apiOrigin) : undefined;
      const serviceRelay = sharedServiceBridge && config.hubBootstrapKey
        ? bindServiceRelayBridge(contract, context, config.hubBootstrapKey, apiOrigin) : [];
      const stopRelayExpiry = serviceRelay.length ? startServiceRelayExpiry(context.store.serviceRelay,
        () => context.logger.warn('Could not clear expired service relay payloads. Will retry.')) : undefined;
      const setupJournal = setupOperations(context, id, siteOrigin, config.customerLaunch?.teamId);
      const federation = bindHubFederation(contract, context, config, id, siteOrigin, setupJournal, fetchKeys);
      const registry = bindSpokeRegistry(contract, context, config, fetchKeys, setupJournal);
      const drafts = role === 'spoke' ? bindAppDrafts(contract, context, id, siteOrigin, {
        readCompose: spokeGithub?.readCompose, verifyAcquisition: acquisitions?.verify,
      }, starters) : undefined;
      const appEnvironments = drafts && bindAppEnvironments(contract, context, drafts.inspect,
        async (scope, connectionId) => {
          if (connectionId !== 'railway' || config.customerLaunch?.teamId !== scope.teamId) return false;
          return (await spokeRailway?.status())?.status === 'verified';
        }, checkVolumes, listVolumes, worker ? appSecretWorker(worker) : undefined, domains);
      const deployment = drafts && bindDeploymentReviews(contract, context, siteOrigin, id, readHosting,
        deploymentExecutor ? deploymentExecutor.previewRedeploy : undefined, async (scope, receiptId) => {
          const retained = await acquisitions?.readRetention(scope, receiptId);
          return retained?.status === 200 && retained.body.status === 'verified_offline';
        }, deploymentExecutor ? deploymentExecutor.previewImageChange : undefined, checkVolumes,
        deploymentExecutor ? deploymentExecutor.previewRollback : undefined,
        deploymentExecutor ? deploymentExecutor.previewRestore : undefined,
        deploymentExecutor ? deploymentExecutor.previewRetainedLifecycle : undefined);
      const records = { prepareApp: drafts?.prepareTool, setHostingMappings: appEnvironments?.saveTool,
        setOpenAppDestination: appEnvironments?.openAppTool,
        requestBuild: builds ? bindRecordTool(contract, 'requestBuild', (args, personId) =>
          requestBuild(personId, args, args.input as BuildDispatchInput, String(args.requestKey))) : undefined,
        retainRelease: acquisitions?.retainTool, retryOperation: acquisitions?.retryTool,
        planEnvironmentChange: deployment?.tool, planSpokeChange: reviews.removalTool, cancelOperation: applications.cancelTool, planDomain: domains?.tool,
        planServicePublication: services?.publication?.tool, planBindingChange: services?.placement?.tool,
        draftRelease: publications?.draftTool, planPublication: publications?.planTool,
        planListingVisibility: listingDecisions?.planVisibilityTool, planCoverage: listingDecisions?.planCoverageTool };
      const setup = bindPrivateSetup(contract, context, config, siteOrigin, apiOrigin, fetchKeys, setupJournal, registry?.status);
      const connectionReaders = bindConnectionDirectory(contract, context, config, id, workspace?.connections, setup, spokeRailway, spokeGithub);
      const mail = bindSetupMail(contract, context, config, setupJournal, fetchKeys, () => setup?.invalidate());
      const operationReader = bindOperatorReader(contract, context, 'getOperation', async (personId, { path }, operator) => {
        const operationId = String(path.operationId);
        return await setupJournal.read(personId, operationId) ?? (builds ? await builds.read(personId, operationId) : undefined) ??
          await applications.readOperation(personId, operationId, operator?.claims.clientId === 'platfolio-web') ?? await health?.read(personId, operationId) ??
          (checkpointService ? await checkpointService.readOperation(personId, operationId) : undefined) ??
          (backupService ? await backupService.readOperation(personId, operationId) : undefined) ?? await recovery?.readOperation(personId, operationId) ??
          await drafts?.readOperation(personId, operationId) ?? await acquisitions?.readOperation(personId, operationId) ?? { status: 404 };
      });
      const deploymentReaders = role === 'spoke' ? bindDeploymentReads(contract, context, id,
        deploymentExecutor || undefined, builds || undefined) : [];
      const publicOperations = publicReaders(context, installation, acquisitions?.browse);
      const notificationCatalog = marketplaceNotificationCatalog(contract, publicOperations);
      const notificationSettings = bindNotificationSettings(contract, context, config, notificationCatalog.listing, fetchKeys);
      const profiles = accountProfiles(context.store, siteOrigin, {
        listing: notificationCatalog.listing, origin: () => marketplaceOrigin(contract, installation, acquisitions?.browse),
      });
      publicOperations.getPublicPerson = ({ path }) => profiles.published(String(path.handle));
      const notificationInbox = bindNotificationInbox(contract, context, id, siteOrigin, role === 'hub', notificationCatalog,
        config.customerLaunch?.teamId);
      const notificationDirectory = configuredIdentityMail(config, fetchKeys)?.directory;
      const stopNotificationDelivery = notificationDirectory && startNotificationDelivery({ store: context.store,
        directory: notificationDirectory, transport: context.email, project: notificationInbox.forDelivery },
      () => context.logger.warn('Could not process notification email. Will check the queue again.'));
      const stopMarketplaceNotices = (role === 'hub' || acquisitions?.browse) && startMarketplaceNotifications(context.store.notificationInbox,
        notificationCatalog, () => context.logger.warn('Could not refresh marketplace notifications. Will retry.'));
      const stopAvailability = customer && worker && startAppAvailability(context.store, customer.teamId, async (target) => {
        const response = await worker.call('hosting-observe', { ...target, settledOnly: true });
        return response.ok ? StateSnapshotSchema.safeParse(response.body).data : undefined;
      }, () => context.logger.warn('Could not refresh app availability. Will retry.'));
      const search = bindSearch(contract, context, installation, siteOrigin, acquisitions?.browse ? config.customerLaunch?.teamId : undefined,
        publicOperations.listPlatforms!, acquisitions?.browse);
      const operatorReaders = new Map([...teamBindings.routes, ...bindWorkspaceReaders(contract, context, config, siteOrigin, fetchKeys),
        ...(setup?.readers ?? []), ...connectionReaders, ...(registry?.readers ?? []),
        operationReader, search, notificationInbox.list, ...deploymentReaders, ...(drafts?.readers ?? []), ...(appEnvironments?.readers ?? []), ...(domains ? [domains.reader] : []),
        ...(acquisitions?.readers ?? []), ...(handover ? [handover.reader] : []), ...(services ? [services.reader] : []),
        ...(publications?.readers ?? []), ...(listingDecisions?.readers ?? []), ...(services?.publication?.readers ?? []), ...(services?.requests?.readers ?? []), ...(sharedServiceBridge?.readers ?? []),
        ...(checkpoints?.readers ?? []), ...(backups ? [backups.reader] : []), ...(launch?.readers ?? []),
        ...(appAccess?.readers ?? []), reviews.reader]
        .filter(({ operation }) => operation.installation === 'both' || operation.installation === role)
        .map((reader) => [reader.name, reader]));
      const readers = new Map(Object.entries(publicOperations)
        .map(([operation, handler]) => [operation, bindPublicReader(contract, operation, handler)] as const)
        .filter(([, binding]) => binding.operation.installation === 'both' || binding.operation.installation === role));
      const publishedTools = Object.entries(contract.tools).flatMap(([name, tool]) => {
        const reader = readers.get(tool.operationId);
        const operatorReader = operatorReaders.get(tool.operationId);
        const previews = connectionReviews.filter(({ operationId }) => operationId === tool.operationId);
        const domainPreview = tool.operationId === 'planSpokeDomain' ? launch?.domainPreview : undefined;
        const record = records[tool.operationId as keyof typeof records];
        if (tool.audience !== 'product' || (!reader && !operatorReader && !previews.length && !domainPreview && !record) ||
          (tool.installation !== role && tool.installation !== 'both')) return [];
        const operation = contract.operations.get(tool.operationId)!;
        return [{ ...tool, name, capability: operation.policy.capability, requiresOperator: Boolean(operatorReader || previews.length || domainPreview || record),
          invoke: async (args: Record<string, unknown>, operatorId?: string) => {
            const preview = domainPreview ?? previews.find((binding) => binding.matches(args.input))?.tool;
            if ((previews.length || record || operatorReader && operatorReader.name !== operationReader.name) && setup && !await setup.admitted().catch(() => false)) {
              return { result: { ok: false, problem: describeProblem(503, 'The private workspace owner must verify its mail relay first') }, isError: true };
            }
            const input = toolArguments(tool.argumentBindings, args);
            const reply = preview ? await preview(args, operatorId) : record ? await record(args, operatorId) : reader ? await reader.call(input) : operatorId && operatorReader
              ? await operatorReader.call(operatorId, input)
              : { status: 403, body: describeProblem(403) };
            return reply.status >= 200 && reply.status < 300
              ? { result: { ok: true, result: reply.body }, isError: false }
              : { result: { ok: false, problem: reply.body }, isError: true };
          },
        }];
      });
      const mcp = productMcp({
        apiOrigin,
        issuer: config.issuer,
        allowedOrigins: config.cors?.allowedOrigins ?? [],
        tools: publishedTools,
        authorize: async (credential) => {
          const result = await verifier.verifyAccessToken(credential);
          if (!result.ok || result.claims.audience.length !== 1) return;
          const { claims } = result;
          const known = claims.scope.includes('platfolio.user')
            ? await context.store.getPersonByIdentity(claims.issuer, claims.subject) : undefined;
          return { clientId: result.claims.clientId, scopes: result.claims.scope,
            ...(known?.ok && known.value.kind === 'human' ? { extra: { operatorId: known.value.id } } : {}),
            expiresAt: Date.parse(result.claims.expiresAt) / 1000 };
        },
      });
      const app = new Hono();
      const webSessions = webSessionGateway(env);
      if (webSessions) app.route(webSessionPath, webSessions.app);
      const session = sessionReader(contract, context, id);
      const setupRoutes = [...mail, ...setup?.routes ?? []];
      if (setup) {
        const initialPaths = new Set([session.path, ...setupRoutes.map(({ path }) => path), ...Array.from(readers.values(), ({ path }) => path)]);
        app.use(contract.base + '/*', async ({ req }, next) => {
          const available = initialPaths.has(req.path) || req.path.startsWith(contract.base + '/operations/') ||
            await setup.admitted().catch(() => false);
          if (!available) return productProblem(503, 'The private workspace owner must verify its mail relay first');
          return next();
        });
      }
      for (const route of [teamBindings.update, ...invitationRoutes(contract, context, siteOrigin),
        ...memberRoutes(contract, context), ...accountProfileRoutes(contract, context, profiles), ...accountEmailRoutes(contract, context, config),
        ...notificationSettings, notificationInbox.mark,
        ...(providerFlow ? [providerFlow.begin, providerFlow.reauthorize] : []), ...(spokeRailway ? [spokeRailway.setToken] : []), ...reviews.routes, applications.route, ...(launch?.routes ?? []),
        ...connectionReviewRoutes(contract, context, connectionReviews), ...(deploymentExecutor || appAccess ? [applications.retry] : []),
        ...(deploymentExecutor ? [applications.cancel] : []),
        ...(buildRoute && artifactIngress ? [buildRoute, artifactIngress] : []),
        ...(processingIngress ? [processingIngress] : []),
        ...(drafts?.routes ?? []), ...(appEnvironments?.routes ?? []), ...(appAccess?.routes ?? []), ...(domains?.routes ?? []), ...(health ? [health.request] : []),
        ...(deployment ? [deployment.route] : []),
        ...(services ? [services.route, ...services.providerSetup] : []), ...(services?.peer ? [services.peer] : []), ...(services?.placement ? [services.placement.route] : []),
        ...(publications?.routes ?? []), ...(listingDecisions?.routes ?? []), ...(services?.publication ? [services.publication.route] : []), ...(services?.requests?.routes ?? []),
        ...(acquisitions?.routes ?? []), ...(handover?.routes ?? []), ...(registry?.routes ?? []), ...(checkpoints ? [checkpoints.request] : []),
        ...(backups ? [backups.route] : []), ...(recovery?.routes ?? []),
        ...bootstrap, ...enrollment, ...(pairings?.browser ?? []), ...(sharedServiceBridge?.routes ?? []), ...setupRoutes, ...federation]) {
        app.on(route.method, route.path, ({ req }) => route.request(req.raw, { path: req.param(), query: req.query() }));
      }
      for (const route of pairings?.bridge ?? []) app.on(route.method, route.path, bodyLimit({ maxSize: 4096, onError: () => productProblem(400) }),
        ({ req }) => route.request(req.raw, { path: req.param(), query: req.query() }));
      for (const route of listingBridge) app.on(route.method, route.path, bodyLimit({ maxSize: 12_288, onError: () => productProblem(400) }),
        ({ req }) => route.request(req.raw, { path: req.param(), query: req.query() }));
      for (const route of serviceRelay) app.on(route.method, route.path, bodyLimit({ maxSize: 40_960, onError: () => productProblem(400) }),
        ({ req }) => route.request(req.raw, { path: req.param(), query: req.query() }));
      if (providerFlow) {
        app.get(providerFlow.callbackPath, ({ req }) => providerFlow.callback(req.raw, req.param('integrationId') ?? ''));
        app.get(providerFlow.callbackAlias, ({ req }) => providerFlow.callback(req.raw, 'railway'));
      }
      app.get(avatarAssetPrefix + '/:id', ({ req }) => readAvatarAsset(context, req.raw, req.param('id') ?? ''));
      app.get(session.path, (request) => session.read(request.req.raw));
      app.post(teamBindings.create.path, ({ req }) => teamBindings.create.handle(req.raw));
      for (const binding of operatorReaders.values()) {
        app.get(binding.path, ({ req }) => binding.request(req.raw, { path: req.param(), query: req.query() }));
      }
      for (const reader of readers.values()) {
        app.get(reader.path, async ({ req }) => {
          const reply = await reader.call({ path: req.param(), query: req.query() });
          return Response.json(reply.body, { status: reply.status, headers: {
            'Cache-Control': 'no-store',
            'Content-Type': reply.status === 200 ? 'application/json' : 'application/problem+json',
          } });
        });
      }
      app.get(MCP_METADATA_PATH, (request) => request.json(mcp.metadata));
      app.all(MCP_PATH, (request) => mcp.handle(request.req.raw));
      const listener = getRequestListener(app.fetch, { overrideGlobalObjects: false });
      const dispose = [contract.base, avatarAssetPrefix, MCP_PATH, MCP_METADATA_PATH, ...(webSessions ? [webSessionPath] : []), ...(providerFlow ? [providerFlow.callbackAlias] : [])]
        .map((prefix) => context.server.mountGateway(prefix, listener));
      const pruneConnections = workspace && setInterval(() => workspace.connections?.prune(), 30_000);
      pruneConnections?.unref();
      return async () => {
        clearInterval(pruneConnections);
        launch?.close();
        providerFlow?.close();
        for (const unmount of dispose) unmount();
        if (deploymentExecutor) await deploymentExecutor.close();
        if (checkpointService) await checkpointService.close();
        if (backupService) await backupService.close();
        if (builds) await builds.close();
        if (releaseService) await releaseService.close();
        if (stopAvailability) await stopAvailability();
        if (stopMarketplaceNotices) await stopMarketplaceNotices();
        if (stopNotificationDelivery) await stopNotificationDelivery();
        if (stopRelayExpiry) await stopRelayExpiry();
        await Promise.all([services?.requests?.close(), services?.placement?.close()]);
        await webSessions?.close();
        await mcp.close();
      };
    },
  };
}
