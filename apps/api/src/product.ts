import { bindSupportEmbed } from './support-embed.ts';
import { bindFeedbackHandoffs } from './feedback-handoffs.ts';
import { stripeCoverage } from '../../control-plane/src/stripe-coverage.ts';
import { bindCommerceWebhooks } from './commerce-webhooks.ts';
import { bindSupportAgent } from './support-agent.ts';
import { supportWorkerClient } from '../../control-plane/src/support-worker-client.ts';
import { bindSupportDrafts } from './support-drafts.ts';
import { bindCommerceSellerReviews } from './commerce-seller-reviews.ts';
import { bindSupportReviews } from './support-reviews.ts';
import { bindFeedbackReporter } from './feedback-reporter.ts';
import { feedbackFileLimit } from '@platfolio/contracts';
import { bindContributorRecognition } from './contributor-recognition.ts';
import { bindCommerceRenewals } from './commerce-renewals.ts';
import { bindSupportTriage } from './support-triage.ts';
import { bindCommerceSeller } from './commerce-seller.ts';
import { bindCommerceOrders } from './commerce-orders.ts';
import { marketplaceCheckout } from '../../control-plane/src/marketplace-checkout.ts';
import { developmentSubscriptions } from '../../control-plane/src/development-subscriptions.ts';
import { stripeDevelopment, type StripeDevelopment } from '../../control-plane/src/stripe-development.ts';
import { stripeCheckout, stripeConnection } from '../../control-plane/src/stripe-checkout.ts';
import { stripeCatalog } from '../../control-plane/src/stripe-catalog.ts';
import { stripeConnect } from '../../control-plane/src/stripe-connect.ts';
import { scoped } from '../../control-plane/src/capabilities.ts';
import { bindSupportPriority } from './support-priority.ts';
import { bindTeamPriority } from './team-priority.ts';
import { publicProposalReaders } from './public-proposals.ts';
import { enablePriorityCreditProgram, enrollStagingPriorityTeam } from './staging-platform-store.ts';
import { isPlatformCatalogOperation, loadStagingPlatform, stagingCheckoutPublication, stagingPlatformBrowsePath, stagingPlatformIntake, stagingPlatformReader } from './staging-platform.ts';
import { bindFleetCertificateReviews } from './fleet-certificate-reviews.ts';
import { createDelegatedFleetApps } from './delegated-fleet-apps.ts';
import { fleetRegistryCheckPath, fleetRegistryToken } from '../../../packages/contracts/src/fleet-registry-pull.ts';
import { matchesWorkerCredential } from '@platfolio/kernel';
import { bindDelegatedFleetInputs } from './delegated-fleet-inputs.ts';
import type { MarketplaceExtensionRequest } from '@platfolio/workspaces/marketplace-enrollment';
import { bindSharedFleetApps } from './shared-fleet-apps.ts';
import { bindSharedFleetDelegationRelay } from './shared-fleet-delegation-relay.ts';
import { bindSharedFleetReviews } from './shared-fleet-reviews.ts';
import { sharedServerInstallerRoutes } from './shared-server-installer.ts';
import { sharedServerFleetBridge } from './shared-server-fleet-bridge.ts';
import { bindSharedServerFleet } from './shared-server-fleet.ts';
import { productContributionPolicy } from './product-contribution.ts';
import { catalogRequestBody, configureMarketplaceCatalogs, marketplaceCatalogProviders } from './marketplace-catalog-providers.ts';
import { catalogImportBodyLimit, configuredStagingCatalogs, stagingCatalogNamespace, stagingCatalogPolicy } from '../../../packages/integration-marketplace/src/staging-catalog-candidate.ts';
import { cloudflareRunnerOAuth } from './cloudflare-runner-oauth.ts';
import { marketplaceDnsChoices, runnerDnsRuntime } from './runner-dns-runtime.ts';
import { runnerDnsVault } from './runner-dns-vault.ts';
import { runnerNativeTrust } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { runnerIntegrationScope, verifyRunnerPublishers } from './server-native-release.ts';
import { bindManagedServerRunners } from './managed-server-runners.ts';
import { bindServerRunners, configureServerRunnerKey } from './server-runners.ts';
import { appBucketInputs, appIntegrationEvidence, appProviderProblem, isR2Input, type AppIntegrationEvidence } from '../../../packages/contracts/src/app-provider-integrations.ts';
import type { HostingTarget } from '../../../packages/contracts/src/customer-hosting-commands.ts';
import type { InfraPlan } from '../../../packages/contracts/src/infra.ts';
import type { DeploymentReview, ReviewAppIntegrations } from '../../../packages/deployments/src/deployment-reviews.ts';
import { codexRuntimeDriver } from './codex-runtime-driver.ts';
import { privateIntegrationNpmIntake } from './private-integration-npm.ts';
import { installationIntegrationDriver } from './installation-integration-driver.ts';
import { beginScopedGithubWorkflow, scopedCustomerProviderRoute } from './scoped-provider-route.ts';
import { bindScopedRailwayAuthorization } from '../../control-plane/src/scoped-installation-authorization.ts';
import { bindGithubMarketplaceRuntime } from '../../control-plane/src/github-marketplace.ts';
import { sandboxIntegrationDriver } from '../../../packages/kernel/src/integration-sandbox.ts';
import { bindIntegrationMarketplace } from './integration-marketplace.ts';
import { cordisIntegrationDriver, runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import { stagingArtifactReader } from '../../../packages/integration-marketplace/src/staging-artifact-read.ts';
import { configuredStagingCandidates, stagingCandidatePolicy } from '../../../packages/integration-marketplace/src/staging-candidate.ts';
import { catalogSigners, githubIntegrationProvenance } from '../../../packages/integration-marketplace/src/release-provenance.ts';
import { productCapabilities } from './gateway-capabilities.ts';
import { createProductMcp } from './product-mcp.ts';
import { spokeImagePreparationWorker } from './spoke-image-preparation.ts';
import { releasePublications } from '@platfolio/deployments/release-publications';
import { bindHubPublishing, bindReleasePublications } from './release-publications.ts';
import { bindTaggedPlatformAutomation, hubPlatformPublication } from './hub-platform-publication.ts';
import { webSessionPath } from '@platfolio/web-session/protocol';
import { webSessionGateway } from './web-session.ts';
import { readFileSync } from 'node:fs';
import { getRequestListener } from '@hono/node-server';
import { withStagingArtifactTimeout } from './staging-artifact-http.ts';
import { stagingDeliveryJournal, stagingDeliveryReconciler } from './staging-delivery.ts';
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
import { MCP_METADATA_PATH, MCP_PATH } from '@platfolio/mcp';
import { Hono } from 'hono';
import { productRouteRegistry } from './product-http.ts';
import { sessionReader } from './operator-session.ts';
import { accountEmailRoutes } from './account-emails.ts';
import { accountProfileRoutes } from './account-profiles.ts';
import { readAvatarAsset } from './avatar-assets.ts';
import { invitationRoutes } from './invitations.ts';
import { productProblem } from './product-problem.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindPublicReader, marketplaceOrigin, publicReaders } from './public-operations.ts';
import { bindTeamOperations } from './team-operations.ts';
import { memberRoutes } from './team-members.ts';
import { bindWorkspaceReaders } from './workspaces.ts';
import { bindWorkspaceConnections } from './workspace-connection.ts';
import { bindWorkspaceReviews } from './workspace-reviews.ts';
import { bindWorkspaceLaunch } from './workspace-launch.ts';
import { bindManagedWorkspaceUpdates } from './managed-workspace-updates.ts';
import { bindWorkspaceUpdateAvailability } from './workspace-update-availability.ts';
import { bindWorkspaceBootstrap } from './workspace-bootstrap.ts';
import { bindLocalServerOwnerSetup } from './server-owner-setup.ts';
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
import { HostingVolumeChoicesSchema, PrivateRegistryReleaseStatusSchema, ReviewedRedeployResultSchema } from '../../../packages/contracts/src/customer-hosting-commands.ts';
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
import { identityProviderReadiness } from './service-identity-provider.ts';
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
  if (!config.role) throw new Error('Set PLATFOLIO_DEPLOY_PROFILE to start the product gateway');
  const read = (name: string) => readFileSync(new URL(`../../../design/${name}.yaml`, import.meta.url), 'utf8');
  const contract = readProductContract({ openapi: read('openapi'), sitemap: read('sitemap'), mcp: read('mcp') });
  const acceptsProductContribution = productContributionPolicy(contract);
  const trust = IdentityConfigSchema.parse({ issuer: config.issuer, audience: new URL(MCP_PATH, apiOrigin).href });
  const verifier = new JwksIdentityProvider({ config: trust, keySource: new EndpointKeySource(trust, fetchKeys, config.jwksUri) });

  return {
    id: 'product-gateways',
    requires: ['gatewayProfile', 'store', 'identity', 'email', 'infra', 'deploymentDependencies'],
    async onBoot(context) {
      const { has, bind, permits, hostsMarketplace, launchesWorkspaces, hostsApps, localHosting,
        hubBridgeKey, marketplaceBridgeKey, customDomainsEnabled, backupsEnabled, sharedServicesEnabled, installation } =
        productCapabilities(context.gatewayProfile.profile, contract, config, env, id, siteOrigin);
      const teamBindings = bindTeamOperations(contract, context, id, siteOrigin);
      const workspace = bind('workspace-launch', () => bindWorkspaceConnections(contract, context, config, siteOrigin, env));
      const spokeRailway = bind('local-connections', () => bindSpokeRailwayConnection(contract, context, config, siteOrigin, fetchKeys, id));
      const spokeGithub = bind('local-connections', () => bindSpokeGithubConnection(contract, context, config, siteOrigin, apiOrigin, fetchKeys));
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
        bind('marketplace-spoke', () => bindMarketplaceConnectionReviews(contract, context, config, siteOrigin, id, fetchKeys)),
      ].filter((binding) => binding !== undefined);
      const launch = workspace && bindWorkspaceLaunch(contract, context, config, siteOrigin, apiOrigin, id, workspace.connections,
        customDomainsEnabled, domainChecks, fetchKeys);
      const customer = localHosting;
      const worker = customer && customerLaunch(customer, fetchKeys);
      const readServerConnection = async (teamId: string, appId?: string) =>
        teamId === customer?.teamId ? fleetApps?.connection(appId) : undefined;
      const readHosting: ReadConnection = async (scope, connectionId = 'railway') => {
        if (customer?.teamId !== scope.teamId) return;
        if (connectionId === 'server') return readServerConnection(scope.teamId, scope.appId);
        if (connectionId === 'railway') return spokeRailway?.status();
      };
      async function checkFleetVault(plan: InfraPlan): Promise<components['schemas']['Issue'] | undefined> {
        if (plan.provider !== 'server' || !plan.environments.some(environment =>
          environment.databases.some(database => database.kind === 'postgres'))) return;
        const response = await worker?.call('setup', { vaultOnly: true, identityPolicy: true });
        const status = response?.ok ? (response.body as { fleetPostgresPolicy?: unknown } | null)?.fleetPostgresPolicy : undefined;
        if (status === 'ready') return;
        if (status === 'stale') return { code: 'provider_authorization_required',
          message: 'The workspace Vault worker lacks permission for managed PostgreSQL. Verify Vault access, then request a fresh deployment review.',
          next: { rel: 'verify_vault', href: new URL('/dashboard/setup?repairVault=1', siteOrigin).href } };
        if (status === 'sealed' || status === 'uninitialized' || status === 'setup-required') {
          return { code: 'precondition_failed',
            message: 'Secret storage is not ready. Check Vault in workspace setup, then request a fresh deployment review.',
            next: { rel: 'vault_setup', href: new URL('/dashboard/setup', siteOrigin).href } };
        }
        return { code: 'provider_unavailable', message: 'Platfolio could not check the workspace Vault. Wait for the installation worker and Vault to be ready, then review again.' };
      }
      const reviewAppIntegrations: ReviewAppIntegrations = async (target, plan, receiptId) => {
        const blocker = await checkFleetVault(plan);
        if (blocker) return { blocker };
        const selected = plan.provider === 'server' ? await fleetApps?.review(target, plan, receiptId) : undefined;
        if (plan.provider === 'server' && !selected) return { blocker: { code: 'provider_unavailable',
          message: 'Select an approved Server fleet with eligible capacity for this environment.' } };
        if (selected && 'blocker' in selected) return selected;
        if (!appBucketInputs(plan).length) return selected ?? { evidence: {} };
        if (plan.provider === 'railway') {
          const railway = await worker?.call('hosting-app-provider', { adapter: 'railway', mode: 'preview', target, plan });
          if (!railway?.ok) return { blocker: { code: 'unsupported_capability',
            message: 'Enable a Railway release that supports reviewed R2 attachment.' } };
        }
        const response = await worker?.call('hosting-app-provider', { adapter: 'cloudflare', mode: 'preview', target, plan });
        const bucket = response?.ok && appIntegrationEvidence.safeParse(response.body).data?.r2;
        if (!bucket) {
          const problem = !response?.ok && appProviderProblem.safeParse(response?.detail).data;
          return { blocker: { code: 'provider_authorization_required',
            message: problem ? problem.message : 'Enable Cloudflare and authorize the exact R2 bucket for this app environment.' } };
        }
        return { ...selected, evidence: { ...selected?.evidence, r2: bucket } };
      };
      async function serverApp(mode: 'apply' | 'observe' | 'redeploy' | 'rollback-check' | 'rollback' | 'remove', target: HostingTarget, plan: InfraPlan, review?: DeploymentReview) {
        return fleetApps?.execute(mode, target, plan, review);
      }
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
      const integrationAttestationToken = env.PLATFOLIO_INTEGRATION_ATTESTATION_TOKEN;
      const integrationReviewer = env.PLATFOLIO_HUB_INTEGRATION_REVIEWER_SUBJECT;
      const integrationRunnerOrigin = env.PLATFOLIO_INTEGRATION_RUNNER_ORIGIN;
      const integrationRunnerToken = env.PLATFOLIO_SANDBOX_RUNNER_TOKEN;
      let sandbox: ReturnType<typeof sandboxIntegrationDriver> | undefined;
      if (env.PLATFOLIO_INTEGRATION_MARKETPLACE === 'on' && installation.role === 'spoke' && integrationRunnerOrigin && integrationRunnerToken) {
        try {
          sandbox = sandboxIntegrationDriver({ origin: integrationRunnerOrigin, token: integrationRunnerToken });
        } catch {
          context.logger.warn('The runtime integration runner configuration is invalid.');
        }
      }
      let nativeArtifactRequest = fetchKeys;
      const stagingCandidates = (() => {
        const input = env.PLATFOLIO_STAGING_INTEGRATION_POLICY;
        if (installation.role !== 'hub' || !input) return;
        try {
          const policy = stagingCandidatePolicy.parse(JSON.parse(input));
          if (policy.apiOrigin !== apiOrigin || policy.installationId !== id) return;
          const publishers = runnerNativeTrust(env.PLATFOLIO_SERVER_RUNNER_BOOTSTRAP)?.publishers;
          if (!publishers || publishers[0]?.id === policy.nativePublisherKeyId ||
              !publishers.slice(1).some(publisher => publisher.id === policy.nativePublisherKeyId &&
                new URL(publisher.origin).href.replace(/\/$/, '') === policy.artifactBase.replace(/\/$/, ''))) {
            context.logger.warn('The staging candidate requires a dedicated native publisher for its artifact origin.');
            return;
          }
          nativeArtifactRequest = stagingArtifactReader(policy.artifactBase,
            env.PLATFOLIO_STAGING_CANDIDATE_READ_ACCESS_KEY, env.PLATFOLIO_STAGING_CANDIDATE_READ_SECRET_KEY, fetchKeys);
          return configuredStagingCandidates(policy, nativeArtifactRequest);
        } catch {
          context.logger.warn('The staging integration candidate policy is invalid.');
        }
      })();
      const catalogConfig = (() => {
        if (installation.role !== 'hub') return;
        try {
          return { catalog: configureMarketplaceCatalogs(env.PLATFOLIO_CATALOG_INTEGRATION_SETTINGS, id,
            context.store.config.connectionString, env.PLATFOLIO_STAGING_CATALOG_SETTINGS),
            signers: catalogSigners.parse(JSON.parse(env.PLATFOLIO_CATALOG_INTEGRATION_SIGNERS || '{}')) };
        } catch {
          context.logger.warn('Invalid configuration for marketplace catalog providers.');
        }
      })();
      const stagingCatalogs = (() => {
        if (installation.role !== 'hub' || !env.PLATFOLIO_STAGING_CATALOG_POLICY) return;
        try {
          const policy = stagingCatalogPolicy.parse(JSON.parse(env.PLATFOLIO_STAGING_CATALOG_POLICY));
          if (policy.installationId === id && policy.apiOrigin === apiOrigin) return configuredStagingCatalogs(policy, fetchKeys);
        } catch {
          context.logger.warn('Invalid staging marketplace catalog policy.');
        }
      })();
      const integrationRuntime = env.PLATFOLIO_INTEGRATION_MARKETPLACE === 'on'
        ? runtimeIntegrations(context.store.runtimeIntegrations, { trusted: { api: cordisIntegrationDriver(catalogConfig?.catalog.settings, catalogConfig?.catalog.prepare), ...(customer ? {
          'installation-worker': installationIntegrationDriver(customer, fetchKeys),
        } : {}), ...(config.supportWorker ? { 'support-worker': codexRuntimeDriver(config.supportWorker, fetchKeys) } : {}) },
          sandbox: sandbox ? { api: sandbox, 'installation-worker': sandbox, 'support-worker': sandbox } : {} },
          () => context.logger.warn('Could not dispose a runtime integration binding.'),
          artifact => acceptsProductContribution(artifact.evidence.manifest),
          candidate => stagingCatalogNamespace(candidate.receiptId) ? stagingCatalogs?.allows(candidate) === true : stagingCandidates?.allows(candidate) === true) : undefined;
      const catalogProviders = integrationRuntime && installation.role === 'hub'
        ? marketplaceCatalogProviders(context, integrationRuntime, stagingCatalogs && {
          teamId: stagingCatalogs.policy.teamId, catalogs: Object.keys(stagingCatalogs.policy.signers),
          accessKey: env.PLATFOLIO_STAGING_CATALOG_ACCESS_KEY,
        }) : undefined;
      const runnerSigningKey = env.PLATFOLIO_SERVER_RUNNER_SIGNING_KEY;
      const exchange = worker ? async (input: MarketplaceExtensionRequest) => {
        const outcome = await worker.call('marketplace-extension-bridge', input);
        return outcome.ok ? { status: input.method === 'POST' && input.path.endsWith('/offers') ? 201 : 200, body: outcome.body }
          : { status: outcome.status ?? 503 };
      } : undefined;
      const verifyPrivateImages = async (images: string[]) => {
        const response = await worker?.call('registry-fleet-verify', { images });
        const value = response?.ok && (response.body as { origin?: unknown } | undefined)?.origin;
        const url = typeof value === 'string' && URL.parse(value);
        return url && url.origin === value && url.protocol === 'https:' ? url.origin : undefined;
      };
      const delegatedApps = runnerSigningKey && installation.role === 'spoke' && customer && exchange
        ? createDelegatedFleetApps(contract, context, { installationId: id, installationRole: 'spoke', teamId: customer.teamId },
          apiOrigin, configureServerRunnerKey(runnerSigningKey), exchange, verifyPrivateImages, async (acquisition) => {
            const result = await worker?.call('registry-release-status', acquisition);
            return result?.ok ? PrivateRegistryReleaseStatusSchema.safeParse(result.body).data : undefined;
          }) : undefined;
      const fleetApps = integrationRuntime && customer && bindSharedFleetApps(context, integrationRuntime, id,
        customer.teamId, apiOrigin, fetchKeys, delegatedApps);
      const stopProviderRoute = integrationRuntime && customer && scopedCustomerProviderRoute(customer, context.store, integrationRuntime);
      const railwayInstaller = config.installation && context.infra.installation('railway')?.workspace;
      const stopRailway = integrationRuntime && config.installation && railwayInstaller &&
        bindScopedRailwayAuthorization(railwayInstaller, config.installation.configuration, integrationRuntime, fetchKeys,
          message => console.warn(message));
      const stopGithubMarketplace = integrationRuntime && installation.role === 'hub' &&
        bindGithubMarketplaceRuntime(context.store.runtimeIntegrations, integrationRuntime);
      const domains = worker && customDomainsEnabled ? bindAppDomains(contract, context, worker, id, siteOrigin, readHosting, integrationRuntime) : undefined;
      const health = worker ? bindAppHealth(contract, context, worker, id, siteOrigin, readHosting, async (target, plan) => {
        const snapshot = await serverApp('observe', target, plan);
        if (typeof snapshot === 'object') return snapshot;
      }) : undefined;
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
      const sourceWorker = worker && spokeImagePreparationWorker(worker, spokeGithub?.readCompose,
        integrationRuntime && customer ? beginScopedGithubWorkflow(customer.teamId, integrationRuntime) : undefined);
      const builds = customer && sourceWorker && sourceBuilds(context.store, siteOrigin, id, customer.teamId, sourceWorker);
      const requestBuild = (personId: string, path: Record<string, unknown>, input: BuildDispatchInput, key: string) =>
        builds ? builds.request({ personId, teamId: String(path.teamId), appId: String(path.appId), environment: String(path.environment) },
          input, key) : Promise.resolve({ status: 404 as const });
      const buildRoute = builds && bindProtectedOperation(contract, context, 'requestBuild', ({ operator, path, body, headers }) =>
        requestBuild(operator.person.id, path, body as BuildDispatchInput, headers.get('Idempotency-Key')!));
      const listingClient = worker ? marketplaceDecisionClient(contract, worker) : undefined;
      const hubPublishing = hostsMarketplace && installation.role === 'hub'
        ? hubPlatformPublication(context.store, id, undefined, undefined, async (teamId, proof) =>
          integrationRuntime?.use({ kind: 'team', teamId }, '@platfolio/github', 'api', 'workload-identity', async (binding, pin) => {
            const provider = binding as { verifier?: () => {
              verify(token: string, audience: string): Promise<Record<string, unknown> | undefined>;
            } };
            if (!provider.verifier) return;
            const claims = proof && await provider.verifier().verify(proof.token, proof.audience);
            if (proof && !claims) return;
            return { revision: pin.revision, bundleDigest: pin.bundleDigest, ...(claims ? { claims } : {}) };
          })) : undefined;
      const publishedPlatforms = hostsMarketplace ? bindHubPublishing(contract, context) : undefined;
      const releaseService = worker ? releasePublications(context.store, siteOrigin, id, {
        verifyPrivateImages,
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
      }) : hubPublishing ? releasePublications(context.store, siteOrigin, id, hubPublishing) : undefined;
      const publications = releaseService && bindReleasePublications(contract, context, releaseService);
      const listingDecisions = listingClient && publications ? bindMarketplaceListingDecisions(contract, context, id,
        siteOrigin, publications.execution.publishedTarget, listingClient) : undefined;
      const artifactIngress = builds && bindBuildArtifacts(contract, apiOrigin, builds, fetchKeys,
        integrationRuntime && customer ? { teamId: customer.teamId, store: context.store, runtime: integrationRuntime } : undefined);
      const appAccess = worker ? bindAppAccess(contract, context, id, worker, siteOrigin) : undefined;
      const localIdentityReady = worker && identityProviderReadiness(contract, context, worker);
      const deploymentExecutor = customer && worker && deploymentExecution(context.store, siteOrigin, customer.teamId, readHosting, {
        checkVolumes, serverApp, checkFleetVault, dependencyCapabilities: context.deploymentDependencies,
        reviewServerRemoval: (target, plan, previous) => fleetApps?.reviewRemoval(target, plan, previous) ?? Promise.resolve(undefined),
        ...(localIdentityReady ? { localIdentityReady } : {}),
        ...(appAccess ? { inviteFirstAdministrator: appAccess.inviteFirstAdministrator } : {}),
        ...(processingIngress ? { reportTarget: { installationId: id, endpoint: apiOrigin + processingIngress.path } } : {}),
        async apply(target, plan, placements) {
          const response = await worker.call('hosting-apply', { target, plan,
            ...(placements?.length ? { dependencies: { operatorIssuer: config.issuer, placements } } : {}) });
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
            case 'rollback-changed':
            case 'production-changed':
            case 'staging-changed': return 'pin_changed';
            case 'production-configuration': return 'production_configuration';
            case 'production-unhealthy': return 'production_unhealthy';
            case 'staging-unhealthy': return 'staging_unhealthy';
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
      const workspaceUpdates = bind('workspace-setup', () => bindWorkspaceUpdateAvailability(contract, context, config, env, id, siteOrigin, fetchKeys));
      const managedWorkspaceUpdates = launch && workspace?.connections && bindManagedWorkspaceUpdates(contract, context, config,
        id, siteOrigin, apiOrigin, workspace.connections, launch);
      const managedUpdates = { local: workspaceUpdates, hub: managedWorkspaceUpdates };
      const acquisitions = bind('marketplace-spoke', () => bindSpokeAcquisitions(contract, context, config, fetchKeys, id, siteOrigin));
      const nativeRunnerTrust = (() => {
        try {
          const trust = runnerNativeTrust(env.PLATFOLIO_SERVER_RUNNER_BOOTSTRAP);
          if (trust) return { publishers: trust.publishers,
            verify: verifyRunnerPublishers(trust.publishers, nativeArtifactRequest, stagingCandidates?.publisherKeyId) };
        } catch {
          context.logger.warn('The native Server release trust configuration is invalid.');
        }
      })();
      const sharedServerFleet = runnerSigningKey && integrationRuntime ? bindSharedServerFleet(contract, context, integrationRuntime,
        { installationId: id, installationRole: installation.role }, apiOrigin) : undefined;
      const fleetRelayOrigin = installation.role === 'hub' ? apiOrigin : env.PLATFOLIO_REGISTRY_ORIGIN;
      const sharedFleetReviews = runnerSigningKey && integrationRuntime ? bindSharedFleetReviews(contract, context, integrationRuntime,
        { installationId: id, installationRole: installation.role }, apiOrigin, siteOrigin,
        { ...(fleetRelayOrigin ? { relay: fleetRelayOrigin } : {}), key: configureServerRunnerKey(runnerSigningKey),
          ...(installation.role === 'spoke' && worker ? { exchange: async input => {
            const outcome = await worker.call('marketplace-extension-bridge', input);
            return outcome.ok ? { status: 200, body: outcome.body } : { status: outcome.status ?? 503 };
          } } : {}) }) : undefined;
      const stopFleetRelay = sharedFleetReviews && worker && customer ? sharedFleetReviews.sync(customer.teamId) : undefined;
      const stagingSource = stagingCandidates?.delivery;
      const deliveryJournal = stagingSource && stagingDeliveryJournal(context.store.serverRunners, id, stagingSource);
      const integrations = integrationRuntime && bindIntegrationMarketplace(contract, context, {
        role: installation.role, installationId: id, siteOrigin, runtime: integrationRuntime, hubCatalog: acquisitions?.browse, registryRequest: fetchKeys,
        ...(customer ? { workspaceTeam: customer.teamId, privateIntake: privateIntegrationNpmIntake(customer, fetchKeys) } : {}),
        async isAdministrator({ claims, person }) {
          if (claims.issuer !== config.issuer) return false;
          if (installation.role === 'hub') return Boolean(integrationReviewer && claims.subject === integrationReviewer);
          if (!customer?.ownerSubject || claims.subject !== customer.ownerSubject) return false;
          const member = await context.store.getTeamMember(customer.teamId, person.id);
          return member.ok && member.value.role === 'owner';
        },
        ...(sharedServerFleet ? { activated: sharedServerFleet.activated, reviewStagingRollout: sharedServerFleet.reviewStagingRollout,
          observeStagingRollout: sharedServerFleet.observeStagingRollout } : {}),
        ...(nativeRunnerTrust ? { verifyNative: nativeRunnerTrust.verify } : {}),
        ...(stagingCandidates ? { stagingCandidates } : {}),
        ...(stagingCatalogs ? { stagingCatalogs } : {}),
        ...(deliveryJournal ? { stagingDeliveryStatus: deliveryJournal.status } : {}),
        verifyProvenance: githubIntegrationProvenance(context.store.runtimeIntegrations, integrationAttestationToken, fetchKeys, catalogConfig?.signers),
      });
      const serverRunners = (() => {
        if (installation.role !== 'hub' || !integrationRuntime || !runnerSigningKey) return;
        try {
          return bindServerRunners(contract, context, config, id, siteOrigin, apiOrigin, configureServerRunnerKey(runnerSigningKey),
            integrationRuntime, env.PLATFOLIO_SERVER_RUNNER_INSTALLERS_GZIP || env.PLATFOLIO_SERVER_RUNNER_INSTALLERS);
        } catch {
          context.logger.warn('Server runner configuration is invalid. Server runner routes are unavailable.');
        }
      })();
      const stagingDelivery = stagingSource && deliveryJournal && integrationRuntime && integrations?.stagingDelivery &&
        sharedServerFleet && serverRunners && stagingDeliveryReconciler({
          source: stagingSource, store: context.store, journal: deliveryJournal, runtime: integrationRuntime,
          admission: integrations.stagingDelivery, fleet: sharedServerFleet, workspace: serverRunners.stagingWorkspace,
          installationId: id, site: siteOrigin,
        });
      const fleetDelegationRelay = marketplaceBridgeKey && runnerSigningKey && integrationRuntime && installation.role === 'hub'
        ? bindSharedFleetDelegationRelay(contract, context, integrationRuntime, id, apiOrigin, marketplaceBridgeKey,
          configureServerRunnerKey(runnerSigningKey)) : [];

      let delegatedRegistryCheck: ReturnType<typeof bindDelegatedFleetInputs>['authorizeRegistry'] | undefined;
      const sharedFleetBridge = (() => {
        if (!runnerSigningKey || !integrationRuntime) return [];
        try {
          const seal = customer && worker ? async (lease: components['schemas']['ServerFabricAssignment'],
            recipe: components['schemas']['SharedServerFleetAppRecipe'], input: components['schemas']['SharedServerFleetInputRequest']) => {
            if (recipe.scope.installationId !== id || recipe.scope.teamId !== customer.teamId ||
                recipe.environment !== 'staging' && recipe.environment !== 'production') return;
            let r2: AppIntegrationEvidence['r2'];
            if (recipe.inputs.some(input => isR2Input(input.variable))) {
              const deployment = await context.store.readAppDeployment(lease.operationId);
              const saved = deployment && await context.store.readWorkspaceReview(deployment.id, deployment.actorId);
              const review = saved?.document as DeploymentReview | undefined;
              const infra = review?.providerPlan;
              const evidence = review?.appIntegrations;
              if (!saved?.approvalId || review?.plan.digest !== lease.planDigest || !infra || !evidence?.r2 ||
                evidence.server?.planDigest !== lease.servicePlanDigest || !review.providerTarget) return;
              const verified = await worker.call('hosting-app-provider', { adapter: 'cloudflare', mode: 'preview', plan: infra,
                target: { id: recipe.appId, teamId: recipe.scope.teamId, name: 'application', provider: 'server',
                  workspaceId: review.providerTarget, appIntegrations: evidence } });
              if (!verified.ok) return;
              r2 = appIntegrationEvidence.safeParse(verified.body).data?.r2;
              if (!r2 || r2.bundleDigest !== evidence.r2.bundleDigest || r2.vaultRevision !== evidence.r2.vaultRevision) return;
            }
            const result = await worker.call('hosting-fleet-sealed-inputs', { teamId: recipe.scope.teamId, appId: recipe.appId,
              environment: recipe.environment, assignmentId: lease.id, placementId: lease.placementId, operationId: lease.operationId,
              servicePlanDigest: lease.servicePlanDigest, expiresAt: lease.expiresAt, ephemeralPublicKey: input.ephemeralPublicKey,
              inputs: recipe.inputs, ...(r2 ? { r2 } : {}),
              ...(recipe.managedPostgres ? { managedPostgres: recipe.managedPostgres.service } : {}) }, recipe.appId);
            if (result.ok) return result.body;
          } : undefined;
          const broker = customer && delegatedApps && seal
            ? bindDelegatedFleetInputs(contract, context, integrationRuntime, id, customer.teamId, apiOrigin, delegatedApps, seal) : undefined;
          delegatedRegistryCheck = broker?.authorizeRegistry;
          return sharedServerFleetBridge(contract, context, integrationRuntime, id, apiOrigin, configureServerRunnerKey(runnerSigningKey),
            seal, Date.now, broker?.resolve, nativeRunnerTrust && { publishers: nativeRunnerTrust.publishers, request: nativeArtifactRequest });
        } catch {
          context.logger.warn('Shared Server fleet machine routes are unavailable.');
          return [];
        }
      })();
      const sharedFleetInstaller = (() => {
        if (!runnerSigningKey || !integrationRuntime || !nativeRunnerTrust) return [];
        try {
          return sharedServerInstallerRoutes(contract, context, integrationRuntime, { installationId: id, installationRole: installation.role },
            siteOrigin, apiOrigin, configureServerRunnerKey(runnerSigningKey), nativeRunnerTrust.publishers, nativeArtifactRequest);
        } catch {
          context.logger.warn('Shared Server fleet installer routes are unavailable.');
          return [];
        }
      })();
      const managedServerRunners = (() => {
        if (!runnerSigningKey) return;
        try {
          const dnsVault = installation.role === 'spoke' && env.PLATFOLIO_SERVER_RUNNER_DNS_VAULT && integrationRuntime ?
            runnerDnsVault(env.PLATFOLIO_SERVER_RUNNER_DNS_VAULT, fetchKeys) : undefined;
          const oauth = (() => {
            if (installation.role !== 'hub' || !integrationRuntime || !env.PLATFOLIO_SERVER_RUNNER_DNS_OAUTH) return;
            try {
              return cloudflareRunnerOAuth(env.PLATFOLIO_SERVER_RUNNER_DNS_OAUTH, siteOrigin, fetchKeys);
            } catch {
              context.logger.warn('The Server runner DNS OAuth configuration is invalid. Temporary consent is unavailable.');
            }
          })();
          return bindManagedServerRunners(contract, context, { installationId: id, installationRole: installation.role },
            siteOrigin, apiOrigin, configureServerRunnerKey(runnerSigningKey), {
              ...(serverRunners ? { workspacePlacement: serverRunners.adapter } : {}),
              ...(integrationRuntime ? { useFleetEnrollment: (teamId, reviewed, action) =>
                integrationRuntime.use(runnerIntegrationScope({ installationId: id, installationRole: installation.role, teamId }),
                  '@platfolio/server', 'api', 'installation', async (_, pin) => {
                    if (pin.releaseId === reviewed.releaseId && pin.revision === reviewed.activationRevision) return action();
                  }) } : {}),
              ...(nativeRunnerTrust ? { nativePublishers: nativeRunnerTrust.publishers } : {}),
              ...(stagingCandidates ? { candidatePolicy: stagingCandidates.allows } : {}),
              ...(dnsVault && integrationRuntime ? { dnsChoices: marketplaceDnsChoices(context.store.runtimeIntegrations, dnsVault.choices),
                useDns: runnerDnsRuntime(context.store.runtimeIntegrations, integrationRuntime, dnsVault.authorize) } : {}),
              ...(oauth && integrationRuntime ? { oauth, dnsChoices: marketplaceDnsChoices(context.store.runtimeIntegrations, oauth.choices),
                useDns: runnerDnsRuntime(context.store.runtimeIntegrations, integrationRuntime) } : {}),
            });
        } catch {
          context.logger.warn('Managed Server runner signing configuration is invalid.');
        }
      })();
      const fleetCertificates = runnerSigningKey && integrationRuntime ? bindFleetCertificateReviews(contract, context, integrationRuntime,
        { installationId: id, installationRole: installation.role }, apiOrigin, siteOrigin, managedServerRunners?.dnsChoices) : undefined;
      const stripe = hostsMarketplace ? config.stripeCheckout : undefined;
      const sandboxStripe = stripe?.mode === 'sandbox' ? stripe : undefined;
      const creditCatalog = stripe?.checkout?.catalog?.priorityCredits;
      const additionalPrograms = creditCatalog?.additionalProjects ?? [];
      const development = stripe?.development ? stripeDevelopment(stripe, fetchKeys) : undefined;
      const creditProviders = development && stripe ? [development, ...additionalPrograms.map(project =>
        stripeDevelopment({ ...stripe, development: { projectId: project.projectId, prices: [] } }, fetchKeys))] : [];
      const creditCheckout = creditProviders.map((development: StripeDevelopment) => ({
        ...developmentSubscriptions(scoped, { developmentSubscriptions: development,
          ...(stripe?.checkout ? { marketplaceCheckoutPolicy: stripe.checkout } : {}) },
        async () => ({ ok: false, response: { status: 404, body: {} } })),
        projectId: development.config.projectId, scope: development.scope, recoverInvoice: development.recoverInvoice, renewalTerms: development.renewalTerms,
        testClockTime: development.testClockTime,
      }));
      const supportDrafts = config.support?.role === 'private'
        ? bindSupportDrafts(contract, context, config.support, id, siteOrigin, Boolean(config.supportWorker), fetchKeys) : undefined;
      const connect = sandboxStripe ? stripeConnect(sandboxStripe, fetchKeys) : undefined;
      const coverage = stripe ? stripeCoverage(stripe, fetchKeys) : undefined;
      const catalogConnection = stripe?.checkout?.catalog ? stripeConnection(stripe, fetchKeys) : undefined;
      const catalog = catalogConnection && stripe ? stripeCatalog(catalogConnection.call, stripe.mode === 'live') : undefined;
      const syncCatalog = catalogConnection && catalog ? async (offer: Parameters<typeof catalog>[0]) => {
        await catalogConnection.verifyAccount();
        return catalog(offer);
      } : undefined;
      if (syncCatalog && config.marketplacePublisherTeam) {
        const previous = await context.store.listSellerMarketplaceOffers(config.marketplacePublisherTeam);
        for (const row of previous) {
          if (row.offer.available && row.offer.kind === 'release' && !row.offer.connectedSeller) {
            await syncCatalog(row).catch(() => context.logger.warn('The first-party Stripe catalog could not reconcile an active offer.'));
          }
        }
      }
      for (const billing of creditProviders.filter(provider => provider.immediateFunding)) {
        try {
          const unit = await billing.unitPrice();
          if (unit) await billing.initialPrice(unit);
        } catch {
          context.logger.warn('The first-party Stripe catalog could not reconcile priority credit prices.');
        }
      }
      const firstParty = hostsMarketplace && config.marketplacePublisherTeam
        ? { teamId: config.marketplacePublisherTeam, ...(coverage ? { coverageScope: coverage.scope } : {}),
          ...(syncCatalog ? { syncCatalog } : {}) }
        : undefined;
      const sellerReviews = connect || firstParty ? bindCommerceSellerReviews(contract, context, id, siteOrigin, connect, firstParty || undefined) : undefined;
      const commerceRenewals = creditCheckout.length || coverage ? bindCommerceRenewals(contract, context, id, siteOrigin, creditCheckout, coverage) : undefined;
      const reviews = bindWorkspaceReviews(contract, context, config, siteOrigin, id, workspace?.connections, Boolean(deploymentExecutor), launch?.removal, recovery, sharedServicesEnabled || Boolean(hostsApps && customer && worker), managedUpdates, integrations, serverRunners, managedServerRunners?.reviews, sharedFleetReviews, fleetCertificates, commerceRenewals, sellerReviews, supportDrafts);
      const starters = hostsApps ? starterReviews(context.store, siteOrigin, id, spokeGithub?.starter) : undefined;
      const handover = worker ? bindAppHandover(contract, context, id, siteOrigin, worker, readHosting, acquisitions, domains) : undefined;
      const services = hostsApps ? bindServiceDrafts(contract, context, id, siteOrigin, apiOrigin, sharedServicesEnabled,
        customer && worker ? { worker, teamId: customer.teamId, workspaceName: installation.name } : undefined) : undefined;
      const applications = bindReviewApplications(contract, context, connectionReviews, launch, starters, deploymentExecutor || undefined,
        builds || undefined, acquisitions?.retryOperation, domains, checkpointService ? checkpointService.retry : undefined, handover, services, appAccess?.reviews, publications?.execution, listingDecisions?.execution, managedUpdates, integrations, serverRunners, managedServerRunners?.reviews, sharedFleetReviews, fleetCertificates, commerceRenewals, sellerReviews, supportDrafts);
      const bootstrap = bind('workspace-launch', () => bindWorkspaceBootstrap(contract, context, config, fetchKeys)) ?? [];
      const previewSpec = marketplaceBridgeKey && id === 'platfolio-hub' && env.PLATFOLIO_STAGING_PLATFORM_CANDIDATE;
      const paidPreview = sandboxStripe?.checkout?.pilot && { approval: sandboxStripe.checkout.pilot,
        saveOffer: context.store.saveMarketplaceOfferRevision.bind(context.store) };
      const readPreview = () => loadStagingPlatform(previewSpec || undefined, id, apiOrigin, context.store.config, config.artifacts, fetchKeys, paidPreview)
          .catch(() => {
            context.logger.warn('Could not verify the private staging platform candidate.');
            return undefined;
          });
      let preview = previewSpec ? readPreview() : undefined;
      const bindPreviewCatalog = () => marketplaceBridgeKey && preview?.then(candidate => candidate &&
        stagingPlatformReader(contract, context, candidate, marketplaceBridgeKey, apiOrigin));
      let previewCatalog = bindPreviewCatalog();
      const previewIntake = previewSpec ? stagingPlatformIntake(previewSpec, context, apiOrigin, config.artifacts, async () => {
        const active = await preview;
        if (active) return active;
        preview = readPreview();
        previewCatalog = bindPreviewCatalog();
        return preview;
      }, paidPreview) : [];
      const enrollment = marketplaceBridgeKey
        ? [bindMarketplaceEnrollment(contract, context, marketplaceBridgeKey, apiOrigin),
          bindMarketplaceAcquisitionBridge(contract, context, marketplaceBridgeKey, apiOrigin, () => preview ?? Promise.resolve(undefined)),
          bindMarketplacePublicationBridge(contract, context.store, marketplaceBridgeKey, apiOrigin, undefined, Date.now,
            config.artifacts, undefined, config.marketplacePublisherTeam),
        ] : [];
      const pairings = marketplaceBridgeKey
        ? bindHubMarketplacePairing(contract, context, marketplaceBridgeKey, apiOrigin) : undefined;
      const listingBridge = marketplaceBridgeKey
        ? bindMarketplaceListingBridge(contract, context.store, marketplaceBridgeKey, apiOrigin) : [];
      const sharedServiceBridge = sharedServicesEnabled && hubBridgeKey
        ? bindSharedServiceBridge(contract, context, hubBridgeKey, apiOrigin) : undefined;
      const serviceRelay = sharedServiceBridge && hubBridgeKey
        ? bindServiceRelayBridge(contract, context, hubBridgeKey, apiOrigin) : [];
      const stopRelayExpiry = serviceRelay.length ? startServiceRelayExpiry(context.store.serviceRelay,
        () => context.logger.warn('Could not clear expired service relay payloads. Will retry.')) : undefined;
      const setupJournal = setupOperations(context, id, siteOrigin, config.customerLaunch?.teamId);
      const federation = bind('hub-federation', () => bindHubFederation(contract, context, config, id, siteOrigin, setupJournal, fetchKeys)) ?? [];
      const registry = bind('local-connections', () => bindSpokeRegistry(contract, context, config, fetchKeys, setupJournal));
      const drafts = hostsApps ? bindAppDrafts(contract, context, id, siteOrigin, {
        readCompose: spokeGithub?.readCompose, verifyAcquisition: acquisitions?.verify,
      }, starters) : undefined;
      const appEnvironments = drafts && bindAppEnvironments(contract, context, drafts.inspect,
        async (scope, connectionId) => (await readHosting(scope, connectionId))?.status === 'verified',
        checkVolumes, listVolumes, worker ? appSecretWorker(worker) : undefined, domains);
      const deployment = drafts && bindDeploymentReviews(contract, context, siteOrigin, id, readHosting,
        deploymentExecutor ? deploymentExecutor.previewRedeploy : undefined, async (scope, receiptId) => {
          const retained = await acquisitions?.readRetention(scope, receiptId);
          return retained?.status === 200 && retained.body.status === 'verified_offline';
        }, deploymentExecutor ? deploymentExecutor.previewImageChange : undefined, checkVolumes,
        deploymentExecutor ? deploymentExecutor.previewRollback : undefined,
        deploymentExecutor ? deploymentExecutor.previewRestore : undefined,
        deploymentExecutor ? deploymentExecutor.previewRetainedLifecycle : undefined, reviewAppIntegrations, localIdentityReady);
      const records = { planSharedServerFleetCertificateRenewal: installation.role === 'spoke' ? fleetCertificates?.tool : undefined, prepareApp: drafts?.prepareTool, setHostingMappings: appEnvironments?.saveTool,
        setOpenAppDestination: appEnvironments?.openAppTool,
        requestBuild: builds ? bindRecordTool(contract, 'requestBuild', (args, personId) =>
          requestBuild(personId, args, args.input as BuildDispatchInput, String(args.requestKey))) : undefined,
        retainRelease: acquisitions?.retainTool, retryOperation: acquisitions?.retryTool,
        planEnvironmentChange: deployment?.tool, planSpokeChange: reviews.removalTool, planServerSpokeChange: serverRunners?.tool, planServerRunnerRollout: managedServerRunners?.tool,
        planServerFabricPlacement: serverRunners?.fabric.tool, planSharedServerFleetChange: sharedFleetReviews?.tool, cancelOperation: applications.cancelTool, planDomain: domains?.tool,
        planServicePublication: services?.publication?.tool, planBindingChange: services?.placement?.tool,
        draftRelease: publications?.draftTool, planPublication: publications?.planTool,
        planIntegrationActivation: integrations?.tool, planListingVisibility: listingDecisions?.planVisibilityTool, planCoverage: listingDecisions?.planCoverageTool };
      const setup = bind('workspace-setup', () => bindPrivateSetup(contract, context, config, siteOrigin, apiOrigin, fetchKeys, setupJournal, registry?.status));
      const connectionReaders = bindConnectionDirectory(contract, context, id, workspace, setup, spokeRailway, spokeGithub, readServerConnection, installation.role === 'hub' && hostsMarketplace);
      const mail = bindSetupMail(contract, context, config, setupJournal, fetchKeys, () => setup?.invalidate());
      const operationReader = bindOperatorReader(contract, context, 'getOperation', async (personId, { path }, operator) => {
        const operationId = String(path.operationId);
        return await stagingDelivery?.operation(personId, operationId) ??
          await setupJournal.read(personId, operationId) ?? (builds ? await builds.read(personId, operationId) : undefined) ??
          await applications.readOperation(personId, operationId, operator?.claims.clientId === 'platfolio-web') ?? await health?.read(personId, operationId) ??
          (checkpointService ? await checkpointService.readOperation(personId, operationId) : undefined) ??
          (backupService ? await backupService.readOperation(personId, operationId) : undefined) ?? await recovery?.readOperation(personId, operationId) ??
          await drafts?.readOperation(personId, operationId) ?? await acquisitions?.readOperation(personId, operationId) ?? { status: 404 };
      });
      const deploymentReaders = hostsApps ? bindDeploymentReads(contract, context, id,
        deploymentExecutor || undefined, builds || undefined) : [];
      const publicOperations = publicReaders(context, installation, acquisitions?.browse);
      const proposalProject = config.support?.role === 'hub' ? config.support.id : undefined;
      const developmentPilot = development?.config.pilot;
      const database = context.store.config;
      if (creditCatalog) {
        if (proposalProject !== creditCatalog.projectId || !database.connectionString) {
          throw new Error('Priority credits require the enabled hub proposal project and persistent storage.');
        }
        for (const program of [creditCatalog, ...additionalPrograms]) {
          await enablePriorityCreditProgram(database.connectionString, database.schema, program.projectId,
            program.cutoverMonth + '-01T00:00:00Z');
        }
      }
      if (previewSpec && development && developmentPilot && proposalProject === development.config.projectId && database.connectionString) {
        await enrollStagingPriorityTeam(database.connectionString, database.schema, proposalProject,
          developmentPilot.teamId, developmentPilot.cutoverMonth + '-01T00:00:00Z').catch(() => {
          context.logger.warn('Could not enroll the reviewed staging priority-credit team.');
        });
      }
      const additionalProjectIds = additionalPrograms.map(program => program.projectId);
      const priorityProjects = new Set([...(proposalProject ? [proposalProject] : []), ...additionalProjectIds]);
      const proposals = publicProposalReaders(context.store, proposalProject, undefined, additionalProjectIds);
      const contributors = bindContributorRecognition(contract, context, config.support);
      const seller = bindCommerceSeller(contract, context, connect);
      const commerceProvider = stripe ? stripeCheckout(stripe, fetchKeys) : undefined;
      const checkoutPolicy = stripe?.checkout ?? { paused: stripe?.mode !== 'sandbox' };
      const commerce = bindCommerceOrders(contract, context, stripe && commerceProvider
        ? marketplaceCheckout(scoped, true, commerceProvider, undefined, undefined,
          connect, checkoutPolicy, coverage)
        : undefined, checkoutPolicy.paused, creditCheckout,
        previewSpec ? async (teamId, quote) => stagingCheckoutPublication(await preview, teamId, quote) : undefined);
      const feedbackReporter = bindFeedbackReporter(contract, context, config.support, fetchKeys);
      const supportEmbed = bindSupportEmbed(contract, context, config.support);
      const supportAgent = bindSupportAgent(contract, context, config.support,
        config.supportWorker ? supportWorkerClient(config.supportWorker, fetchKeys) : undefined);
      const supportReviews = bindSupportReviews(contract, context, siteOrigin, config.support, fetchKeys);
      const supportTriage = bindSupportTriage(contract, context, config.support);
      const priorityClockTeam = development?.config.testClockTeamId;
      const priorityClock = development && priorityClockTeam && proposalProject === development.config.projectId ? {
        teamId: priorityClockTeam, projectId: development.config.projectId,
        async read() {
          const record = await context.store.getDevelopmentSubscription(priorityClockTeam, development.config.projectId);
          if (record) return development.testClockTime(record);
        },
      } : undefined;
      const supportPriority = bindSupportPriority(contract, context, config.support, undefined, fetchKeys, priorityClock);
      const teamPriority = bindTeamPriority(contract, context, priorityProjects, proposals.read, priorityClock);
      Object.assign(publicOperations, integrations?.publicOperations, proposals.operations);
      if (catalogProviders) {
        publicOperations.listMarketplaceCatalogs = () => catalogProviders.list();
        publicOperations.readMarketplaceCatalog = async ({ path, query }) => {
          const args = new URLSearchParams();
          for (const key of ['listingId', 'releaseId', 'cursor', 'q', 'limit']) {
            if (query[key] !== undefined) args.set(key, String(query[key]));
          }
          const request = new Request(new URL('/?' + args, apiOrigin));
          const reply = await catalogProviders.handle(String(path.catalogId), request, '/read');
          if (!reply.ok) return;
          const result: unknown = await reply.json();
          if (result && typeof result === 'object' && !Array.isArray(result)) return result;
        };
      }
      Object.assign(publicOperations, commerce.publicOperations, contributors.publicOperations);
      const notificationCatalog = marketplaceNotificationCatalog(contract, publicOperations);
      const catalogOrigin = () => marketplaceOrigin(contract, hostsMarketplace ? siteOrigin : undefined, acquisitions?.browse);
      const notificationSettings = bind('notifications', () => bindNotificationSettings(contract, context, config, notificationCatalog.listing, fetchKeys)) ?? [];
      const profiles = accountProfiles(context.store, siteOrigin, {
        listing: notificationCatalog.listing, origin: catalogOrigin,
      });
      publicOperations.getPublicPerson = ({ path }) => profiles.published(String(path.handle));
      const notificationInbox = bind('notifications', () => bindNotificationInbox(contract, context, id, siteOrigin, hostsMarketplace, notificationCatalog,
        localHosting?.teamId));
      const notificationDirectory = configuredIdentityMail(config, fetchKeys)?.directory;
      const stopNotificationDelivery = notificationInbox && notificationDirectory && startNotificationDelivery({ store: context.store,
        directory: notificationDirectory, transport: context.email, project: notificationInbox.forDelivery },
      () => context.logger.warn('Could not process notification email. Will check the queue again.'));
      const stopMarketplaceNotices = notificationInbox && (hostsMarketplace || acquisitions?.browse) && startMarketplaceNotifications(context.store.notificationInbox,
        notificationCatalog, () => context.logger.warn('Could not refresh marketplace notifications. Will retry.'));
      const stopAvailability = customer && worker && startAppAvailability(context.store, customer.teamId, async (target) => {
        const response = await worker.call('hosting-observe', { ...target, settledOnly: true });
        return response.ok ? StateSnapshotSchema.safeParse(response.body).data : undefined;
      }, () => context.logger.warn('Could not refresh app availability. Will retry.'));
      const search = bindSearch(contract, context, installation, siteOrigin, acquisitions?.browse ? localHosting?.teamId : undefined,
        publicOperations.listPlatforms!, hostsApps, catalogOrigin, has('marketplace-spoke'));
      const operatorReaders = new Map([...teamBindings.routes, ...(bind('workspace-launch', () => bindWorkspaceReaders(contract, context, config, siteOrigin, fetchKeys, serverRunners?.spokes)) ?? []),
        ...(setup?.readers ?? []), ...(workspaceUpdates ? [workspaceUpdates.reader] : []), ...connectionReaders, ...(registry?.readers ?? []),
        operationReader, ...teamPriority.reads, ...supportPriority.reads, ...supportTriage.reads, ...supportEmbed.reads, ...supportAgent.reads, ...supportReviews.reads, ...(supportDrafts?.reads ?? []), contributors.read, ...commerce.reads, ...seller.reads, ...(sellerReviews?.reads ?? []), search, ...(notificationInbox ? [notificationInbox.list] : []), ...deploymentReaders,
        ...(deployment ? [deployment.invitation] : []), ...(drafts?.readers ?? []), ...(appEnvironments?.readers ?? []), ...(domains ? [domains.reader] : []),
        ...(acquisitions?.readers ?? []), ...(handover ? [handover.reader] : []), ...(services ? [services.reader] : []),
        ...(publications?.readers ?? []), ...(publishedPlatforms ? [publishedPlatforms] : []), ...(listingDecisions?.readers ?? []), ...(services?.publication?.readers ?? []), ...(services?.requests?.readers ?? []), ...(sharedServiceBridge?.readers ?? []),
        ...(checkpoints?.readers ?? []), ...(backups ? [backups.reader] : []), ...(launch?.readers ?? []),
        ...(appAccess?.readers ?? []), ...(integrations?.readers ?? []), ...(serverRunners?.reads ?? []), ...(managedServerRunners?.reads ?? []), ...(sharedServerFleet?.reads ?? []), ...(sharedFleetReviews ? [sharedFleetReviews.read, sharedFleetReviews.offers] : []), ...(fleetCertificates ? [fleetCertificates.read] : []), reviews.reader]
        .filter(({ operation }) => permits(operation.installation))
        .map((reader) => [reader.name, reader]));
      const readers = new Map(Object.entries(publicOperations)
        .map(([operation, handler]) => [operation, bindPublicReader(contract, operation, handler)] as const)
        .filter(([, binding]) => permits(binding.operation.installation)));
      const mcp = createProductMcp({
        contract, readers, operatorReaders, connectionReviews, domainPreview: launch?.domainPreview, records,
        statusOperation: operationReader.name, admitted: setup?.admitted, permits,
        apiOrigin, issuer: config.issuer, allowedOrigins: config.cors?.allowedOrigins ?? [], verifier, context,
      });
      const app = new Hono();
      if (delegatedRegistryCheck && customer) app.post(fleetRegistryCheckPath, async ({ req }) => {
        if (!matchesWorkerCredential(req.header('authorization'), customer.workerKey)) return new Response(null, { status: 404 });
        const length = req.header('content-length');
        if (length !== '43') return new Response(null, { status: 404 });
        const token = fleetRegistryToken.safeParse(await req.text());
        const pins = token.success && await delegatedRegistryCheck?.(token.data);
        return pins ? Response.json(pins, { headers: { 'Cache-Control': 'no-store' } }) : new Response(null, { status: 404 });
      });

      const webSessions = webSessionGateway(env, has('domain-sign-in'));
      if (webSessions) app.route(webSessionPath, webSessions.app);
      const session = sessionReader(contract, context, id);
      const serverOwnerSetup = installation.role === 'spoke' && bind('workspace-setup', () =>
        bindLocalServerOwnerSetup(contract, context.store.serverRunners, config, env, id, siteOrigin, apiOrigin, fetchKeys));
      const setupRoutes = [...mail, ...setup?.routes ?? []];
      if (setup) {
        const initialPaths = new Set([session.path, ...setupRoutes.map(({ path }) => path), ...(serverOwnerSetup || []).map(({ path }) => path), ...Array.from(readers.values(), ({ path }) => path)]);
        app.use(contract.base + '/*', async ({ req }, next) => {
          const available = initialPaths.has(req.path) || req.path.startsWith(contract.base + '/operations/') ||
            await setup.admitted().catch(() => false);
          if (!available) return productProblem(503, 'The private workspace owner must verify its mail relay first');
          return next();
        });
      }
      const mountRoutes = productRouteRegistry(app, contract, permits);
      if (serverOwnerSetup) mountRoutes(serverOwnerSetup, 12_288);
      mountRoutes([teamPriority.write], 262_144);
      mountRoutes([contributors.write, ...commerce.writes, ...seller.writes, ...(sellerReviews?.writes ?? []), ...(commerceRenewals?.writes ?? [])], 8192);
      mountRoutes(bindCommerceWebhooks(contract, context, commerceProvider, connect?.provider), 1_048_576);
      mountRoutes(supportPriority.writes, 8192);
      mountRoutes([...supportTriage.writes, ...supportEmbed.writes, ...supportAgent.writes, ...supportReviews.writes, ...(supportDrafts?.writes ?? [])], 40_000);
      mountRoutes(bindFeedbackHandoffs(contract, context, config.support, config.hubIdentity?.issuer, fetchKeys), 8192);
      mountRoutes(feedbackReporter.routes, 40_000);
      mountRoutes(feedbackReporter.upload, feedbackFileLimit + 16_384);
      mountRoutes(sharedFleetBridge, 65536);
      mountRoutes(sharedFleetInstaller, 4096);
      if (fleetCertificates && installation.role === 'spoke') mountRoutes([fleetCertificates.route], 4096);
      if (sharedFleetReviews) mountRoutes([sharedFleetReviews.route], 4096);
      mountRoutes([...(serverRunners?.bridge ?? []), ...(managedServerRunners?.bridge ?? [])], 16384);
      mountRoutes([teamBindings.update, ...invitationRoutes(contract, context, siteOrigin),
        ...memberRoutes(contract, context), ...accountProfileRoutes(contract, context, profiles), ...accountEmailRoutes(contract, context, config),
        ...notificationSettings, ...(notificationInbox ? [notificationInbox.mark] : []),
        ...(providerFlow ? [providerFlow.begin, providerFlow.reauthorize] : []), ...(spokeRailway ? [spokeRailway.setToken, spokeRailway.prepareToken, spokeRailway.decideToken] : []), ...(launchesWorkspaces ? [reviews.plan, reviews.approve] : [reviews.approve]), applications.route, ...(launch?.routes ?? []),
        ...connectionReviewRoutes(contract, context, connectionReviews), ...integrations?.routes ?? [], ...(deploymentExecutor || appAccess || workspaceUpdates || serverRunners || publications ? [applications.retry] : []),
        ...(deploymentExecutor || serverRunners ? [applications.cancel] : []),
        ...(deploymentExecutor ? [applications.confirmRailwayAppProjectRemoval] : []),
        ...(serverRunners?.routes ?? []), ...(managedServerRunners?.routes ?? []),
        ...(buildRoute && artifactIngress ? [buildRoute, artifactIngress] : []),
        ...(processingIngress ? [processingIngress] : []),
        ...(drafts?.routes ?? []), ...(appEnvironments?.routes ?? []), ...(appAccess?.routes ?? []), ...(domains?.routes ?? []), ...(health ? [health.request] : []),
        ...(deployment ? [deployment.route] : []),
        ...(services ? [services.route, ...services.providerSetup] : []), ...(services?.peer ? [services.peer] : []), ...(services?.placement ? [services.placement.route] : []),
        ...(publications?.routes ?? []), ...(listingDecisions?.routes ?? []), ...(services?.publication ? [services.publication.route] : []), ...(services?.requests?.routes ?? []),
        ...(acquisitions?.routes ?? []), ...(handover?.routes ?? []), ...(registry?.routes ?? []), ...(checkpoints ? [checkpoints.request] : []),
        ...(backups ? [backups.route] : []), ...(recovery?.routes ?? []),
        ...bootstrap, ...enrollment, ...(pairings?.browser ?? []), ...(sharedServiceBridge?.routes ?? []), ...setupRoutes, ...federation, ...(workspaceUpdates?.routes ?? [])]);
      mountRoutes(managedWorkspaceUpdates?.routes ?? [], 8192);
      if (hubPublishing) mountRoutes([bindTaggedPlatformAutomation(contract, hubPublishing, apiOrigin)], 2048);
      if (integrations?.stagingIntake) mountRoutes([integrations.stagingIntake], stagingCatalogs ? catalogImportBodyLimit : undefined);
      mountRoutes(pairings?.bridge ?? [], 4096);
      mountRoutes(listingBridge, 12_288);
      mountRoutes(serviceRelay, 40_960);
      mountRoutes(fleetDelegationRelay, 65_536);
      const runnerOAuth = managedServerRunners?.oauth;
      const integrationReturn = providerFlow?.callbackPath ?? runnerOAuth?.callback.callbackPath;
      if (integrationReturn) {
        app.get(integrationReturn, ({ req }) => {
          const provider = req.param('integrationId') ?? '';
          if (provider === 'cloudflare' && runnerOAuth) return runnerOAuth.callback.callback(req.raw, provider);
          return providerFlow?.callback(req.raw, provider) ?? productProblem(404);
        });
      }
      if (providerFlow) app.get(providerFlow.callbackAlias, ({ req }) => providerFlow.callback(req.raw, 'railway'));
      app.get(avatarAssetPrefix + '/:id', ({ req }) => readAvatarAsset(context, req.raw, req.param('id') ?? ''));
      app.get(session.path, (request) => session.read(request.req.raw));
      app.post(teamBindings.create.path, ({ req }) => teamBindings.create.handle(req.raw));
      for (const binding of operatorReaders.values()) {
        app.get(binding.path, ({ req }) => binding.request(req.raw, { path: req.param(), query: req.query() }));
      }
      mountRoutes(previewIntake, 1024);
      if (previewSpec) mountRoutes([{
        method: 'POST', path: stagingPlatformBrowsePath,
        request: async request => (await previewCatalog || undefined)?.bridge(request) ?? productProblem(404),
      }], 8192);
      for (const [operation, reader] of readers) {
        app.get(reader.path, async ({ req }) => {
          const groups = { path: req.param(), query: req.query() };
          const platform = isPlatformCatalogOperation(operation);
          const scoped = platform && req.header('authorization') && await (await previewCatalog || undefined)?.operator(req.raw, operation);
          const relayed = platform && await acquisitions?.browsePreview?.(req.raw, operation, groups);
          if (relayed) return Response.json(relayed, { headers: { 'Cache-Control': 'no-store' } });
          const reply = await (scoped || reader).call(groups);
          return Response.json(reply.body, { status: reply.status, headers: {
            'Cache-Control': 'no-store',
            'Content-Type': reply.status === 200 ? 'application/json' : 'application/problem+json',
          } });
        });
      }
      if (catalogProviders) {
        const base = contract.base + '/marketplace/catalogs';
        app.all(base + '/:catalogId/*', catalogRequestBody, ({ req }) => {
          const id = req.param('catalogId');
          const firstSlash = req.path.indexOf('/', base.length + 1);
          if (!id || firstSlash === -1) return productProblem(404);
          const localPath = req.path.slice(firstSlash);
          return catalogProviders.handle(id, req.raw, localPath);
        });
        if (stagingCatalogs) {
          const stagingBase = contract.base + '/staging/marketplace/catalogs';
          app.all(stagingBase + '/:catalogId/*', catalogRequestBody, ({ req }) => {
            const id = req.param('catalogId');
            const firstSlash = req.path.indexOf('/', stagingBase.length + 1);
            if (!id || firstSlash === -1) return productProblem(404);
            return catalogProviders.handleStaging(id, req.raw, req.path.slice(firstSlash));
          });
        }
      }
      app.get(MCP_METADATA_PATH, (request) => request.json(mcp.metadata));
      app.all(MCP_PATH, (request) => mcp.handle(request.req.raw));
      const productListener = getRequestListener(app.fetch, { overrideGlobalObjects: false });
      const listener = stagingCandidates
        ? withStagingArtifactTimeout(contract, productListener)
        : productListener;
      const internalSetupPaths = (serverOwnerSetup || []).map(({ path }) => path)
        .filter(path => path.startsWith('/internal/server-owner-setup/'));
      const dispose = [contract.base, avatarAssetPrefix, MCP_PATH, MCP_METADATA_PATH, ...(webSessions ? [webSessionPath] : []), ...internalSetupPaths, ...(delegatedApps ? [fleetRegistryCheckPath] : []), ...(providerFlow ? [providerFlow.callbackAlias] : [])]
        .map((prefix) => context.server.mountGateway(prefix, listener));
      const pruneConnections = workspace && setInterval(() => workspace.connections?.prune(), 30_000);
      pruneConnections?.unref();
      let deliveryTick: Promise<void> | undefined;
      const deliverStaging = stagingDelivery && setInterval(() => {
        deliveryTick ??= stagingDelivery.tick().catch(() => context.logger.warn('Could not reconcile staging delivery. Will retry.'))
          .finally(() => { deliveryTick = undefined; });
      }, 20_000);
      deliverStaging?.unref();
      return async () => {
        clearInterval(pruneConnections);
        clearInterval(deliverStaging);
        await deliveryTick;
        stopProviderRoute?.();
        stopRailway?.();
        if (stopGithubMarketplace) stopGithubMarketplace();
        await runnerOAuth?.close();
        await catalogProviders?.close();
        integrationRuntime?.close();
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
        if (stopFleetRelay) await stopFleetRelay();
        await Promise.all([services?.requests?.close(), services?.placement?.close()]);
        await webSessions?.close();
        await mcp.close();
      };
    },
  };
}
