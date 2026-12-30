import { stripeCoverage } from './stripe-coverage.ts';
import type { InstallationReconciler } from '@platfolio/contracts/installation-deployment';
import { gatewayProfile } from '@platfolio/kernel/gateway-profile-node';
import { configuredInstallationRole } from '@platfolio/contracts/installation-runtime';
import { railwayTemplateDigest, type RailwayTemplateConfig } from '../../../packages/contracts/src/railway-template.ts';
import { createKernel, disposeKernel, type KernelContext } from '@platfolio/kernel';
import { railwayInstallationAccess, railwayInstallationProvider, type RailwayInstallationConfig } from '../../../packages/contracts/src/railway-installation.ts';
import { installationAuthorizationCallback } from './installation-launch.ts';
import type { InstallationProvider } from '../../../packages/contracts/src/installation-provider.ts';
import { CONTRACT_VERSION, EndpointKeySource, IdentityConfigSchema, redactCredentialShaped, type HubSignInTrust } from '@platfolio/contracts';
import { hostingIngress, type InstallationRole } from './routes.ts';
import { describeAllowedOriginsConfig, parseAllowedOrigins, type CorsBootConfig } from './cors.ts';
import type { StarterLaunch } from '@platfolio/deployments/hosting/starter-launch';
import { customerLaunch, customerLaunchConfig, privateHostingPlugin, type CustomerLaunchConfig } from './customer-launch.ts';
import { isReleaseTag } from '../../../packages/manifest/src/release-tag.ts';
import { keycloakNotificationDirectory } from './notification-directory.ts';
import { artifactConfigFromEnv, type ArtifactConfig } from '@platfolio/deployments/artifacts/marketplace-artifacts';
import { stagingCatalogRecovery } from './catalog-recovery.ts';
import { hubProofHeader, hubSignInConfig } from './hub-sign-in.ts';
import { configuredHubSignInRegistration, spokeSignInRegistration } from './hub-sign-in-registration.ts';
import { configuredIdentityMail } from './identity-mail.ts';
export { configuredIdentityMail } from './identity-mail.ts';
import { supportConfigFromEnv, type SupportConfig } from '@platfolio/workspaces/support-config';
import { supportWorkerClient, supportWorkerFromEnv, type SupportWorkerConnection } from './support-worker-client.ts';
import { stripeDevelopment } from './stripe-development.ts';
import { stripeCheckout, stripeCheckoutConfig, type StripeCheckoutConfig } from './stripe-checkout.ts';
import { stripeConnect } from './stripe-connect.ts';

export { ALLOWED_ORIGINS_ENV, describeAllowedOriginsConfig, parseAllowedOrigins, type CorsBootConfig } from './cors.ts';
export { installationAuthorizationCallback };
export { installationBootstrap } from './installation-bootstrap.ts';
export { configuredHubSignInRegistration } from './hub-sign-in-registration.ts';
export { privateSetupIdentity } from './private-setup.ts';
export { customerLaunch } from './customer-launch.ts';

export interface BootConfig {
  issuer: string;
  previousIdentityIssuer?: string;
  audience: string;
  role?: InstallationRole;
  marketplaceEnabled?: boolean;
  stripeCheckout?: StripeCheckoutConfig;
  support?: SupportConfig;
  supportWorker?: SupportWorkerConnection;
  artifacts?: ArtifactConfig;
  marketplacePublisherTeam?: string;
  installation?: { configuration: RailwayInstallationConfig; returnTo: string };
  installationProvider?: { provider: InstallationProvider; returnTo: string };
  starterLaunch?: StarterLaunch;
  plugins?: Pick<Awaited<ReturnType<typeof import('../../../packages/kernel/src/plugin-loader.ts').loadPlugins>>, 'digest' | 'hosting' | 'installation'> &
    Partial<Pick<Awaited<ReturnType<typeof import('../../../packages/kernel/src/plugin-loader.ts').loadPlugins>>, 'deploymentDependencies'>>;
  infrastructure?: readonly import('@platfolio/kernel').HostingPlugin[];
  customerLaunch?: CustomerLaunchConfig;
  hubIdentity?: HubSignInTrust;
  hubSignInKey?: string;
  spokeSignInRegistration?: string;
  privateSetupKey?: string;
  hubBootstrapKey?: string;
  jwksUri?: string;
  host: string;
  port: number;
  build: { version: string | null; commit: string; buildTime: string };
  /**
   * Browser origins allowed to call this API cross-origin (see `cors.ts` for the contract). Absent or empty
   * means cross-origin use is **not enabled**: the safe default, and the reason a UI on another host needs its
   * origin named in the composition rather than inferred at runtime.
   */
  cors?: CorsBootConfig;
  /** Absent unless PLATFOLIO_EMAIL_DRIVER names one. There is no default: an unconfigured control plane has
   *  no sender at all, rather than one that mails people under an identity no operator chose. */
  email?: import('@platfolio/kernel').EmailConfigInput;
  mailRelayKey?: string;
  notificationDirectory?: { client: string; secret: string };
  /**
   * Source control (D22, git driver per D50). Absent means the kernel's `none` driver: the repository
   * operations answer 503 `source-control-not-configured` rather than inventing a plan.
   */
  scm?: import('@platfolio/kernel').ScmConfigInput;
}

/** Fail closed on missing identity config: a control plane that starts without knowing its issuer is an open door with a logo on it. */
export function configFromEnv(env: NodeJS.ProcessEnv): BootConfig {
  const missing = ['PLATFOLIO_IDENTITY_ISSUER', 'PLATFOLIO_IDENTITY_AUDIENCE'].filter((k) => !env[k]);
  if (missing.length > 0) throw new Error(`control-plane cannot start: ${missing.join(', ')} is not set (Slice 1 has no default issuer)`);
  // Cross-origin policy (see `cors.ts`). Parsed here, so a malformed list is a configuration error the operator
  // sees before anything is listening, rather than a policy that quietly means something else. An unset
  // variable yields the empty list, which the transport reads as "cross-origin is not enabled".
  // Read as a literal `env.NAME` rather than through `ALLOWED_ORIGINS_ENV`: the environment registry discovers
  // variables by scanning configuration for that shape, and a name that only ever appears as a constant is a
  // name the registry cannot see. The constant and this spelling are kept identical by the test that uses both.
  const allowedOrigins = parseAllowedOrigins(env.PLATFOLIO_ALLOWED_ORIGINS);
  const role = configuredInstallationRole(env);
  const profile = role && gatewayProfile(role);
  const launchesWorkspaces = profile && profile.has('workspace-launch');
  if (launchesWorkspaces && (env.PLATFOLIO_LAUNCH_WORKER_URL || env.PLATFOLIO_LAUNCH_WORKER_KEY || env.PLATFOLIO_LAUNCH_TEAM)) {
    throw new Error('The hub cannot use a private deployment worker');
  }
  const marketplaceEnabled = profile?.has('marketplace-hub') ?? false;
  const support = supportConfigFromEnv(env, profile);
  const supportWorker = profile ? profile.bind('support-publishing', () => supportWorkerFromEnv(env)) : undefined;
  if (supportWorker && (!support || !('publisherKey' in support))) throw new Error('Configure private feedback before connecting its support worker');
  const stripe = stripeCheckoutConfig(env, allowedOrigins[0]);
  if (stripe && !marketplaceEnabled) throw new Error('Stripe Checkout is available only on the marketplace hub.');
  const launcher = customerLaunchConfig(env, allowedOrigins);
  const templateCode = env.PLATFOLIO_RAILWAY_INSTALL_TEMPLATE;
  const templateDigest = env.PLATFOLIO_RAILWAY_INSTALL_CONFIG_SHA;
  const revision = env.PLATFOLIO_RAILWAY_INSTALL_REVISION;
  const installerJson = env.PLATFOLIO_RAILWAY_INSTALL_CONFIG_JSON;
  const artifacts = artifactConfigFromEnv(env);
  if (artifacts && !marketplaceEnabled) throw new Error('Artifact registry delivery requires a marketplace hub');
  const clientId = env.PLATFOLIO_HUB_RAILWAY_OAUTH_CLIENT;
  const callbackValue = env.PLATFOLIO_HUB_RAILWAY_OAUTH_CALLBACK;
  const returnTo = allowedOrigins[0];
  let installation: BootConfig['installation'];
  if (templateDigest || clientId || callbackValue || installerJson) {
    const callback = callbackValue && new URL(callbackValue);
    if (!marketplaceEnabled || (launchesWorkspaces && !installerJson) || !returnTo || !clientId || !callback ||
        callback.protocol !== 'https:' || callback.username || callback.password || callback.search || callback.hash ||
        callback.pathname !== installationAuthorizationCallback || !templateCode || !/^[a-zA-Z0-9_-]{6,64}$/.test(templateCode) ||
        !templateDigest || !/^[0-9a-f]{64}$/.test(templateDigest) || !revision || !/^[0-9a-f]{40}$/.test(revision)) {
      throw new Error('The hub launcher requires a verified template, exact OAuth callback and browser origin');
    }
    let installer: RailwayTemplateConfig | undefined;
    if (installerJson) {
      try {
        const artifact = JSON.parse(installerJson) as { sourceCommit?: string; serializedConfig?: RailwayTemplateConfig };
        if (artifact.sourceCommit !== revision || !artifact.serializedConfig?.services ||
            railwayTemplateDigest(artifact.serializedConfig) !== templateDigest) throw new Error('Installer pin mismatch');
        installer = artifact.serializedConfig;
      } catch {
        throw new Error('The installer artifact must match the configured release and digest');
      }
    }
    installation = { configuration: { clientId, callback: callback.href, templateCode, templateDigest, revision,
      ...(installer ? { installer } : {}) }, returnTo };
  }

  const notificationClient = env.PLATFOLIO_NOTIFICATION_DIRECTORY_CLIENT;
  const notificationSecret = env.PLATFOLIO_NOTIFICATION_DIRECTORY_SECRET;
  if ((notificationClient || notificationSecret) && !(notificationClient && notificationSecret)) {
    throw new Error('The notification directory requires both its service client ID and secret');
  }
  const releaseTag = env.PLATFOLIO_RELEASE_TAG || null;
  if (releaseTag !== null && !isReleaseTag(releaseTag)) {
    throw new Error('control-plane cannot start: PLATFOLIO_RELEASE_TAG must be a bare SemVer tag');
  }
  const hubIdentity = hubSignInConfig(env.PLATFOLIO_HUB_IDENTITY_ISSUER, env.PLATFOLIO_HUB_IDENTITY_CLIENT);
  return {
    ...(env.PLATFOLIO_MAIL_RELAY_KEY ? { mailRelayKey: env.PLATFOLIO_MAIL_RELAY_KEY } : {}),
    ...(hubIdentity ? { hubIdentity } : {}),
    ...(env.PLATFOLIO_HUB_SIGN_IN_KEY ? { hubSignInKey: env.PLATFOLIO_HUB_SIGN_IN_KEY } : {}),
    ...(env.PLATFOLIO_HUB_SIGN_IN_REGISTRATION ? { spokeSignInRegistration: env.PLATFOLIO_HUB_SIGN_IN_REGISTRATION } : {}),
    ...(env.PLATFOLIO_PRIVATE_SETUP_KEY ? { privateSetupKey: env.PLATFOLIO_PRIVATE_SETUP_KEY } : {}),
    ...(env.PLATFOLIO_HUB_BOOTSTRAP_KEY ? { hubBootstrapKey: env.PLATFOLIO_HUB_BOOTSTRAP_KEY } : {}),
    issuer: env.PLATFOLIO_IDENTITY_ISSUER as string,
    ...(env.PLATFOLIO_PREVIOUS_IDENTITY_ISSUER ? { previousIdentityIssuer: env.PLATFOLIO_PREVIOUS_IDENTITY_ISSUER } : {}),
    audience: env.PLATFOLIO_IDENTITY_AUDIENCE as string,
    ...(role ? { role } : {}),
    marketplaceEnabled,
    ...(stripe ? { stripeCheckout: stripe } : {}),
    ...(support ? { support } : {}),
    ...(supportWorker ? { supportWorker } : {}),
    ...(artifacts ? { artifacts } : {}),
    ...(env.PLATFOLIO_MARKETPLACE_PUBLISHER_TEAM ? { marketplacePublisherTeam: env.PLATFOLIO_MARKETPLACE_PUBLISHER_TEAM } : {}),
    ...(launcher ? { customerLaunch: launcher } : {}),
    ...(installation ? { installation } : {}),
    ...(notificationClient && notificationSecret ? { notificationDirectory: { client: notificationClient, secret: notificationSecret } } : {}),
    ...(env.PLATFOLIO_IDENTITY_JWKS_URI ? { jwksUri: env.PLATFOLIO_IDENTITY_JWKS_URI } : {}),
    host: env.HOST ?? '0.0.0.0',
    port: Number(env.PORT ?? 8080),
    // The cross-origin decision, forwarded always. `cors` absent from a BootConfig assembled by hand means the
    // same thing as an empty list -- cross-origin is not enabled -- so there is no second spelling of "no list"
    // for a caller to get wrong, and nothing here re-reads process.env.
    cors: { allowedOrigins },
    build: {
      version: releaseTag,
      commit: env.PLATFOLIO_COMMIT ?? '0'.repeat(40),
      buildTime: env.PLATFOLIO_BUILD_TIME ?? new Date(0).toISOString(),
    },
      // Email is configured or absent -- never defaulted on. A control plane that quietly gains a sender can
      // mail people under an identity no operator chose, and only the driver knows whether anything was
      // delivered. D4 applies to its credential: a name and a presence check, the value never leaves here.
      ...(env.PLATFOLIO_EMAIL_DRIVER === undefined ? {} : {
        email: {
          driver: env.PLATFOLIO_EMAIL_DRIVER as 'smtp' | 'mailpit' | 'memory',
          from: env.PLATFOLIO_EMAIL_FROM ?? 'platfolio@localhost',
          ...(env.PLATFOLIO_SMTP_HOST === undefined ? {} : { host: env.PLATFOLIO_SMTP_HOST }),
          ...(env.PLATFOLIO_SMTP_PORT === undefined ? {} : { port: Number(env.PLATFOLIO_SMTP_PORT) }),
          ...(env.PLATFOLIO_SMTP_SECURE === undefined ? {} : { secure: env.PLATFOLIO_SMTP_SECURE === 'true' }),
          ...(env.PLATFOLIO_SMTP_STARTTLS === undefined ? {} : { startTls: env.PLATFOLIO_SMTP_STARTTLS as 'require' | 'allow' | 'off' }),
          ...(env.PLATFOLIO_SMTP_USER === undefined ? {} : { user: env.PLATFOLIO_SMTP_USER }),
          ...(env.PLATFOLIO_SMTP_PASSWORD === undefined ? {} : { password: env.PLATFOLIO_SMTP_PASSWORD }),
          ...(env.PLATFOLIO_MAILPIT_URL === undefined ? {} : { baseUrl: env.PLATFOLIO_MAILPIT_URL }),
        },
      }),
      // Source control (D22, git driver added by D50's maintainer point). `ctx.scm` is always installed; with
      // nothing configured it is the `none` driver and the two repository operations answer 503 rather than
      // pretending to have read a tenant's platform. Same rule as email: a capability that may be absent is a
      // value, never a hole in the route table -- and a hole there is how "not configured" becomes a 404 on a
      // real endpoint.
      //
      // PLATFOLIO_SCM_DRIVER states the choice; when it is unset, app credentials mean `github-app` and
      // anything else means none. The inference exists only because github-app was the sole driver until git
      // arrived. An explicit `git` is never overridden by the presence of app credentials: GitHub is a wrapper
      // over git, so the portable transport is the one an operator should be able to ask for directly.
      ...(env.PLATFOLIO_SCM_DRIVER === 'git'
        ? {
            scm: {
              driver: 'git' as const,
              ...(env.PLATFOLIO_GIT_HOST === undefined ? {} : { host: env.PLATFOLIO_GIT_HOST }),
              ...(env.PLATFOLIO_GIT_TRANSPORT === undefined ? {} : { transport: env.PLATFOLIO_GIT_TRANSPORT as 'https' | 'ssh' }),
              // A blank is treated as absent: `PLATFOLIO_GIT_TOKEN=${PLATFOLIO_GIT_TOKEN:-}` in a Compose file
              // yields an empty string, and forwarding that into a `min(8)` schema would fail startup with a
              // zod error instead of the driver's own, useful "no token was supplied" message.
              ...(env.PLATFOLIO_GIT_TOKEN?.trim() ? { gitToken: env.PLATFOLIO_GIT_TOKEN!.trim() } : {}),
            },
          }
        : env.PLATFOLIO_SCM_DRIVER === 'none'
          ? { scm: { driver: 'none' as const } }
          : env.PLATFOLIO_GITHUB_APP_ID === undefined || env.PLATFOLIO_GITHUB_INSTALLATION_ID === undefined
            ? {}
            : {
                scm: {
                  driver: 'github-app' as const,
                  appId: Number(env.PLATFOLIO_GITHUB_APP_ID),
                  installationId: Number(env.PLATFOLIO_GITHUB_INSTALLATION_ID),
                  ...(env.PLATFOLIO_GITHUB_PRIVATE_KEY === undefined ? {} : { privateKeyPem: env.PLATFOLIO_GITHUB_PRIVATE_KEY }),
                },
              }),
  };
}

/**
 * Say something useful about a boot failure.
 *
 * The first version printed only `error.message`. On staging's first boot that produced a log line reading
 * `control-plane: cannot start: ` -- an empty message, no name, no stack, no cause -- which is a fail-closed
 * path that fails closed *and* blind: the container refused correctly and told nobody why. A machine that
 * refuses must also explain, or the operator has to guess between "configuration is missing" and "a dependency
 * threw on the way in".
 *
 * Redaction is not optional here. Stack frames quote the very strings that failed, so a DSN with a password
 * would otherwise land in the provider's log stream -- which is platfolio reading a tenant's secret, by
 * accident, in the one component that promises not to (D4).
 */
export function describeBootFailure(error: unknown): string {
  const e = error as { name?: string; message?: string; stack?: string; cause?: unknown; errors?: unknown };
  // A thrown non-Error (a string, a domain object) used to render as `Error: (no message)`, which is how a real
  // reason disappears: the boot path lost whatever was thrown the moment it was not an Error instance.
  if (typeof error === 'string' || typeof error === 'number' || typeof error === 'bigint') {
    return `thrown value (${typeof error}): ${redactCredentialShaped(String(error)).slice(0, 240)}`;
  }
  const name = typeof e?.name === 'string' && e.name.length > 0 ? e.name : 'Error';
  const message = typeof e?.message === 'string' && e.message.length > 0 ? e.message : '(no message)';
  const parts = [`${name}: ${redactCredentialShaped(message)}`];
  // AggregateError is what a connection pool throws when several attempts fail, and `pg-pool` uses it -- so the
  // one error type that carried staging's actual boot failure was the one whose contents were invisible: its
  // `message` is empty and the reasons live in `.errors`. Listing them, redacted and capped, is the difference
  // between "cannot start: AggregateError" and "cannot start: AggregateError -- [ECONNREFUSED, ...]".
  const aggregate = e?.errors as Array<{ name?: string; message?: string }> | undefined;
  if (Array.isArray(aggregate) && aggregate.length > 0) {
    const inner = aggregate.slice(0, 4).map((x) => `${x?.name ?? 'Error'}: ${redactCredentialShaped(String(x?.message ?? '(no message)'))}`);
    parts.push(`aggregated ${String(aggregate.length)} error(s): ${inner.join('; ')}${aggregate.length > 4 ? ` (+${String(aggregate.length - 4)} more)` : ''}`);
  }
  // The cause chain, because a wrapped failure is where the real reason lives -- one level deep is enough to
  // turn "database error" into "schema platfolio does not exist", and deeper chains are noise at boot.
  const cause = e?.cause as { name?: string; message?: string } | undefined;
  if (cause && (typeof cause.message === 'string' || typeof cause.name === 'string')) {
    parts.push(`caused by ${cause.name ?? 'Error'}: ${redactCredentialShaped(String(cause.message ?? '(no message)'))}`);
  }
  const frames = typeof e?.stack === 'string'
    ? e.stack.split('\n').slice(1).filter((l) => l.trim().startsWith('at ')).slice(0, 3).map((l) => l.trim())
    : [];
  if (frames.length > 0) parts.push(redactCredentialShaped(frames.join(' | ')));
  return parts.join(' -- ');
}

export async function boot(config: BootConfig, fetchImpl: typeof fetch = fetch,
  gateways: readonly import('@platfolio/kernel').ExtensionDescriptor[] = []) {
  return composeControlPlane(config, fetchImpl, (...args) => [
    ...hostingIngress(...args), ...gateways, ...stagingCatalogRecovery(config.role && gatewayProfile(config.role).has('marketplace-hub'), config.artifacts, process.env, fetchImpl),
  ]);
}

function hubInstallationProvider(config: BootConfig, fetchImpl: typeof fetch) {
  if (config.installationProvider) {
    const installed = config.installationProvider;
    return { id: installed.provider.id, returnTo: installed.returnTo, bind: () => installed.provider, bindWorkspace: undefined };
  }
  if (config.installation) {
    const { configuration, returnTo } = config.installation;
    return { id: 'railway', returnTo,
      bind: (reconciler: InstallationReconciler) => railwayInstallationProvider(configuration, fetchImpl, undefined, undefined, reconciler),
      bindWorkspace: (reconciler: InstallationReconciler) => {
        const connect = railwayInstallationAccess(configuration, fetchImpl, undefined, undefined, reconciler);
        return (token: string, workspaceId: string) => connect(token, undefined, workspaceId);
      },
    };
  }
}

export async function composeControlPlane(config: BootConfig, fetchImpl: typeof fetch, extensions: typeof hostingIngress) {
  // Checked before anything starts: refusing after the listener is open would leave a half-booted control plane
  // holding a port, which is worse than not starting.
  if (!config.jwksUri) throw new Error('control-plane cannot start: PLATFOLIO_IDENTITY_JWKS_URI is not set -- identity would refuse every token, and starting in order to refuse everything is not the same as being able to serve');

  const profile = config.role && gatewayProfile(config.role);
  const { previousIdentityIssuer } = config;
  if (previousIdentityIssuer) {
    const realm = '/realms/platfolio';
    const issuers = [config.issuer, previousIdentityIssuer];
    const isExactRealm = (value: string) => {
      const url = URL.parse(value);
      return url?.protocol === 'https:' && url.port === '' && url.origin + realm === value;
    };
    if (!profile || !profile.has('domain-sign-in') || config.issuer === previousIdentityIssuer || !issuers.every(isExactRealm) ||
        !issuers.some((value) => /^https:\/\/[a-z0-9-]+\.up\.railway\.app\/realms\/platfolio$/.test(value))) {
      throw new Error('The private workspace identity address change is invalid');
    }
  }
  const identity = IdentityConfigSchema.parse({
    issuer: config.issuer,
    audience: config.audience,
    ...(config.jwksUri ? { jwksUri: config.jwksUri } : {}),
    allowedAlgorithms: ['RS256'],
  });
  const launchesWorkspaces = profile && profile.has('workspace-launch');
  const marketplaceEnabled = profile ? profile.has('marketplace-hub') : config.marketplaceEnabled ?? false;
  if (launchesWorkspaces && (config.customerLaunch || config.starterLaunch || config.hubIdentity || config.infrastructure?.length)) {
    throw new Error('The hub cannot use private deployment or identity capabilities');
  }
  if (profile && profile.has('app-hosting') && (config.installation || config.installationProvider || config.artifacts)) {
    throw new Error('Private installations cannot provide hub launch or artifact services');
  }
  const storeUrl = process.env.PLATFOLIO_DB_URL;
  const supportsFeedback = profile && profile.has(config.support && 'publisherKey' in config.support ? 'support-publishing' : 'support-intake');
  if (config.support && (!supportsFeedback || config.support.role !== config.role || !storeUrl)) {
    throw new Error('Project feedback requires its configured installation role and persistent storage.');
  }
  if (config.stripeCheckout && (!marketplaceEnabled || !storeUrl)) throw new Error('Stripe Checkout requires a marketplace hub with persistent storage.');
  if (config.stripeCheckout?.mode === 'live' && config.stripeCheckout.checkout?.coveragePilot) {
    throw new Error('Coverage checkout pilot requires Stripe sandbox mode.');
  }
  if (config.stripeCheckout?.checkout?.connectPilot &&
      (config.stripeCheckout.mode !== 'sandbox' || config.stripeCheckout.checkout.connectPilot.sellerTeamId !== config.stripeCheckout.connect?.teamId)) {
    throw new Error('The sandbox Connect checkout pilot requires the configured Connect seller.');
  }
  const stripePolicy = config.stripeCheckout?.checkout;
  if (stripePolicy?.firstPartyRelease && (stripePolicy.firstPartyRelease.sellerTeamId !== config.marketplacePublisherTeam ||
      stripePolicy.pilot || stripePolicy.connectPilot || stripePolicy.coveragePilot)) {
    throw new Error('First-party checkout requires the configured marketplace publisher and one checkout policy.');
  }
  if (stripePolicy?.catalog && (stripePolicy.catalog.sellerTeamId !== config.marketplacePublisherTeam ||
      stripePolicy.pilot || stripePolicy.firstPartyRelease || stripePolicy.connectPilot || stripePolicy.coveragePilot)) {
    throw new Error('Catalog checkout requires the configured marketplace publisher and one checkout policy.');
  }
  if (config.stripeCheckout?.mode === 'live' && stripePolicy?.paused === false &&
      !stripePolicy.pilot && !stripePolicy.firstPartyRelease && !stripePolicy.catalog) {
    throw new Error('Opening live Stripe checkout requires an approved release pilot or marketplace catalog.');
  }
  // A control plane with no database is a development mode, not a broken one -- but it has to say so. The
  // previous shape omitted the `store` config entirely when PLATFOLIO_DB_URL was unset, so the Store service
  // was never installed and boot died with `required capability "store" is not present`: true, and useless,
  // because the cause was a missing line of configuration rather than a missing plugin. The container that
  // CI builds has no database, and this is what made that visible.
  const storeConfig = storeUrl
    ? { driver: 'postgres' as const, connectionString: storeUrl,
      ...(process.env.PLATFOLIO_DB_SCHEMA ? { schema: process.env.PLATFOLIO_DB_SCHEMA } : {}),
      ...(process.env.PLATFOLIO_DB_MIGRATE === 'true' ? { migrate: true } : {}) }
    : { driver: 'memory' as const };
  if (!storeUrl) {
    process.emitWarning('PLATFOLIO_DB_URL is not set: running on the in-memory store. Nothing survives a restart -- this is development, not a deployment.');
  }
  const ownerSubject = config.customerLaunch?.ownerSubject;
  const installationTeamId = config.customerLaunch?.teamId;
  if (config.privateSetupKey && (!ownerSubject || !installationTeamId || marketplaceEnabled || !/^[A-Za-z0-9_-]{32,128}$/.test(config.privateSetupKey))) {
    throw new Error('Private email setup requires a private owner workspace and its Keycloak setup grant');
  }
  const hubIdentity = config.hubIdentity && hubSignInConfig(config.hubIdentity.issuer, config.hubIdentity.clientId);
  const spokeRegistration = config.spokeSignInRegistration && spokeSignInRegistration(config.spokeSignInRegistration, fetchImpl);
  if ((hubIdentity || spokeRegistration) && (!installationTeamId || marketplaceEnabled || !storeUrl || hubIdentity?.issuer === config.issuer ||
    (spokeRegistration && spokeRegistration.trust.issuer === config.issuer))) {
    throw new Error('Hub identity requires a private workspace with a database and a distinct issuer');
  }
  if (ownerSubject && (!storeUrl || marketplaceEnabled || !installationTeamId)) {
    throw new Error('First owner setup requires a private installation and persistent storage');
  }
  const installation = hubInstallationProvider(config, fetchImpl);
  if (config.hubSignInKey && (!marketplaceEnabled || !config.installation)) {
    throw new Error('The hub sign-in registration key requires the managed hub installer');
  }
  const hubRegistrar = configuredHubSignInRegistration(config, fetchImpl);
  const launch = config.customerLaunch && customerLaunch(config.customerLaunch, fetchImpl);
  const connectedSeller = marketplaceEnabled && config.stripeCheckout ? stripeConnect(config.stripeCheckout, fetchImpl) : undefined;
  let running: KernelContext | undefined;
  const infrastructure = [...(config.infrastructure ?? (launch ? [privateHostingPlugin(launch, async (instance, environment) => {
    if (!running) throw new Error('The private installation is starting');
    const saved = await running.store.getMarketplaceInstall(instance.teamId, instance.name);
    if (!saved || saved.instance.id !== instance.id || !saved.receipt.release.bundle) return;
    const active = environment === 'staging' || environment === 'production'
      ? await running.store.getMarketplaceReleasePin(instance.id, environment) : undefined;
    const receipt = active && active.receiptId !== saved.receipt.id
      ? (await running.store.findRetainedMarketplaceRelease(instance.id, active.release))?.receipt : saved.receipt;
    if (!receipt || active && active.receiptId !== receipt.id) throw new Error('The verified release receipt is unavailable');
    const release = receipt.release;
    const { platformId, version, descriptorDigest, images } = release;
    return { selection: { platformId, version, descriptorDigest }, images, receiptId: receipt.id };
  })] : [])), ...(config.plugins?.hosting ?? [])];
  const relay = configuredIdentityMail(config, fetchImpl);
  const defaultProvider = infrastructure[0]?.describe().provider;
  const ctx = await createKernel({
    ...(profile ? { gatewayProfile: profile } : {}),
    ...(config.plugins?.deploymentDependencies ? { deploymentDependencies: config.plugins.deploymentDependencies } : {}),
    ...(!launchesWorkspaces && infrastructure.length === 0 && config.infrastructure === undefined && !storeUrl
      ? { provider: 'fake', providerAliases: { railway: 'fake' } }
      : { ...(defaultProvider ? { provider: defaultProvider } : {}), infrastructure }),
    installationDeployment: { providers: [
      ...config.plugins?.installation ?? [],
      ...installation ? [(reconciler: InstallationReconciler) => {
        const workspace = installation.bind(reconciler);
        return { id: workspace.id, contract: CONTRACT_VERSION, workspace,
          ...(installation.bindWorkspace ? { bindWorkspace: installation.bindWorkspace(reconciler) } : {}) };
      }] : [],
    ] },
    custody: 'strict',
    identity,
    store: storeConfig,
    ...(relay ? { email: { transport: relay.transport } } : config.email === undefined ? {} : { email: config.email }),
    // The driver choice `configFromEnv` computes must actually reach the kernel. It did not: `email` was
    // forwarded and `scm` was not, so a correctly configured git or github-app driver never existed at runtime
    // and the operations answered 503. Found by running them against a live control plane, not by reading the
    // code -- which is the argument for running things.
    ...(config.scm === undefined ? {} : { scm: config.scm }),
    // The cross-origin decision is forwarded the same way `email` and `scm` are -- and for the same reason the
    // scm forwarding bug happened: a choice computed by configuration that never reaches the runtime is a choice
    // that exists only in the operator's head. An empty list is passed through rather than dropped, so "no list"
    // has one spelling all the way down to the transport.
    server: { host: config.host, port: config.port, cors: { allowedOrigins: [...config.cors?.allowedOrigins ?? []],
      ...(hubIdentity || spokeRegistration ? { allowedHeaders: ['authorization', 'content-type', hubProofHeader] } : {}) } },
    extensions: [
      ...(previousIdentityIssuer ? [{
        id: 'local-identity-address',
        requires: ['store'],
        async onBoot(context: KernelContext) {
          await context.store.rebindLocalIdentityIssuer(previousIdentityIssuer, config.issuer);
        },
      }] : []),
      ...(ownerSubject && installationTeamId ? [{
        id: 'installation-owner',
        requires: ['store'],
        async onBoot(context: KernelContext) {
          const existing = await context.store.getTeam(installationTeamId);
          if (existing.ok) {
            if (existing.value.name !== 'workspace') throw new Error('The installation team ID belongs to another team');
            return;
          }
          const identity = await context.store.resolvePerson({ issuer: config.issuer, subject: ownerSubject });
          if (!identity.ok) throw new Error('Could not prepare the first installation owner');
          const team = await context.store.seedInstallationTeam({ id: installationTeamId, name: 'workspace', personId: identity.value.person.id });
          if (!team.ok) throw new Error('Could not create the first installation workspace');
        },
      }] : []),
      ...extensions({
        build: config.build,
        ...(config.plugins ? { pluginProfileDigest: config.plugins.digest } : {}),
        ...(config.role ? { installationRole: config.role } : {}),
        ...(profile && profile.has('domain-sign-in') ? { domainSignInReady: true } : {}),
        marketplaceEnabled,
        ...(config.support ? { support: config.support } : {}),
        ...(profile && profile.has('support-publishing') && config.supportWorker ? { supportWorker: supportWorkerClient(config.supportWorker, fetchImpl) } : {}),
        ...(config.stripeCheckout ? { marketplaceCheckout: stripeCheckout(config.stripeCheckout, fetchImpl),
          marketplaceCheckoutPolicy: config.stripeCheckout.checkout ?? { paused: config.stripeCheckout.mode === 'live' } } : {}),
        ...(connectedSeller ? { marketplaceConnect: connectedSeller } : {}),
        ...(config.stripeCheckout && (config.stripeCheckout.mode === 'sandbox' || config.stripeCheckout.checkout?.catalog) ?
          { marketplaceCoverage: stripeCoverage(config.stripeCheckout, fetchImpl)! } : {}),
        ...(config.stripeCheckout?.development ? { developmentSubscriptions: stripeDevelopment(config.stripeCheckout, fetchImpl) } : {}),
        ...(config.artifacts ? { artifacts: config.artifacts } : {}),
        ...(config.marketplacePublisherTeam ? { marketplacePublisherTeam: config.marketplacePublisherTeam } : {}),
        ...(marketplaceEnabled && installation ? { installation: { providerId: installation.id, returnTo: installation.returnTo } } : {}),
        ...(marketplaceEnabled && config.hubBootstrapKey ? { hubBootstrapKey: config.hubBootstrapKey } : {}),
        accountIssuer: { issuer: config.issuer, request: fetchImpl },
        ...(relay ? { notificationDirectory: relay.directory } : config.notificationDirectory ? { notificationDirectory: keycloakNotificationDirectory(config.issuer,
          config.notificationDirectory.client, config.notificationDirectory.secret, fetchImpl) } : {}),
        ...(config.cors?.allowedOrigins.length === 1 ? { invitationOrigin: config.cors.allowedOrigins[0]! } : {}),
        ...(config.starterLaunch ? { starterLaunch: config.starterLaunch } : {}),
        ...(launch ? { customerLaunch: launch } : {}),
        ...(hubIdentity ? { hubIdentity } : {}),
        ...(spokeRegistration ? { spokeSignInRegistration: spokeRegistration } : {}),
        ...(hubRegistrar ? { hubSignInRegistrar: hubRegistrar } : {}),
        hubIdentityFetch: fetchImpl,
        ...(config.privateSetupKey && ownerSubject && installationTeamId ? { privateSetup: {
          issuer: config.issuer, ownerSubject, clientSecret: config.privateSetupKey,
        } } : {}),
      }, config.role),
    ],
    requiredServices: ['identity', 'server', 'store', 'extensions'],
  });
  running = ctx;
  ctx.identity.attachKeySource(new EndpointKeySource(identity, fetchImpl, config.jwksUri));
  // The transport logs the policy it will enforce; this line names the *source*, because "0 origins" reads
  // differently when you know whether the operator chose that or never set the variable. Stated on every boot:
  // a same-origin-only control plane is the default, and a default nobody can see is a default people trip over.
  ctx.logger.info(describeAllowedOriginsConfig(config.cors?.allowedOrigins ?? []));
  return {
    ctx,
    address: ctx.server.address,
    stop: async () => {
      await disposeKernel(ctx);
    },
  };
}

// Cordis has no shutdown seam at this tag (verified: `Loader.exit()` is an empty stub in the reference tree),
// so the process owns that decision. SIGTERM must close the listener and settle in-flight work, or a rolling
// deploy just kills requests mid-flight.
export function runControlPlane(start: () => Promise<Awaited<ReturnType<typeof boot>>>): void {
  let stopping = false;
  Promise.resolve().then(start)
    .then((app) => {
      const shutdown = (signal: string) => {
        if (stopping) return;
        stopping = true;
        process.stdout.write(`control-plane: ${signal} received, closing listener\n`);
        app.stop().then(() => process.exit(0), (error: unknown) => {
          process.stderr.write(`control-plane: shutdown failed: ${describeBootFailure(error)}\n`);
          process.exit(1);
        });
      };
      process.on('SIGTERM', () => shutdown('SIGTERM'));
      process.on('SIGINT', () => shutdown('SIGINT'));
      process.on('unhandledRejection', (reason) => {
        process.stderr.write(`control-plane: unhandled rejection: ${String(reason).slice(0, 300)}\n`);
      });
      process.stdout.write(`control-plane listening on ${app.address.host}:${String(app.address.port)}\n`);
    })
    .catch((error: unknown) => {
      process.stderr.write(`control-plane: cannot start: ${describeBootFailure(error)}\n`);
      process.exit(1);
    });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runControlPlane(() => boot(configFromEnv(process.env)));
}

