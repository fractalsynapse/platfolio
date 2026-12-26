import { customerRailwayWorkspaceTokens } from '../../../packages/deployments/src/hosting/customer-railway-workspace-token.ts';
import { hostingCapability } from '@platfolio/kernel';
import { railwaySpokeWorker } from '@platfolio/deployments/hosting/railway-spoke-worker';
import { sharedCredentialProvisionerInput } from '../../../packages/contracts/src/deployment-dependency.ts';
import type { RailwayAuthorizationSession } from '../../../packages/deployments/src/hosting/customer-railway-oauth.ts';
import { spokeRegistryPort } from '@platfolio/contracts/installation-runtime';
import { mkdirSync } from 'node:fs';
import { isR2Input } from '../../../packages/contracts/src/app-provider-integrations.ts';
import { bucketValue, type CheckedR2 } from './app-integration-hosting.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import { customerOpenBao } from '@platfolio/deployments/hosting/customer-openbao';
import { spokeMarketplacePairing } from '@platfolio/deployments/hosting/spoke-marketplace-pairing';
import { customerMarketplaceConnection, privateMarketplaceOrigin } from '@platfolio/deployments/hosting/customer-marketplace-connection';
import { spokeMarketplaceEnrollment } from '@platfolio/workspaces/marketplace-enrollment';
import { customerPublicationImages } from '@platfolio/deployments/artifacts/customer-publication-images';
import { customerMarketplaceOperations } from '@platfolio/deployments/hosting/customer-marketplace-operations';
import { customerMarketplaceCopy } from '@platfolio/deployments/artifacts/customer-marketplace-copy';
import { customerMarketplaceRetention, customerRegistryOrigin, verifyCustomerCopy } from '@platfolio/deployments/artifacts/customer-marketplace-retention';
import { customerBuildDeployments } from '@platfolio/deployments/hosting/customer-build-images';
import { customerSourceCommands } from '@platfolio/deployments/hosting/customer-source-commands';
import { customerRegistryCommands } from '@platfolio/deployments/artifacts/customer-registry-commands';
import { customerRegistryUpstream, type GithubRegistryPull } from '@platfolio/deployments/artifacts/customer-registry-upstream';
import { imageRegistryPull } from '@platfolio/deployments/artifacts/customer-source-images';
import { customerRegistryKeys } from '@platfolio/deployments/artifacts/customer-registry-keys';
import { customerGithubConnection } from '@platfolio/deployments/hosting/customer-github-connection';
import type { MarketplaceReleaseSelection } from '../../../packages/contracts/src/marketplace-release.ts';
import type { PrivateRegistryReleaseStatus } from '../../../packages/contracts/src/customer-hosting-commands.ts';
import { artifactImages, artifactNamespace, registryAuthorization } from '@platfolio/deployments/artifacts/marketplace-artifacts';

export function registryAlias(origin: URL, retained: string) {
  return origin.host + retained.slice(retained.indexOf('/'));
}

export function installationRuntime(env: NodeJS.ProcessEnv) {
  const directory = env.PLATFOLIO_LAUNCH_STATE_DIR;
  const workerKey = env.PLATFOLIO_LAUNCH_WORKER_KEY;
  const team = env.PLATFOLIO_LAUNCH_TEAM;
  const client = env.PLATFOLIO_RAILWAY_OAUTH_CLIENT;
  const callback = env.PLATFOLIO_RAILWAY_OAUTH_CALLBACK;
  const project = env.PLATFOLIO_LAUNCH_APP_PROJECT || undefined;
  const workspace = env.RAILWAY_WORKSPACE_ID;
  const baoSecret = env.PLATFOLIO_OPENBAO_WORKER_SECRET;
  const baoOrigin = env.PLATFOLIO_OPENBAO_URL;
  if (!directory || !workerKey || workerKey.length < 32 || !team || !callback ||
      (!workspace && (project || env.PLATFOLIO_DEPLOY_PROFILE !== 'spoke' || env.PLATFOLIO_INTEGRATION_MARKETPLACE !== 'on')) || !baoSecret || baoSecret.length < 32 || !baoOrigin) {
    throw new Error('Complete installation worker configuration before starting');
  }
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const bao = customerOpenBao(baoOrigin, baoSecret, directory);
  const railwayWorkspaceTokens = customerRailwayWorkspaceTokens(workspace ?? '', bao, fetch);
  const identityOrigin = env.PLATFOLIO_TEAM_OIDC_ORIGIN;
  const identitySecret = env.PLATFOLIO_TEAM_OIDC_SECRET;
  const teamIdentity = identityOrigin && identitySecret && identitySecret.length >= 32 &&
    URL.canParse(identityOrigin) && new URL(identityOrigin).origin === identityOrigin
    ? { origin: identityOrigin, secret: identitySecret } : undefined;
  const attachedBucket = new AsyncLocalStorage<CheckedR2>();
  const githubRegistry = new AsyncLocalStorage<GithubRegistryPull>();
  const upstreamRegistry = customerRegistryUpstream(bao.registry, undefined,
    env.PLATFOLIO_INTEGRATION_MARKETPLACE === 'on' ? (repository, request, credential) => {
      const pull = githubRegistry.getStore();
      if (!pull) throw new Error('Enable GitHub for this platform before using an upstream GHCR grant');
      return pull(repository, request, credential);
    } : undefined);
  const github = customerGithubConnection(bao);
  const registryOrigin = privateMarketplaceOrigin(env.PLATFOLIO_REGISTRY_ORIGIN);
  const enrollmentPlacement = env.PLATFOLIO_MARKETPLACE_ENROLLMENT;
  const managedEnrollment = registryOrigin && enrollmentPlacement ? spokeMarketplaceEnrollment(enrollmentPlacement, registryOrigin) : undefined;
  const marketplaceCopy = customerMarketplaceCopy(directory);
  const retainedRegistry = env.PLATFOLIO_RETAINED_REGISTRY;
  const retainedUser = env.PLATFOLIO_RETAINED_REGISTRY_USER;
  const retainedPassword = env.PLATFOLIO_RETAINED_REGISTRY_PASSWORD;
  if (Boolean(retainedUser) !== Boolean(retainedPassword) || (!retainedRegistry && retainedUser) ||
      (retainedRegistry?.startsWith('https:') && !retainedUser)) {
    throw new Error('Configure the private release registry and its dedicated credentials on the installation worker');
  }
  const registryBackend = retainedRegistry && {
    origin: retainedRegistry,
    ...(retainedUser ? { authorization: 'Basic ' + Buffer.from(`${retainedUser}:${retainedPassword}`).toString('base64') } : {}),
  };
  const artifactOrigin = privateMarketplaceOrigin(env.PLATFOLIO_MARKETPLACE_ARTIFACT_ORIGIN);
  const pairingSite = privateMarketplaceOrigin(env.PLATFOLIO_MARKETPLACE_PAIRING_SITE);
  const pairingName = env.PLATFOLIO_MARKETPLACE_PAIRING_NAME;
  const spokeId = env.PLATFOLIO_INSTALLATION_ID ?? env.RAILWAY_PROJECT_ID;
  const pairing = !managedEnrollment && registryOrigin && pairingSite && pairingName && spokeId
    ? spokeMarketplacePairing({ hub: registryOrigin, hubSite: pairingSite, spokeId, workspaceName: pairingName, vault: bao }) : undefined;
  const marketplace = customerMarketplaceConnection(registryOrigin, bao, fetch, managedEnrollment,
    registryBackend && artifactOrigin ? customerPublicationImages(team, registryBackend, artifactOrigin) : undefined, pairing);
  const registryRetention = registryBackend ? customerMarketplaceRetention(directory, team, registryBackend, marketplaceCopy.savedLayout) : undefined;
  const gatewayUrl = env.PLATFOLIO_SPOKE_REGISTRY_ORIGIN;
  const gatewayPort = Number(env.PLATFOLIO_SPOKE_REGISTRY_PORT ?? spokeRegistryPort);
  const listenHost = env.HOST ?? '::';
  const localGatewayHost = listenHost.includes(':') ? '[::1]' : '127.0.0.1';
  const gatewayOrigin = gatewayUrl ? customerRegistryOrigin(gatewayUrl) : undefined;
  if (gatewayOrigin && (!registryBackend || gatewayOrigin.origin === registryBackend.origin ||
      !Number.isInteger(gatewayPort) || gatewayPort < 1 || gatewayPort > 65535 || gatewayPort === Number(env.PORT ?? 8080))) {
    throw new Error('Configure a separate spoke registry origin and listener for the retained registry backend');
  }
  const sourceCommands = (connection: typeof github, registryPull?: GithubRegistryPull) =>
    customerSourceCommands(connection, team, registryPull ? customerRegistryUpstream(bao.registry, undefined, registryPull).pullImage : upstreamRegistry.pullImage,
      registryBackend || undefined, gatewayOrigin, registryPull
        ? image => image.origin === 'https://ghcr.io' ? registryPull(image.repo) : imageRegistryPull(image)
        : undefined);
  const imagePreparation = sourceCommands(github);
  const registryKeys = gatewayOrigin && registryRetention ? customerRegistryKeys(directory, team, registryRetention.status) : undefined;
  const registryCommands = customerRegistryCommands(registryKeys, gatewayOrigin);

  function registryReleaseStatus(status: PrivateRegistryReleaseStatus | undefined): PrivateRegistryReleaseStatus {
    if (status?.state === 'ready' && gatewayOrigin) return {
      ...status, registry: gatewayOrigin.origin, images: status.images.map(({ published, retained }) => ({
        published, retained: registryAlias(gatewayOrigin, retained),
      })),
    };
    return status ?? { state: 'unconfigured' };
  }
  const marketplaceOperations = customerMarketplaceOperations(team, marketplace, registryRetention?.retain);
  const railwaySession: RailwayAuthorizationSession = {};
  const providerOptions: Parameters<typeof railwaySpokeWorker>[0] = {
    connection: { callback, workspaceId: workspace ?? '', session: railwaySession,
      ...(client ? { clientId: client } : {}), ...(project ? { projectId: project } : {}) },
    directory, team, workerKey, bao, marketplace,
    sources: {
      ...customerBuildDeployments(team, registryBackend || undefined, gatewayOrigin, registryKeys || undefined),
      refreshAppSecret: (appId, { environment, name, service }) => {
        const attachment = attachedBucket.getStore();
        return isR2Input(name) && attachment?.address.appId === appId && attachment.address.environment === environment &&
          attachment.evidence.service === service;
      },
      appSecret: async (appId, { environment, name, service }) => {
        if (env.PLATFOLIO_INTEGRATION_MARKETPLACE === 'on' && isR2Input(name)) {
          if (environment === 'staging' || environment === 'production') {
            return bucketValue(attachedBucket.getStore(), { teamId: team, appId, environment }, service, name);
          }
          return;
        }
        if (name === sharedCredentialProvisionerInput) return bao.appSecrets.provisioner({ appId, environment }, service);
        return bao.appSecrets.read({ appId, environment, name }, service);
      },
      upstream: upstreamRegistry,
      async retained(artifact, verify) {
        if (!gatewayOrigin || !registryRetention || !registryKeys) return;
        const copy = await (verify ? registryRetention.recoveryCopy(artifact) : registryRetention.deploymentCopy(artifact));
        if (!copy) return;
        return {
          images: new Map(copy.images.map(({ published, retained }) => [published, registryAlias(gatewayOrigin, retained)])),
          credential: () => registryKeys.deployment(copy.receipt),
        };
      },
      async published({ selection, images }, verify) {
        const ticket = await marketplace.pullGrant(selection);
        const namespace = artifactNamespace(selection.platformId, selection.version);
        if (namespace !== ticket.namespace) throw new Error('Registry grant did not match this release');
        const scoped = artifactImages({ origin: ticket.registry }, namespace, images);
        if (verify) {
          const deadline = AbortSignal.timeout(120_000);
          for (const image of scoped) await verifyCustomerCopy({ origin: ticket.registry, authorization: registryAuthorization(ticket) }, image, deadline);
        }
        return { username: ticket.username, password: ticket.password };
      },
    },
  };
  const workspaceProvider = new AsyncLocalStorage<ReturnType<typeof railwaySpokeWorker>>();
  const provider = railwaySpokeWorker({ ...providerOptions,
    ...(env.PLATFOLIO_INTEGRATION_MARKETPLACE === 'on' ? {
      selectSource(template, retained) {
        const selected = () => {
          const binding = workspaceProvider.getStore();
          if (!binding) throw new Error('An active Railway integration is required for this operation');
          return binding.sourceFor(template);
        };
        return { ...retained, deploy: (...args) => selected().deploy(...args),
          remove: (...args) => selected().remove(...args) };
      },
    } : {}),
  });
  async function selectedRelease(runner: ReturnType<typeof railwaySpokeWorker>['launch'], selection: MarketplaceReleaseSelection | undefined) {
    if (!runner.needsRelease()) return;
    if (!selection) return registryOrigin ? null : undefined;
    const template = runner.read().template;
    return (await marketplace.catalog()).find((release) => release.template === template && release.installable &&
      release.version === selection.version && release.revision === selection.revision) ?? null;
  }
  return {
    directory, workerKey, team, workspace, project, railwayWorkspaceTokens, listenHost, localGatewayHost, gatewayPort,
    port: Number(env.PORT ?? 8080), bao, github, imagePreparation, marketplace, marketplaceCopy,
    registryReleaseStatus, registryRetention, registryBackend, gatewayOrigin, retainedUser, upstreamRegistry,
    registryFleetApi: env.PLATFOLIO_INTERNAL_API_ORIGIN,
    registryCommands, registryKeys, marketplaceOperations, selectedRelease, provider, providerOptions, sourceCommands, teamIdentity,
    runWithWorkspaceProvider: workspaceProvider.run.bind(workspaceProvider),
    runWithBucket: attachedBucket.run.bind(attachedBucket),
    attachedBucket: attachedBucket.getStore.bind(attachedBucket),
    runWithGithubRegistry: githubRegistry.run.bind(githubRegistry),
  };
}

export type InstallationRuntime = ReturnType<typeof installationRuntime>;
export type SpokeHosting = InstallationRuntime['provider'];
export const spokeHosting = hostingCapability<SpokeHosting>('private workspace hosting');
