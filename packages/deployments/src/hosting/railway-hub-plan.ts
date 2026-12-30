import { physicalServiceName } from '../../../contracts/src/index.ts';
import type { DevelopmentBillingConfig, MarketplaceCheckoutPolicy } from './hub-billing-config.ts';
import { installationInternalHttp, compileInstallationTemplate, installationRuntimeVariables } from '../../../workspaces/src/installation-plan.ts';
import { openBaoConfig } from '../../../workspaces/src/installation-topology.ts';
import { hubProjectName } from '../../../workspaces/src/railway-hub-target.ts';
import type { ArtifactConfig } from '../artifacts/marketplace-artifacts.ts';

export const hubTargets = {
  staging: { project: hubProjectName, environment: 'staging', instance: hubProjectName, installation: 'platfolio-hub' },
  preview: { project: 'platfolio-hub-preview', environment: 'staging', instance: 'hub-preview', installation: 'platfolio-hub-preview' },
  production: { project: hubProjectName, environment: 'production', instance: hubProjectName, installation: 'platfolio-hub-production' },
} as const;
export type HubTarget = keyof typeof hubTargets;
interface HubOptions {
  recoverySpoke?: string | undefined;
  stageSharedIdentity?: boolean;
  crossSpokeServices?: 'on' | 'off' | undefined;
  runtimeIntegrations?: 'on' | 'off' | undefined;
  serverRunner?: { installers?: string; compressedInstallers?: string; bootstrap: string; dnsOAuth?: string } | undefined;
  integrationReviewer?: string | undefined;
  stagingIntegrationPolicy?: string | undefined;
  catalogSigners?: string | undefined;
  stagingCatalogPolicy?: string | undefined;
  stagingPlatformCandidate?: string | undefined;
  spokeUpdateScope?: string | undefined;
  stagingCatalogCredentials?: { settings: boolean; accessKey: boolean } | undefined;
  mail?: HubMailSettings | undefined;
}
type HubMailSettings = Record<'PLATFOLIO_SMTP_HOST' | 'PLATFOLIO_SMTP_PORT' | 'PLATFOLIO_SMTP_USER' | 'PLATFOLIO_EMAIL_FROM', string>;

type HubStripeSettings = {
  account: string;
  mode: 'sandbox' | 'live';
  development?: DevelopmentBillingConfig;
  checkout?: MarketplaceCheckoutPolicy;
  connect?: { teamId: string; account: string; supportUrl: string };
};

export function hubHostname(value: string) {
  if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(value)) {
    throw new Error('Use a fully qualified lowercase hostname for each public hub service.');
  }
  return value;
}

export function hubPlan(target: HubTarget, resolveArtifact: (service: string) => string, hosts: {
  site: string; api: string; identity: string; artifacts?: string;
}, ownerEmail: string, launcher?: Record<string, string>, mailAdministrator?: string, releaseTag?: string, r2?: ArtifactConfig['r2'],
stripe?: HubStripeSettings, publisherTeam?: string,
spokeTags?: Record<string, string>, { recoverySpoke, stageSharedIdentity = false, crossSpokeServices, mail, runtimeIntegrations, integrationReviewer,
    stagingIntegrationPolicy, serverRunner, catalogSigners, stagingCatalogPolicy, stagingCatalogCredentials, stagingPlatformCandidate, spokeUpdateScope }: HubOptions = {}) {
  const { project, environment, instance, installation } = hubTargets[target];
  if (target === 'preview' && launcher) throw new Error('Preview does not provision private workspaces.');
  if (mail && target === 'preview') throw new Error('Preview does not configure the hub SMTP relay.');
  if (stripe && (target === 'preview' || stripe.mode !== (target === 'production' ? 'live' : 'sandbox'))) {
    throw new Error('Stripe belongs to the staging sandbox or the live production hub.');
  }
  const site = hubHostname(hosts.site);
  const api = hubHostname(hosts.api);
  const identity = hubHostname(hosts.identity);
  const artifacts = hosts.artifacts && hubHostname(hosts.artifacts);
  if (r2 && !artifacts) throw new Error('Configure the hub artifact hostname before selecting R2 storage.');
  if (artifacts && target === 'preview') throw new Error('Preview does not expose an OCI gateway.');
  if (artifacts && target === 'production' && !r2) {
    throw new Error('The production OCI gateway requires its own R2 storage.');
  }
  if (recoverySpoke && (target !== 'staging' || !r2 || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(recoverySpoke))) {
    throw new Error('Recover this publication only on the staging hub with its private registry.');
  }
  if (stagingPlatformCandidate && (target !== 'staging' || !r2)) throw new Error('Stage the private platform only on the staging hub with its own registry.');
  if (spokeUpdateScope && (target !== 'staging' || !launcher)) throw new Error('A retained update connection requires the staging hub installer.');
  if (stageSharedIdentity && !recoverySpoke) throw new Error('Stage Shared Identity only with the approved staging spoke.');
  if (serverRunner && (target !== 'staging' || runtimeIntegrations !== 'on')) throw new Error('Configure the Server runner on the staging hub with runtime integrations enabled.');
  if (crossSpokeServices && target !== 'staging') throw new Error('Enable shared services only on the staging pilot.');
  if (publisherTeam && !/^[\w-]{1,128}$/.test(publisherTeam)) throw new Error('Supply an approved hub publisher team ID.');
  if (stagingIntegrationPolicy && (target !== 'staging' || runtimeIntegrations !== 'on')) {
    throw new Error('Staging integration candidates require a staging hub with runtime integrations enabled.');
  }
  if ((catalogSigners || stagingCatalogPolicy) && (target !== 'staging' || runtimeIntegrations !== 'on')) {
    throw new Error('Catalog integrations require a staging hub with runtime integrations enabled.');
  }
  const integrationSettings = runtimeIntegrations ? { PLATFOLIO_INTEGRATION_MARKETPLACE: runtimeIntegrations,
    ...(stagingIntegrationPolicy ? { PLATFOLIO_STAGING_INTEGRATION_POLICY: stagingIntegrationPolicy } : {}),
  } : {};
  const publicHosts = [site, api, identity, ...(artifacts ? [artifacts] : [])];
  if (new Set(publicHosts).size !== publicHosts.length) throw new Error('Use distinct hostnames for the public hub services.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) throw new Error('Set an initial Keycloak owner email.');
  if (mailAdministrator && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(mailAdministrator)) {
    throw new Error('Use the exact local Keycloak UUID for the hub mail administrator.');
  }
  const siteOrigin = 'https://' + site;
  const apiOrigin = 'https://' + api;
  const identityOrigin = 'https://' + identity;
  const profile = { role: 'hub' as const, environment, name: project, registry: Boolean(artifacts), instanceId: instance };
  return compileInstallationTemplate({ ...profile, provider: 'railway' },
    resolveArtifact, (manifest) => {
      const runtime = installationRuntimeVariables({ site: siteOrigin, api: apiOrigin, identity: identityOrigin,
        internalApi: installationInternalHttp(physicalServiceName('api', environment) + '.railway.internal', manifest.spec.services.api!.port!) }, profile.role);
      if (serverRunner) {
        if (serverRunner.installers) manifest.spec.services.api!.env.PLATFOLIO_SERVER_RUNNER_INSTALLERS = serverRunner.installers;
        if (serverRunner.compressedInstallers !== undefined) {
          manifest.spec.services.api!.env.PLATFOLIO_SERVER_RUNNER_INSTALLERS_GZIP = serverRunner.compressedInstallers;
        }
        if (serverRunner.dnsOAuth) manifest.spec.services.api!.env.PLATFOLIO_SERVER_RUNNER_DNS_OAUTH = serverRunner.dnsOAuth;
        manifest.spec.services.api!.env.PLATFOLIO_SERVER_RUNNER_BOOTSTRAP = serverRunner.bootstrap;
        manifest.spec.services.site!.env.PLATFOLIO_SERVER_RUNNER_BOOTSTRAP = serverRunner.bootstrap;
        manifest.spec.services.api!.secrets.push({ name: 'PLATFOLIO_SERVER_RUNNER_SIGNING_KEY', source: 'preserve' });
      }
      if (stagingIntegrationPolicy) {
        manifest.spec.services.api!.secrets.push(
          { name: 'PLATFOLIO_STAGING_CANDIDATE_READ_ACCESS_KEY', source: 'preserve' },
          { name: 'PLATFOLIO_STAGING_CANDIDATE_READ_SECRET_KEY', source: 'preserve' },
        );
      }
      if (catalogSigners) manifest.spec.services.api!.env.PLATFOLIO_CATALOG_INTEGRATION_SIGNERS = catalogSigners;
      if (catalogSigners) {
        manifest.spec.services.api!.secrets.push({ name: 'PLATFOLIO_CATALOG_INTEGRATION_SETTINGS', source: 'preserve' });
      }
      if (target === 'staging') {
        manifest.spec.services.api!.env.PLATFOLIO_STAGING_PLATFORM_CANDIDATE = stagingPlatformCandidate ?? '';
        manifest.spec.services.api!.env.PLATFOLIO_RAILWAY_SPOKE_UPDATE_SCOPE = spokeUpdateScope ?? '';
        if (spokeUpdateScope) manifest.spec.services.api!.secrets.push({ name: 'PLATFOLIO_RAILWAY_SPOKE_UPDATE_TOKEN', source: 'preserve' });
        for (const service of ['api', 'site']) manifest.spec.services[service]!.env.PLATFOLIO_STAGING_CATALOG_POLICY = stagingCatalogPolicy ?? '';
        for (const [name, configured] of [
          ['PLATFOLIO_STAGING_CATALOG_ACCESS_KEY', stagingCatalogCredentials?.accessKey],
          ['PLATFOLIO_STAGING_CATALOG_SETTINGS', stagingCatalogCredentials?.settings],
        ] as const) {
          if (stagingCatalogPolicy && configured) manifest.spec.services.api!.secrets.push({ name, source: 'preserve' });
        }
      }
      const vault = manifest.spec.services.openbao!;
      const vaultHost = physicalServiceName('openbao', environment) + '.railway.internal';
      vault.env.BAO_LOCAL_CONFIG = openBaoConfig(vaultHost, 'hub-' + environment);
      for (const name of ['api', 'identity']) {
        manifest.spec.services[name]!.secrets.push({ name: 'PLATFOLIO_MAIL_RELAY_KEY', source: 'preserve' });
        if (launcher) manifest.spec.services[name]!.secrets.push({ name: 'PLATFOLIO_HUB_SIGN_IN_KEY', source: 'preserve' });
      }
      if (mail) manifest.spec.services.identity!.secrets.push({ name: 'PLATFOLIO_SMTP_PASSWORD', source: 'preserve' });
      if (launcher) manifest.spec.services.api!.secrets.push({ name: 'PLATFOLIO_HUB_BOOTSTRAP_KEY', source: 'preserve' });
      for (const name of ['site', 'api']) manifest.spec.services[name]!.secrets.push({ name: 'PLATFOLIO_WEB_SESSION_KEY', source: 'preserve' });
      if (artifacts) {
        const gateway = manifest.spec.services['artifact-gateway']!;
        const backend = manifest.spec.services['artifact-backend']!;
        if (r2) {
          // Leave any previous volume attached in Railway so the filesystem deployment can be restored.
          manifest.spec.resources.volumes = manifest.spec.resources.volumes.filter(({ service }) => service !== 'artifact-backend');
          Object.assign(backend.env, {
            'REGISTRY_STORAGE': 's3',
            'REGISTRY_STORAGE_S3_BUCKET': r2.bucket,
            'REGISTRY_STORAGE_S3_REGION': 'auto',
            'REGISTRY_STORAGE_S3_REGIONENDPOINT': r2.origin,
            'REGISTRY_STORAGE_S3_FORCEPATHSTYLE': 'true',
          });
          for (const name of ['REGISTRY_STORAGE_S3_ACCESSKEY', 'REGISTRY_STORAGE_S3_SECRETKEY']) {
            backend.secrets.push({ name, source: 'preserve' });
          }
        }
        const registry = {
          PLATFOLIO_ARTIFACT_ORIGIN: 'https://' + artifacts,
          PLATFOLIO_ARTIFACT_BACKEND: `http://${physicalServiceName('artifact-backend', environment)}.railway.internal:${backend.port}`,
          ...(r2 ? { PLATFOLIO_ARTIFACT_R2_ORIGIN: r2.origin, PLATFOLIO_ARTIFACT_R2_BUCKET: r2.bucket } : {}),
        };
        gateway.domains = [artifacts];
        gateway.environmentDomains = environment === 'staging' ? { staging: [artifacts] } : {};
        gateway.env = { ...registry, PORT: String(gateway.port), HOST: '::' };
        Object.assign(manifest.spec.services.api!.env, registry);
        for (const service of [gateway, manifest.spec.services.api!]) service.secrets.push({ name: 'PLATFOLIO_ARTIFACT_KEY', source: 'preserve' });
      }
      // Advance staging onto the new migration ledger within its existing database.
      const productStore = target === 'staging' ? { PLATFOLIO_DB_SCHEMA: 'platfolio_product' } : {};
      if (stripe) manifest.spec.services.api!.secrets.push(
        { name: 'PLATFOLIO_STRIPE_KEY', source: 'preserve' },
        { name: 'PLATFOLIO_STRIPE_WEBHOOK_SECRET', source: 'preserve' },
      );
      if (environment === 'staging' && stripe?.connect) manifest.spec.services.api!.secrets.push(
        { name: 'PLATFOLIO_STRIPE_CONNECT_WEBHOOK_SECRET', source: 'preserve' },
      );
      const settings = {
        api: { host: api, env: { ...runtime.api, ...productStore, ...integrationSettings, PLATFOLIO_INSTALLATION_ID: installation,
          ...(integrationReviewer ? { PLATFOLIO_HUB_INTEGRATION_REVIEWER_SUBJECT: integrationReviewer } : {}),
          PLATFOLIO_DEVELOPMENT_SUBSCRIPTIONS: environment === 'staging' && stripe?.development ? JSON.stringify(stripe.development) : '',
          PLATFOLIO_STRIPE_MODE: stripe?.mode ?? 'off', ...(stripe ? { PLATFOLIO_STRIPE_ACCOUNT: stripe.account } : {}),
          PLATFOLIO_STRIPE_CHECKOUT: stripe?.checkout?.paused || (!stripe?.checkout && stripe?.mode !== 'sandbox') ? 'paused' : 'open',
          PLATFOLIO_STRIPE_RELEASE_PILOT: JSON.stringify(stripe?.checkout?.connectPilot ?? stripe?.checkout?.coveragePilot ??
            stripe?.checkout?.pilot ?? stripe?.checkout?.firstPartyRelease ?? stripe?.checkout?.catalog) ?? '',
          ...(target !== 'preview' ? { PLATFOLIO_MARKETPLACE_PUBLISHER_TEAM: publisherTeam ?? '' } : {}),
          ...(target === 'staging' ? { PLATFOLIO_STAGING_RECOVERY_SPOKE: recoverySpoke ?? '',
            PLATFOLIO_STAGING_SHARED_IDENTITY: stageSharedIdentity ? 'on' : 'off' } : {}),
          ...(crossSpokeServices ? { PLATFOLIO_CROSS_SPOKE_SERVICES: crossSpokeServices } : {}),
          PLATFOLIO_STRIPE_CONNECT_PILOT: environment === 'staging' && stripe?.connect ? JSON.stringify({
            teamId: stripe.connect.teamId, account: stripe.connect.account, supportUrl: stripe.connect.supportUrl,
          }) : '',
          ...(releaseTag ? { PLATFOLIO_RELEASE_TAG: releaseTag } : {}), ...launcher } },
        site: { host: site, env: { ...runtime.site, ...integrationSettings,
          ...(spokeTags ? { PLATFOLIO_SPOKE_RELEASE_TAGS: JSON.stringify(spokeTags) } : {}) } },
        identity: { host: identity, env: { ...runtime.identity, PLATFOLIO_INSTALL_OWNER_EMAIL: ownerEmail,
          ...mail,
          ...(mailAdministrator ? { 'PLATFOLIO_MAIL_ADMIN_SUBJECT': mailAdministrator } : {}) } },
      };
      for (const [name, { host, env }] of Object.entries(settings)) {
        const service = manifest.spec.services[name]!;
        service.domains = [host];
        service.environmentDomains = environment === 'staging' ? { staging: [host] } : {};
        Object.assign(service.env, env);
        const overrides = service.environmentValues?.[environment];
        if (overrides) {
          for (const [key, value] of Object.entries(env)) {
            if (Object.hasOwn(overrides, key)) overrides[key] = value;
          }
        }
      }
    });
}
