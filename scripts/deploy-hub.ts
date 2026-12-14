import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installationInternalHttp, compileInstallationTemplate, installationRuntimeVariables } from '../packages/workspaces/src/installation-plan.ts';
import { createKernel, disposeKernel } from '../packages/kernel/src/index.ts';
import type { InstallationReconciler } from '../packages/contracts/src/installation-deployment.ts';
import { installationPublicChecks, readInstallationSignIn } from '../packages/contracts/src/installation-runtime.ts';
import { retireInstallationSiteDatabaseReference } from '../packages/contracts/src/railway-installation-inventory.ts';
import { physicalServiceName, RailwayInfraProvider, redactCredentialShaped, type RailwayCredentialSource, type ApplyResult, type InfraProvider, type InfraPlan, type StateSnapshot } from '../packages/contracts/src/index.ts';
import { listRailwayProjects } from '../packages/contracts/src/railway-project.ts';
import { HttpRailwayTransport } from '../packages/contracts/src/railway-transport.ts';
import { checkoutReleaseTags, resolveCheckoutCandidate } from './platform-candidate.ts';
import { managedInstallerDatabase, renderRailwayInstaller } from './render-railway-installer.ts';
import { openBaoConfig } from './customer-installation-topology.ts';
import { bindHubDeployment, hubProjectName } from './hub-railway-project.ts';
import { artifactR2Config, type ArtifactConfig } from '../apps/control-plane/src/marketplace-artifacts.ts';
import { starterWebStagingRecovery, starterWebStagingRecoveryProbes } from '../apps/control-plane/src/catalog-recovery.ts';
import { sharedIdentityStagingListing } from '../apps/control-plane/src/staging-shared-identity-catalog.ts';
import { installationAuthorizationCallback } from '../apps/control-plane/src/installation-launch.ts';
import { stripeCheckoutConfig, type StripeCheckoutConfig } from '../apps/control-plane/src/stripe-checkout.ts';

const root = new URL('../', import.meta.url);
const hubTargets = {
  staging: { project: hubProjectName, environment: 'staging', instance: hubProjectName, installation: 'platfolio-hub' },
  preview: { project: 'platfolio-hub-preview', environment: 'staging', instance: 'hub-preview', installation: 'platfolio-hub-preview' },
  production: { project: hubProjectName, environment: 'production', instance: hubProjectName, installation: 'platfolio-hub-production' },
} as const;
type HubTarget = keyof typeof hubTargets;
type HubDispatchInputs = { deploy_staging?: unknown; deploy_preview?: unknown };
interface StagingOptions {
  recoverySpoke?: string | undefined;
  stageSharedIdentity?: boolean;
  crossSpokeServices?: 'on' | 'off' | undefined;
  mail?: HubMailSettings | undefined;
}
type HubMailSettings = Record<'PLATFOLIO_SMTP_HOST' | 'PLATFOLIO_SMTP_PORT' | 'PLATFOLIO_SMTP_USER' | 'PLATFOLIO_EMAIL_FROM', string>;

export function stagingHubMail(env: NodeJS.ProcessEnv) {
  const { PLATFOLIO_SMTP_HOST: host, PLATFOLIO_SMTP_PORT: port, PLATFOLIO_SMTP_USER: user,
    PLATFOLIO_EMAIL_FROM: from, PLATFOLIO_SMTP_PASSWORD: password } = env;
  if (![host, port, user, from, password].some(Boolean)) return;
  if (!host || !/^[a-zA-Z0-9.-]{1,253}$/.test(host) || !port || !/^[0-9]{1,5}$/.test(port) ||
      Number(port) < 1 || Number(port) > 65535 || !user?.trim() || !from || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from) ||
      !password?.trim()) {
    throw new Error('Configure the complete staging hub SMTP settings and password in CI.');
  }
  return { settings: { PLATFOLIO_SMTP_HOST: host, PLATFOLIO_SMTP_PORT: port,
    PLATFOLIO_SMTP_USER: user, PLATFOLIO_EMAIL_FROM: from }, password };
}
const stableRelease = /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/;

export function verifyHubApplyTarget(target: HubTarget, ci: {
  actions: string | undefined; event: string | undefined; ref: string | undefined; commit: string | undefined;
  inputs?: HubDispatchInputs;
}, sourceCommit: string, releaseTag: string | null) {
  if (ci.actions !== 'true' || ci.commit !== sourceCommit) throw new Error('Apply the hub from CI using this job’s exact source commit.');
  if (target === 'production' && ci.event === 'push' && releaseTag && stableRelease.test(releaseTag) &&
      ci.ref === 'refs/tags/' + releaseTag) return;
  const requested = (value: unknown) => value === true || value === 'true';
  const stagingRetry = ci.event === 'workflow_dispatch' && requested(ci.inputs?.deploy_staging) && !requested(ci.inputs?.deploy_preview);
  if (target === 'staging' && (ci.event === 'push' || stagingRetry) && ci.ref === 'refs/heads/staging' && !releaseTag) return;
  if (target === 'preview' && ci.event === 'workflow_dispatch' && ci.ref?.startsWith('refs/heads/') && !releaseTag) return;
  throw new Error('This CI event and ref cannot deploy the selected hub target.');
}

function hostname(value: string) {
  if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(value)) {
    throw new Error('Use a fully qualified lowercase hostname for each public hub service.');
  }
  return value;
}

export function hubPlan(target: HubTarget, resolveArtifact: (service: string) => string, hosts: {
  site: string; api: string; identity: string; artifacts?: string;
}, ownerEmail: string, launcher?: Record<string, string>, mailAdministrator?: string, releaseTag?: string, r2?: ArtifactConfig['r2'],
stripe?: Pick<StripeCheckoutConfig, 'account' | 'mode' | 'development' | 'connect' | 'checkout'>, publisherTeam?: string,
spokeTags?: Record<string, string>, { recoverySpoke, stageSharedIdentity = false, crossSpokeServices, mail }: StagingOptions = {}) {
  const { project, environment, instance, installation } = hubTargets[target];
  if (target === 'preview' && launcher) throw new Error('Preview does not provision customer spokes.');
  if (mail && target !== 'staging') throw new Error('Use the staging SMTP relay only on the staging hub.');
  if (stripe && (target === 'preview' || stripe.mode !== (target === 'production' ? 'live' : 'sandbox'))) {
    throw new Error('Stripe belongs to the staging sandbox or the live production hub.');
  }
  const site = hostname(hosts.site);
  const api = hostname(hosts.api);
  const identity = hostname(hosts.identity);
  const artifacts = hosts.artifacts && hostname(hosts.artifacts);
  if (r2 && !artifacts) throw new Error('Configure the hub artifact hostname before selecting R2 storage.');
  if (artifacts && target === 'preview') throw new Error('Preview does not expose an OCI gateway.');
  if (artifacts && target === 'production' && (!r2 || !publisherTeam)) {
    throw new Error('The production OCI gateway requires its own R2 storage and an approved publisher team.');
  }
  if (recoverySpoke && (target !== 'staging' || !r2 || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(recoverySpoke))) {
    throw new Error('Recover this publication only on the staging hub with its private registry.');
  }
  if (stageSharedIdentity && !recoverySpoke) throw new Error('Stage Shared Identity only with the approved staging spoke.');
  if (crossSpokeServices && target !== 'staging') throw new Error('Enable shared services only on the staging pilot.');
  if (publisherTeam && !/^[\w-]{1,128}$/.test(publisherTeam)) throw new Error('Supply an approved hub publisher team ID.');
  const publicHosts = [site, api, identity, ...(artifacts ? [artifacts] : [])];
  if (new Set(publicHosts).size !== publicHosts.length) throw new Error('Use distinct hostnames for the public hub services.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) throw new Error('Set an initial Keycloak owner email.');
  if (mailAdministrator && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(mailAdministrator)) {
    throw new Error('Use the exact local Keycloak UUID for the hub mail administrator.');
  }
  const siteOrigin = 'https://' + site;
  const apiOrigin = 'https://' + api;
  const identityOrigin = 'https://' + identity;
  return compileInstallationTemplate({ role: 'hub', environment, name: project, registry: Boolean(artifacts), instanceId: instance },
    resolveArtifact, (manifest) => {
      const runtime = installationRuntimeVariables({ site: siteOrigin, api: apiOrigin, identity: identityOrigin,
        internalApi: installationInternalHttp(physicalServiceName('api', environment) + '.railway.internal', manifest.spec.services.api!.port!) }, 'hub');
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
        api: { host: api, env: { ...runtime.api, ...productStore, PLATFOLIO_INSTALLATION_ID: installation,
          PLATFOLIO_DEVELOPMENT_SUBSCRIPTIONS: environment === 'staging' && stripe?.development ? JSON.stringify(stripe.development) : '',
          PLATFOLIO_STRIPE_MODE: stripe?.mode ?? 'off', ...(stripe ? { PLATFOLIO_STRIPE_ACCOUNT: stripe.account } : {}),
          PLATFOLIO_STRIPE_CHECKOUT: stripe?.checkout?.paused || (!stripe?.checkout && stripe?.mode !== 'sandbox') ? 'paused' : 'open',
          PLATFOLIO_STRIPE_RELEASE_PILOT: stripe?.checkout?.pilot ? JSON.stringify(stripe.checkout.pilot) : '',
          ...(publisherTeam ? { PLATFOLIO_MARKETPLACE_PUBLISHER_TEAM: publisherTeam } : {}),
          ...(target === 'staging' ? { PLATFOLIO_STAGING_RECOVERY_SPOKE: recoverySpoke ?? '',
            PLATFOLIO_STAGING_SHARED_IDENTITY: stageSharedIdentity ? 'on' : 'off' } : {}),
          ...(crossSpokeServices ? { PLATFOLIO_CROSS_SPOKE_SERVICES: crossSpokeServices } : {}),
          PLATFOLIO_STRIPE_CONNECT_PILOT: environment === 'staging' && stripe?.connect ? JSON.stringify({
            teamId: stripe.connect.teamId, account: stripe.connect.account, supportUrl: stripe.connect.supportUrl,
          }) : '',
          ...(releaseTag ? { PLATFOLIO_RELEASE_TAG: releaseTag } : {}), ...launcher } },
        site: { host: site, env: { ...runtime.site,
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
      }
    });
}

function dnsReport(domains: ApplyResult['domains'], output?: string) {
  if (output) writeFileSync(output, JSON.stringify(domains, null, 2) + '\n');
  const markdown = ['## Hub DNS', '', 'Add every record in the authoritative DNS zone. Use the relative name when the DNS console appends the zone, or the full name when it asks for a hostname. Re-run the same candidate after DNS and HTTPS are ready.', ''];
  const code = (value: string) => '\x60' + value.replaceAll('\x60', '').replace(/[\r\n]/g, ' ') + '\x60';
  for (const { host, dnsStatus, certificateStatus, records } of domains) {
    markdown.push('### ' + code(host), '', 'DNS ' + code(dnsStatus) + ' · TLS ' + code(certificateStatus), '');
    if (!records?.length) markdown.push('Railway has returned no records for this hostname.', '');
    for (const record of records ?? []) {
      const observed = record.status === 'requires-update' && record.current && record.current !== record.value
        ? ` · Current value ${code(record.current)}` : '';
      markdown.push(`- ${code(record.type)} · Zone ${code(record.zone)} · Name ${code(record.host)} · Full name ${code(record.fqdn)} · Value ${code(record.value)} · Status ${code(record.status)}${observed}`);
    }
    markdown.push('');
  }
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown.join('\n') + '\n');
  else console.log(markdown.join('\n'));
}

async function checkPublicHub(hosts: { site: string; api: string; identity: string; artifacts?: string },
  sourceCommit: string, releaseTag: string | null, connectEnabled: boolean, requireRegistration: boolean) {
  const origins = { site: 'https://' + hosts.site, api: 'https://' + hosts.api, identity: 'https://' + hosts.identity,
    ...(hosts.artifacts ? { registry: 'https://' + hosts.artifacts } : {}) };
  let pending = installationPublicChecks({ origins, revision: sourceCommit, role: 'hub', releaseTag });
  for (let attempt = 0; attempt < 6 && pending.length; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 10_000));
    const outcomes = await Promise.all(pending.map(({ read }) => read()));
    pending = pending.filter((_, index) => !outcomes[index]);
  }
  if (pending.length) throw new Error('Public hub checks pending: ' + pending.map(({ label }) => label).join(', ') + '. Check the reported DNS records and HTTPS, then retry this candidate.');
  const authorization = await readInstallationSignIn(origins.site, origins.identity, fetch, true);
  if (!authorization) {
    throw new Error('The hub site could not start the browser session at the expected Keycloak issuer.');
  }
  if (requireRegistration) {
    const login = await fetch(authorization, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
    const html = await login.text();
    if (!login.ok || !/id="kc-register"\s+href="[^"]*\/login-actions\/registration\b/.test(html)) {
      throw new Error('Staging mail is not ready. Keycloak did not offer public registration after SMTP setup.');
    }
  }
  if (connectEnabled) {
    const result = await fetch(`https://${hosts.api}/api/v1/marketplace/connect-webhook`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8_000),
      headers: { 'content-type': 'application/json' }, body: '{}',
    });
    const failure = await result.json() as { error?: string };
    if (result.status !== 401 || failure.error !== 'invalid-payment-signature') {
      throw new Error('The staging Stripe Connect webhook must be enabled and refuse unsigned events.');
    }
  }
}

export async function applyHubPlan(reconciler: InstallationReconciler, provider: Pick<InfraProvider, 'validatePlan' | 'applyPlan' | 'readState'>,
  plan: InfraPlan, target: HubTarget, revision: string, projectId: string | undefined,
  options: { output?: string | undefined; verifyPublic?: (state: StateSnapshot) => Promise<void> } = {}) {
  const { environment } = hubTargets[target];
  const [placement] = plan.environments;
  if (plan.environments.length !== 1 || placement?.name !== environment) throw new Error('Select one hub environment.');
  const issues = provider.validatePlan(plan);
  if (issues.length) throw new Error(issues.map(({ path, code }) => path.join('.') + ' ' + code).join(', '));
  const previous = projectId && await provider.readState(plan.instanceId);
  if (previous) {
    if (previous.projectExternalId !== projectId) throw new Error('The provider returned a different hub project');
    console.log(JSON.stringify({ previousProject: previous.projectExternalId,
      previousServices: previous.services.map(({ name, image, deploymentId }) => ({ name, image, deploymentId })) }));
  }
  const installed = new Map((previous ? previous.services : []).filter((entry) => entry.environment === environment)
    .map(({ name, externalId }) => [name, externalId]));
  const workloads = [
    ...placement.services.map(({ name, image, digest }) => ({ name, image: `${image}@${digest}` })),
    ...placement.databases.map(({ name }) => ({ name })),
  ].map(({ name, ...service }) => {
    const physical = physicalServiceName(name, environment);
    return { ...service, name: physical, id: installed.get(physical) };
  });
  return reconciler.run({ environment, projectId, revision, recipeDigest: plan.planHash, workloads }, {
    async apply() {
      const result = await provider.applyPlan(plan);
      dnsReport(result.domains, options.output);
      if (!result.verified || result.failures.length) {
        throw new Error('Hub deployment is incomplete: ' + result.failures.map(({ step, code }) => step + ' ' + code).join(', '));
      }
    },
    async read() {
      const state = await provider.readState(plan.instanceId);
      return { state, projectId: state.projectExternalId,
        workloads: state.services.filter((service) => service.environment === environment).map((service) => ({
          name: service.name, image: service.image, id: service.externalId, ready: service.status === 'live',
        })),
      };
    },
    async verify(state) {
      await options.verifyPublic?.(state);
      return state;
    },
  });
}

export async function checkRecoveredPublication(api: string, release: {
  platformId: string; version: string; service: string; imageDigest: string;
}, visibility: 'published' | 'unlisted', attempts = 16, request = fetch) {
  const { platformId, version, service, imageDigest } = release;
  const origin = `https://${api}/api/v2/platforms/${platformId}`;
  const read = (url: string) => request(url, { redirect: 'error', signal: AbortSignal.timeout(5000) })
    .then(async (response) => {
      if (response.ok) return response.json() as Promise<unknown>;
      await response.body?.cancel();
    });
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 5000));
    const listing = await read(origin).catch(() => undefined) as { id: string; status: string } | undefined;
    if (listing?.id !== platformId || listing.status !== visibility) continue;
    const releases = await read(`${origin}/releases?limit=100`).catch(() => undefined) as {
      items?: Array<{ version: string; pin?: { images?: Array<{ service: string; digest: string }> } }>;
    } | undefined;
    const recorded = releases?.items?.find((item) => item.version === version);
    if (recorded?.pin?.images?.length === 1 &&
      recorded.pin.images[0]?.service === service && recorded.pin.images[0].digest === imageDigest) {
      console.log(`Verified ${visibility} staging release ${platformId} ${version} and its exact catalog image digest.`);
      return;
    }
  }
  throw new Error('The reviewed staging release did not appear in the product marketplace with its original digest.');
}

async function main() {
  const { values } = parseArgs({ options: {
    candidate: { type: 'string' }, target: { type: 'string', default: 'staging' },
    'release-tag': { type: 'string' }, 'dns-output': { type: 'string' },
    'site-host': { type: 'string' }, 'api-host': { type: 'string' }, 'auth-host': { type: 'string' },
    'owner-email': { type: 'string' }, apply: { type: 'boolean' },
  } });
  if (!values.target || !Object.hasOwn(hubTargets, values.target)) throw new Error('Select staging, preview or production.');
  const target = values.target as HubTarget;
  const { environment, project } = hubTargets[target];
  const candidateFile = values.candidate;
  const site = values['site-host'] ?? process.env.PLATFOLIO_HUB_SITE_HOST;
  const api = values['api-host'] ?? process.env.PLATFOLIO_HUB_API_HOST;
  const identity = values['auth-host'] ?? process.env.PLATFOLIO_HUB_AUTH_HOST;
  const artifacts = process.env.PLATFOLIO_HUB_ARTIFACT_HOST;
  const hosts = { site: site!, api: api!, identity: identity!, ...(artifacts ? { artifacts } : {}) };
  const owner = values['owner-email'] ?? process.env.PLATFOLIO_INSTALL_OWNER_EMAIL;
  if (!candidateFile || !site || !api || !identity || !owner) throw new Error('Supply the exact CI candidate, three hub hostnames and initial owner email.');
  const candidate = resolveCheckoutCandidate(candidateFile, fileURLToPath(root), values['release-tag']);
  let inputs: HubDispatchInputs | undefined;
  if (values.apply && target === 'staging' && process.env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
    try { inputs = (JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8')) as { inputs?: HubDispatchInputs }).inputs; }
    catch { throw new Error('The staging retry requires its GitHub Actions dispatch inputs.'); }
  }
  if (values.apply) verifyHubApplyTarget(target, {
    actions: process.env.GITHUB_ACTIONS, event: process.env.GITHUB_EVENT_NAME,
    ref: process.env.GITHUB_REF, commit: process.env.GITHUB_SHA,
    ...(inputs === undefined ? {} : { inputs }),
  }, candidate.sourceCommit, candidate.releaseTag);
  const oauth = process.env.PLATFOLIO_HUB_RAILWAY_OAUTH_CLIENT;
  const template = process.env.PLATFOLIO_RAILWAY_INSTALL_TEMPLATE;
  if ((oauth && !/^[a-zA-Z0-9._-]+$/.test(oauth)) || (template && !/^[a-zA-Z0-9_-]{6,64}$/.test(template))) {
    throw new Error('Use a valid Railway OAuth client ID and spoke template code.');
  }
  if (Boolean(oauth) !== Boolean(template)) throw new Error('Configure both the spoke installer template and its Railway OAuth client.');
  if (target === 'preview' && oauth) throw new Error('Preview does not provision customer spokes.');
  if (target === 'production' && !oauth) throw new Error('Configure the production Railway OAuth client and spoke installer template.');
  const crossSpokeServices = target === 'staging' ? (process.env.PLATFOLIO_CROSS_SPOKE_SERVICES === 'on' ? 'on' : 'off') : undefined;
  const token = process.env.RAILWAY_TOKEN;
  const transport = new HttpRailwayTransport();
  if (values.apply && !token) throw new Error('Set the selected Railway workspace grant in CI.');
  const installer = oauth && template && values.apply && token
    ? await renderRailwayInstaller(candidateFile, 'https://' + hostname(api),
      await managedInstallerDatabase({ transport, credential: { kind: 'workspace', token } }),
      'staging', crossSpokeServices, artifacts ? 'https://' + hostname(artifacts) : undefined)
    : undefined;
  const r2 = artifactR2Config(process.env);
  const r2AccessKey = process.env.PLATFOLIO_ARTIFACT_R2_ACCESS_KEY_ID;
  const r2SecretKey = process.env.PLATFOLIO_ARTIFACT_R2_SECRET_ACCESS_KEY;
  if (r2 && values.apply && (!r2AccessKey || !r2SecretKey)) throw new Error('Set this hub’s R2 bucket credentials in CI.');
  const stripe = stripeCheckoutConfig(process.env, 'https://' + hostname(site));
  const mail = target === 'staging' ? stagingHubMail(process.env) : undefined;
  const stageSharedIdentity = process.env.PLATFOLIO_STAGING_SHARED_IDENTITY === 'on';
  const plan = hubPlan(target, candidate.resolveArtifact, hosts, owner, installer && {
    PLATFOLIO_HUB_RAILWAY_OAUTH_CLIENT: oauth!,
    PLATFOLIO_HUB_RAILWAY_OAUTH_CALLBACK: 'https://' + api + installationAuthorizationCallback,
    PLATFOLIO_RAILWAY_INSTALL_TEMPLATE: template!,
    PLATFOLIO_RAILWAY_INSTALL_REVISION: installer.sourceCommit,
    PLATFOLIO_RAILWAY_INSTALL_CONFIG_SHA: installer.configDigest,
    // Railway must not interpolate the spoke's service references or generated secrets in the hub.
    PLATFOLIO_RAILWAY_INSTALL_CONFIG_JSON: JSON.stringify(installer).replaceAll('$', '\\u0024'),
  }, process.env.PLATFOLIO_MAIL_ADMIN_SUBJECT, candidate.releaseTag ?? undefined, r2, stripe,
  process.env.PLATFOLIO_MARKETPLACE_PUBLISHER_TEAM, installer ? checkoutReleaseTags(fileURLToPath(root)) : undefined,
  { recoverySpoke: process.env.PLATFOLIO_STAGING_RECOVERY_SPOKE, stageSharedIdentity, crossSpokeServices, mail: mail?.settings });
  const placement = plan.environments[0]!;
  console.log(`Hub ${target} plan ${plan.planHash}: ${placement.services.map(({ name }) => name).join(', ')}; ${placement.databases.map(({ name }) => name).join(', ')}`);
  if (!values.apply) return;

  const workspaceId = process.env.RAILWAY_WORKSPACE_ID;
  const ownerPassword = process.env.PLATFOLIO_INSTALL_OWNER_PASSWORD;
  const adminPassword = process.env.KC_BOOTSTRAP_ADMIN_PASSWORD;
  if (!token || !workspaceId || !ownerPassword || !/^[a-zA-Z0-9_-]{32,}$/.test(ownerPassword) || !adminPassword) {
    throw new Error('Set the selected Railway grant and both initial Keycloak credentials in CI.');
  }
  const credential = { kind: 'workspace', token } as const;
  const credentials: RailwayCredentialSource = {
    async workspace() { return credential; },
    async forEnvironment() { return credential; },
  };
  const relayKey = randomBytes(32).toString('base64url');
  const signInKey = randomBytes(32).toString('base64url');
  const bootstrapKey = randomBytes(32).toString('base64url');
  const webSessionKey = randomBytes(32).toString('hex');
  const artifactKey = artifacts ? randomBytes(32).toString('base64url') : undefined;
  const secretReferences = [
    { sourceService: 'identity', targetService: 'api', name: 'PLATFOLIO_MAIL_RELAY_KEY' },
    { sourceService: 'site', targetService: 'api', name: 'PLATFOLIO_WEB_SESSION_KEY' },
    ...(installer ? [{ sourceService: 'identity', targetService: 'api', name: 'PLATFOLIO_HUB_SIGN_IN_KEY' }] : []),
    ...(artifacts ? [{ sourceService: 'artifact-gateway', targetService: 'api', name: 'PLATFOLIO_ARTIFACT_KEY' }] : []),
  ];
  const workspace = await listRailwayProjects({ transport, credential }, workspaceId);
  const existing = target === 'preview' ? workspace.filter(({ name }) => name === project) : [];
  if (existing.length > 1 || existing.some(({ workspaceId: bound, environments }) =>
    bound !== workspaceId || environments.edges.length !== 1 || environments.edges[0]?.node.name !== environment)) {
    throw new Error('The named Railway hub must have exactly one ' + environment + ' environment.');
  }
  const binding = target === 'preview'
    ? (existing[0] ? { existingId: existing[0].id } : {})
    : bindHubDeployment(workspace, workspaceId, environment, process.env.PLATFOLIO_HUB_PROJECT_ID,
      process.env.PLATFOLIO_HUB_ENVIRONMENT_ID);
  const provider = new RailwayInfraProvider({ transport, credentials, workspaceId,
    project: { instanceId: plan.instanceId, name: project, ...binding },
    deployBudget: 10, deployTimeoutMs: 600_000, deployAfterResources: true, secretReferences,
    initialSecret: ({ service, name }) => name === 'PLATFOLIO_MAIL_RELAY_KEY' && service === 'identity' ? relayKey
      : name === 'PLATFOLIO_HUB_SIGN_IN_KEY' && service === 'identity' ? signInKey
      : name === 'PLATFOLIO_ARTIFACT_KEY' && service === 'artifact-gateway' ? artifactKey
      : name === 'PLATFOLIO_HUB_BOOTSTRAP_KEY' && service === 'api' ? bootstrapKey
      : name === 'PLATFOLIO_WEB_SESSION_KEY' && service === 'site' ? webSessionKey
      : service === 'artifact-backend' && r2 && name === 'REGISTRY_STORAGE_S3_ACCESSKEY' ? r2AccessKey
      : service === 'artifact-backend' && r2 && name === 'REGISTRY_STORAGE_S3_SECRETKEY' ? r2SecretKey
      : service === 'api' && name === 'PLATFOLIO_STRIPE_KEY' ? stripe?.apiKey
      : service === 'api' && name === 'PLATFOLIO_STRIPE_WEBHOOK_SECRET' ? stripe?.webhookSecret
      : service === 'api' && name === 'PLATFOLIO_STRIPE_CONNECT_WEBHOOK_SECRET' ? stripe?.connect?.webhookSecret
      : service !== 'identity' ? undefined
      : name === 'PLATFOLIO_INSTALL_OWNER_PASSWORD' ? ownerPassword
      : name === 'PLATFOLIO_SMTP_PASSWORD' ? mail?.password
      : name === 'KC_BOOTSTRAP_ADMIN_PASSWORD' ? adminPassword : undefined,
  });
  const execution = await createKernel({ provider: plan.provider, infrastructure: [provider],
    requiredServices: ['infra', 'installationDeployment'] });
  const snapshot = await applyHubPlan(execution.installationDeployment.reconciler, execution.infra, plan, target,
    candidate.sourceCommit, binding.existingId, {
      output: values['dns-output'],
      verifyPublic: () => checkPublicHub(hosts, candidate.sourceCommit, candidate.releaseTag, Boolean(stripe?.connect), Boolean(mail)),
    }).finally(() => disposeKernel(execution));
  if (target !== 'preview') {
    const priorIds = new Set(workspace.map(({ id }) => id));
    const after = await listRailwayProjects({ transport, credential }, workspaceId);
    const verified = bindHubDeployment(after, workspaceId, environment, process.env.PLATFOLIO_HUB_PROJECT_ID,
      process.env.PLATFOLIO_HUB_ENVIRONMENT_ID);
    if (snapshot.projectExternalId !== verified.existingId || after.some(({ id }) => !priorIds.has(id))) {
      throw new Error('Hub verification found a different project or a new Railway project in the workspace.');
    }
    const siteName = physicalServiceName('site', environment);
    await retireInstallationSiteDatabaseReference({ transport, credential }, {
      projectId: verified.existingId, environmentId: verified.environment.id, siteName,
      siteImage: snapshot.services.find(({ name, environment: deployed }) => name === siteName && deployed === environment)!.image,
    });
    const databaseBoundary = 'Verified the site has no PostgreSQL reference in the selected environment.';
    console.log(databaseBoundary);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, databaseBoundary + '\n');
    console.log('Verified the shared Railway hub and selected environment. No projects were created.');
  }
  if (crossSpokeServices === 'on') {
    const response = await fetch(`https://${hosts.api}/api/v2/system`, { redirect: 'error', signal: AbortSignal.timeout(8000) });
    const system = await response.json() as { capabilities?: string[] };
    if (!response.ok || !system.capabilities?.includes('cross_spoke_services')) {
      throw new Error('The staging hub did not enable cross-workspace shared services.');
    }
  }
  if (target === 'staging' && process.env.PLATFOLIO_STAGING_RECOVERY_SPOKE) {
    for (const fixture of [starterWebStagingRecovery, ...starterWebStagingRecoveryProbes]) {
      await checkRecoveredPublication(hosts.api, fixture, 'published');
    }
    if (stageSharedIdentity) {
      const { id: platformId, ...pin } = sharedIdentityStagingListing;
      await checkRecoveredPublication(hosts.api, { platformId, ...pin }, 'unlisted', 60);
    }
  }
  console.log('Railway and public HTTPS checks verified the ' + target + ' hub candidate. Initialize and unseal a new OpenBao before onboarding.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
  } catch (error) {
    let detail = error instanceof Error ? error.message : 'Unexpected failure while applying the hub plan.';
    for (const secret of [process.env.RAILWAY_TOKEN, process.env.PLATFOLIO_INSTALL_OWNER_PASSWORD,
      process.env.KC_BOOTSTRAP_ADMIN_PASSWORD, process.env.PLATFOLIO_SMTP_PASSWORD]) {
      if (secret) detail = detail.replaceAll(secret, '[redacted]');
    }
    detail = redactCredentialShaped(detail).replace(/\s+/g, ' ').slice(0, 400);
    if (process.env.GITHUB_ACTIONS === 'true') console.error('::error title=Hub deployment::' + detail.replaceAll('%', '%25'));
    else console.error(detail);
    process.exitCode = 1;
  }
}
