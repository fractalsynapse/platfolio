import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hubHostname, hubPlan, hubTargets, type HubTarget } from '../packages/deployments/src/hosting/railway-hub-plan.ts';
import { loadCandidatePlugins } from '../packages/kernel/src/plugin-loader.ts';
import { withHosting } from '../packages/kernel/src/hosting.ts';
import { verifyDeployedInstallation } from '../packages/workspaces/src/verify-deployed-installation.ts';
import { redactCredentialShaped, type ApplyResult } from '../packages/contracts/src/index.ts';
import { HttpRailwayTransport } from '../packages/contracts/src/railway-transport.ts';
import { checkoutReleaseTags, resolveCheckoutCandidate } from '../packages/manifest/src/platform-candidate.ts';
import { railwayHubDeploymentProvider } from '../packages/workspaces/src/railway-hub-provisioning.ts';
import { managedInstallerDatabase, renderRailwayInstaller } from '../packages/deployments/src/hosting/railway-installer.ts';
import { resolveRailwayHubTarget } from '../packages/workspaces/src/railway-hub-target.ts';
import { stagingArtifactReader } from '../packages/integration-marketplace/src/staging-artifact-read.ts';
import { stagingCatalogPolicy } from '../packages/integration-marketplace/src/staging-catalog-candidate.ts';
import { stagingCandidatePolicy } from '../packages/integration-marketplace/src/staging-candidate.ts';
import { catalogSigners } from '../packages/integration-marketplace/src/release-provenance.ts';
import { artifactR2Config } from '../packages/deployments/src/artifacts/marketplace-artifacts.ts';
import { starterWebStagingRecovery, starterWebStagingRecoveryProbes } from '../apps/control-plane/src/catalog-recovery.ts';
import { sharedIdentityStagingListing } from '../apps/control-plane/src/staging-shared-identity-catalog.ts';
import { installationAuthorizationCallback } from '../apps/control-plane/src/installation-launch.ts';
import { checkR2Registry } from './check-r2-registry.ts';
import { parseRailwayUpdateScope } from '../apps/api/src/railway-workspace-update.ts';
import { railwayIsWorkspaceToken, railwayWorkspaceTokenHasScope } from '../packages/contracts/src/railway-workspace-token.ts';
import { publishStagingServerWorkspace, serverWorkspaceRelease } from './server-workspace-release.ts';
import { encodeStagingInstallerInventory } from '../packages/workspaces/src/spoke-installer-inventory.ts';
import { stripeCheckoutConfig } from '../apps/control-plane/src/stripe-checkout.ts';

const root = new URL('../', import.meta.url);
export function hubMail(env: NodeJS.ProcessEnv) {
  const { PLATFOLIO_SMTP_HOST: host, PLATFOLIO_SMTP_PORT: port, PLATFOLIO_SMTP_USER: user,
    PLATFOLIO_EMAIL_FROM: from, PLATFOLIO_SMTP_PASSWORD: password } = env;
  if (![host, port, user, from, password].some(Boolean)) return;
  if (!host || !/^[a-zA-Z0-9.-]{1,253}$/.test(host) || !port || !/^[0-9]{1,5}$/.test(port) ||
      Number(port) < 1 || Number(port) > 65535 || !user?.trim() || !from || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from) ||
      !password?.trim()) {
    throw new Error('Configure the complete hub SMTP settings and password in CI.');
  }
  return { settings: { PLATFOLIO_SMTP_HOST: host, PLATFOLIO_SMTP_PORT: port,
    PLATFOLIO_SMTP_USER: user, PLATFOLIO_EMAIL_FROM: from }, password };
}
export function hostedHubRegistry(env: NodeJS.ProcessEnv) {
  const host = env.PLATFOLIO_HUB_ARTIFACT_HOST;
  const r2 = artifactR2Config(env);
  const accessKey = env.PLATFOLIO_ARTIFACT_R2_ACCESS_KEY_ID;
  const secretKey = env.PLATFOLIO_ARTIFACT_R2_SECRET_ACCESS_KEY;
  if (!host || !r2) throw new Error('Set the required hub registry hostname and private R2 endpoint and bucket in CI.');
  if (!accessKey?.trim() || !secretKey?.trim()) throw new Error('Set this hub’s R2 bucket credentials in CI.');
  return { host: hubHostname(host), r2, accessKey, secretKey };
}

const stableRelease = /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/;

export function verifyHubApplyTarget(target: HubTarget, ci: {
  actions: string | undefined; event: string | undefined; ref: string | undefined; commit: string | undefined;
}, sourceCommit: string, releaseTag: string | null, hubOnly = false, publishWorkspace = false) {
  if (ci.actions !== 'true' || ci.commit !== sourceCommit) throw new Error('Apply the hub from CI using this job’s exact source commit.');
  const dispatch = hubOnly || publishWorkspace;
  if (!dispatch && target === 'production' && ci.event === 'push' && releaseTag && stableRelease.test(releaseTag) &&
      ci.ref === 'refs/tags/' + releaseTag) return;
  if (!(hubOnly && publishWorkspace) && target === 'staging' && ci.event === (dispatch ? 'workflow_dispatch' : 'push') &&
      ci.ref === 'refs/heads/staging' && !releaseTag) return;
  throw new Error('This CI event and ref cannot deploy the selected hub target.');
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
    'prepare-workspace': { type: 'string' }, 'attested-workspace': { type: 'string' }, 'workspace-attestation': { type: 'string' },
    'hub-only': { type: 'boolean' }, 'publish-workspace': { type: 'boolean' },
  } });
  if (!values.target || !Object.hasOwn(hubTargets, values.target)) throw new Error('Select staging, preview or production.');
  const target = values.target as HubTarget;
  const { environment } = hubTargets[target];
  const candidateFile = values.candidate;
  const site = values['site-host'] ?? process.env.PLATFOLIO_HUB_SITE_HOST;
  const api = values['api-host'] ?? process.env.PLATFOLIO_HUB_API_HOST;
  const identity = values['auth-host'] ?? process.env.PLATFOLIO_HUB_AUTH_HOST;
  const registry = values.apply && !values['prepare-workspace'] ? hostedHubRegistry(process.env) : undefined;
  const artifacts = registry?.host ?? process.env.PLATFOLIO_HUB_ARTIFACT_HOST;
  const hosts = { site: site!, api: api!, identity: identity!, ...(artifacts ? { artifacts } : {}) };
  const owner = values['owner-email'] ?? process.env.PLATFOLIO_INSTALL_OWNER_EMAIL;
  if (!candidateFile || !site || !api || !identity || !owner) throw new Error('Supply the exact CI candidate, three hub hostnames and initial owner email.');
  const candidate = resolveCheckoutCandidate(candidateFile, fileURLToPath(root), values['release-tag']);
  const plugins = await loadCandidatePlugins('hub', candidate.pluginProfileDigest);
  if (values.apply) verifyHubApplyTarget(target, {
    actions: process.env.GITHUB_ACTIONS, event: process.env.GITHUB_EVENT_NAME,
    ref: process.env.GITHUB_REF, commit: process.env.GITHUB_SHA,
  }, candidate.sourceCommit, candidate.releaseTag, values['hub-only'], values['publish-workspace']);
  const oauth = process.env.PLATFOLIO_HUB_RAILWAY_OAUTH_CLIENT;
  const template = process.env.PLATFOLIO_RAILWAY_INSTALL_TEMPLATE;
  if ((oauth && !/^[a-zA-Z0-9._-]+$/.test(oauth)) || (template && !/^[a-zA-Z0-9_-]{6,64}$/.test(template))) {
    throw new Error('Use a valid Railway OAuth client ID and spoke template code.');
  }
  if (Boolean(oauth) !== Boolean(template)) throw new Error('Configure both the spoke installer template and its Railway OAuth client.');
  if (target === 'preview' && oauth) throw new Error('Preview does not provision private workspaces.');
  if (target === 'production' && !oauth) throw new Error('Configure the production Railway OAuth client and spoke installer template.');
  const runtimeIntegrations = target === 'staging' ? (process.env.PLATFOLIO_INTEGRATION_MARKETPLACE === 'on' ? 'on' : 'off') : undefined;
  const runnerBootstrap = process.env.PLATFOLIO_SERVER_RUNNER_BOOTSTRAP;
  const dnsOAuth = process.env.PLATFOLIO_SERVER_RUNNER_DNS_OAUTH;
  const stagingIntegrationPolicy = runtimeIntegrations === 'on' ? process.env.PLATFOLIO_STAGING_INTEGRATION_POLICY : undefined;
  if (stagingIntegrationPolicy) {
    const policy = stagingCandidatePolicy.parse(JSON.parse(stagingIntegrationPolicy));
    stagingArtifactReader(policy.artifactBase, process.env.PLATFOLIO_STAGING_CANDIDATE_READ_ACCESS_KEY,
      process.env.PLATFOLIO_STAGING_CANDIDATE_READ_SECRET_KEY);
  }
  const integrationReviewer = runtimeIntegrations === 'on' ? process.env.PLATFOLIO_HUB_INTEGRATION_REVIEWER_SUBJECT : undefined;
  const catalogSignerConfig = process.env.PLATFOLIO_CATALOG_INTEGRATION_SIGNERS?.trim();
  const catalogSettings = process.env.PLATFOLIO_CATALOG_INTEGRATION_SETTINGS?.trim();
  const stagingCatalog = process.env.PLATFOLIO_STAGING_CATALOG_POLICY?.trim();
  const stagingCatalogKey = process.env.PLATFOLIO_STAGING_CATALOG_ACCESS_KEY?.trim();
  const stagingCatalogSettings = process.env.PLATFOLIO_STAGING_CATALOG_SETTINGS?.trim();
  if (stagingCatalogKey && !/^[a-zA-Z0-9_-]{43,128}$/.test(stagingCatalogKey)) throw new Error('Use a scoped random staging catalog key.');
  const approvedStagingCatalog = stagingCatalog && stagingCatalogPolicy.parse(JSON.parse(stagingCatalog));
  if (approvedStagingCatalog && (target !== 'staging' || approvedStagingCatalog.installationId !== hubTargets.staging.installation ||
      approvedStagingCatalog.apiOrigin !== 'https://' + api)) throw new Error('The staging catalog policy must match this staging hub.');
  if (values.apply && !values['prepare-workspace'] && Boolean(catalogSignerConfig) !== Boolean(catalogSettings)) {
    throw new Error('Configure catalog signer policy and settings together.');
  }
  const approvedCatalogSigners = catalogSignerConfig
    ? JSON.stringify(catalogSigners.parse(JSON.parse(catalogSignerConfig))) : undefined;
  const crossSpokeServices = target === 'staging' ? (process.env.PLATFOLIO_CROSS_SPOKE_SERVICES === 'on' ? 'on' : 'off') : undefined;
  const token = process.env.RAILWAY_TOKEN;
  const transport = new HttpRailwayTransport();
  if (values.apply && !token) throw new Error('Set the selected Railway workspace grant in CI.');
  let database: ReturnType<typeof managedInstallerDatabase> | undefined;
  const databaseTemplate = () => {
    if (!token) throw new Error('Set the selected Railway workspace grant in CI.');
    return database ??= managedInstallerDatabase({ transport, credential: { kind: 'workspace', token } });
  };
  const prepared = values['prepare-workspace'];
  const attested = values['attested-workspace'];
  const provenancePath = values['workspace-attestation'];
  const stageWorkspaces = !values['hub-only'] && target === 'staging' && values.apply && runtimeIntegrations === 'on' && runnerBootstrap;
  if ((prepared || attested || provenancePath) && !stageWorkspaces) throw new Error('Workspace publication is scoped to the staging hub.');
  const installer = attested ? JSON.parse(readFileSync(join(attested, 'railway.json'), 'utf8')) as Awaited<ReturnType<typeof renderRailwayInstaller>>
    : oauth && template && values.apply ? await renderRailwayInstaller(candidateFile, 'https://' + hubHostname(api),
      await databaseTemplate(), 'staging', crossSpokeServices, artifacts ? 'https://' + hubHostname(artifacts) : undefined) : undefined;
  // Omit this variable from the merge-only Railway update so the current inventory survives.
  let runnerInstallers = values['hub-only'] ? undefined : process.env.PLATFOLIO_SERVER_RUNNER_INSTALLERS;
  let compressedInstallers: string | undefined;
  if (stageWorkspaces) {
    if (!installer || !candidate.pluginProfileDigest) throw new Error('Prepare the reviewed Railway installer and plugin profile before Server publication.');
    const bundle = serverWorkspaceRelease(installer, candidate.pluginProfileDigest, candidate.sourceCommit);
    if (prepared) {
      mkdirSync(prepared, { mode: 0o700 });
      writeFileSync(join(prepared, 'railway.json'), JSON.stringify(installer), { flag: 'wx', mode: 0o600 });
      writeFileSync(join(prepared, 'manifest.json'), JSON.stringify(bundle), { flag: 'wx', mode: 0o600 });
      return;
    }
    if (!attested || !provenancePath) throw new Error('The staging hub deployment requires the workspace attestation.');
    const { published, inventory } = await publishStagingServerWorkspace(bundle, readFileSync(join(attested, 'manifest.json')),
      JSON.parse(readFileSync(provenancePath, 'utf8')) as object, candidate.sourceCommit, process.env);
    const encoded = encodeStagingInstallerInventory(inventory);
    if (encoded.startsWith('gzip:')) {
      // Keep the last readable JSON inventory on Railway for rollback to an older hub.
      runnerInstallers = undefined;
      compressedInstallers = encoded;
    } else {
      runnerInstallers = encoded;
      compressedInstallers = '';
    }
    console.log('Verified the attested Server workspace manifest ' + published.packageReleaseId + ' (' + published.installerDigest + ').');
  }
  const serverRunner = runtimeIntegrations === 'on' && runnerBootstrap
    ? { bootstrap: runnerBootstrap, ...(runnerInstallers ? { installers: runnerInstallers } : {}),
      ...(compressedInstallers !== undefined ? { compressedInstallers } : {}), ...(dnsOAuth ? { dnsOAuth } : {}) } : undefined;
  const r2 = registry?.r2 ?? artifactR2Config(process.env);
  const stripe = stripeCheckoutConfig(process.env, 'https://' + hubHostname(site));
  const mail = target === 'preview' ? undefined : hubMail(process.env);
  const stageSharedIdentity = process.env.PLATFOLIO_STAGING_SHARED_IDENTITY === 'on';
  const spokeUpdateScope = target === 'staging' ? process.env.PLATFOLIO_RAILWAY_SPOKE_UPDATE_SCOPE?.trim() : undefined;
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
  { recoverySpoke: process.env.PLATFOLIO_STAGING_RECOVERY_SPOKE, stageSharedIdentity, crossSpokeServices, runtimeIntegrations, integrationReviewer,
    stagingIntegrationPolicy, serverRunner, catalogSigners: approvedCatalogSigners,
    stagingCatalogPolicy: approvedStagingCatalog ? JSON.stringify(approvedStagingCatalog) : undefined,
    stagingPlatformCandidate: target === 'staging' ? process.env.PLATFOLIO_STAGING_PLATFORM_CANDIDATE?.trim() : undefined, spokeUpdateScope,
    stagingCatalogCredentials: { settings: Boolean(stagingCatalogSettings), accessKey: Boolean(stagingCatalogKey) }, mail: mail?.settings });
  const placement = plan.environments[0]!;
  console.log(`Hub ${target} plan ${plan.planHash}: ${placement.services.map(({ name }) => name).join(', ')}; ${placement.databases.map(({ name }) => name).join(', ')}`);
  if (!registry) return;

  const workspaceId = process.env.RAILWAY_WORKSPACE_ID;
  const ownerPassword = process.env.PLATFOLIO_INSTALL_OWNER_PASSWORD;
  const adminPassword = process.env.KC_BOOTSTRAP_ADMIN_PASSWORD;
  if (!token || !workspaceId || !ownerPassword || !/^[a-zA-Z0-9_-]{32,}$/.test(ownerPassword) || !adminPassword) {
    throw new Error('Set the selected Railway grant and both initial Keycloak credentials in CI.');
  }
  if (spokeUpdateScope && (parseRailwayUpdateScope(spokeUpdateScope).workspaceId !== workspaceId ||
      !await railwayWorkspaceTokenHasScope(transport, token, workspaceId) || !await railwayIsWorkspaceToken(transport, token))) {
    throw new Error('The retained spoke update connection must use the verified CI Railway workspace token');
  }
  await checkR2Registry(registry.r2, registry.accessKey, registry.secretKey);
  const credential = { kind: 'workspace', token } as const;
  const access = { transport, credential };
  const relayKey = randomBytes(32).toString('base64url');
  const signInKey = randomBytes(32).toString('base64url');
  const bootstrapKey = randomBytes(32).toString('base64url');
  const webSessionKey = randomBytes(32).toString('hex');
  const artifactKey = randomBytes(32).toString('base64url');
  const secretReferences = [
    { sourceService: 'identity', targetService: 'api', name: 'PLATFOLIO_MAIL_RELAY_KEY' },
    { sourceService: 'site', targetService: 'api', name: 'PLATFOLIO_WEB_SESSION_KEY' },
    ...(installer ? [{ sourceService: 'identity', targetService: 'api', name: 'PLATFOLIO_HUB_SIGN_IN_KEY' }] : []),
    { sourceService: 'artifact-gateway', targetService: 'api', name: 'PLATFOLIO_ARTIFACT_KEY' },
  ];
  const railwayTarget = await resolveRailwayHubTarget(access, {
    workspaceId, environment, planInstanceId: plan.instanceId, preview: target === 'preview',
    projectId: process.env.PLATFOLIO_HUB_PROJECT_ID, environmentId: process.env.PLATFOLIO_HUB_ENVIRONMENT_ID,
  });
  const railway = railwayHubDeploymentProvider(access, railwayTarget.scope, {
    templateCode: template,
    databaseTemplate,
    secretReferences,
    sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
    reportDomains: (domains) => dnsReport(domains, values['dns-output']),
    verifyPublic: () => verifyDeployedInstallation({
      origins: { site: 'https://' + hosts.site, api: 'https://' + hosts.api, identity: 'https://' + hosts.identity,
        registry: 'https://' + registry.host },
      commit: candidate.sourceCommit, pluginProfileDigest: plugins.digest, role: 'hub', releaseTag: candidate.releaseTag,
      requireRegistration: Boolean(mail), verifyConnect: Boolean(stripe?.connect),
      verifyCrossSpokeServices: crossSpokeServices === 'on',
    }),
    initialSecret: ({ service, name }) => name === 'PLATFOLIO_MAIL_RELAY_KEY' && service === 'identity' ? relayKey
      : name === 'PLATFOLIO_HUB_SIGN_IN_KEY' && service === 'identity' ? signInKey
      : name === 'PLATFOLIO_ARTIFACT_KEY' && service === 'artifact-gateway' ? artifactKey
      : name === 'PLATFOLIO_HUB_BOOTSTRAP_KEY' && service === 'api' ? bootstrapKey
      : name === 'PLATFOLIO_WEB_SESSION_KEY' && service === 'site' ? webSessionKey
      : service === 'artifact-backend' && name === 'REGISTRY_STORAGE_S3_ACCESSKEY' ? registry.accessKey
      : service === 'artifact-backend' && name === 'REGISTRY_STORAGE_S3_SECRETKEY' ? registry.secretKey
      : target === 'staging' && service === 'api' && name === 'PLATFOLIO_STAGING_CANDIDATE_READ_ACCESS_KEY'
        ? process.env.PLATFOLIO_STAGING_CANDIDATE_READ_ACCESS_KEY
      : target === 'staging' && service === 'api' && name === 'PLATFOLIO_STAGING_CANDIDATE_READ_SECRET_KEY'
        ? process.env.PLATFOLIO_STAGING_CANDIDATE_READ_SECRET_KEY
      : service === 'api' && name === 'PLATFOLIO_CATALOG_INTEGRATION_SETTINGS' ? catalogSettings
      : service === 'api' && name === 'PLATFOLIO_STAGING_CATALOG_SETTINGS' ? stagingCatalogSettings
      : service === 'api' && name === 'PLATFOLIO_STAGING_CATALOG_ACCESS_KEY' ? stagingCatalogKey
      : service === 'api' && name === 'PLATFOLIO_RAILWAY_SPOKE_UPDATE_TOKEN' && spokeUpdateScope ? token
      : service === 'api' && name === 'PLATFOLIO_STRIPE_KEY' ? stripe?.apiKey
      : service === 'api' && name === 'PLATFOLIO_STRIPE_WEBHOOK_SECRET' ? stripe?.webhookSecret
      : service === 'api' && name === 'PLATFOLIO_STRIPE_CONNECT_WEBHOOK_SECRET' ? stripe?.connect?.webhookSecret
      : service !== 'identity' ? undefined
      : name === 'PLATFOLIO_INSTALL_OWNER_PASSWORD' ? ownerPassword
      : name === 'PLATFOLIO_SMTP_PASSWORD' ? mail?.password
      : name === 'KC_BOOTSTRAP_ADMIN_PASSWORD' ? adminPassword : undefined,
  });
  const snapshot = await withHosting({ provider: plan.provider, infrastructure: [],
    installationDeployment: { providers: [railway, ...plugins.installation] } }, async ({ infra }) => {
    const deployment = infra.installation(plan.provider);
    if (!deployment?.deployHub) throw new Error('The selected provider cannot deploy the installation target');
    return deployment.deployHub(plan, candidate.sourceCommit);
  });
  await railwayTarget.verify(snapshot);
  if (target !== 'preview') {
    const databaseBoundary = 'Verified the site has no PostgreSQL reference in the selected environment.';
    console.log(databaseBoundary);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, databaseBoundary + '\n');
    console.log('Verified the shared Railway hub and selected environment. No projects were created.');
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
      process.env.KC_BOOTSTRAP_ADMIN_PASSWORD, process.env.PLATFOLIO_SMTP_PASSWORD,
      process.env.PLATFOLIO_ARTIFACT_R2_ACCESS_KEY_ID, process.env.PLATFOLIO_ARTIFACT_R2_SECRET_ACCESS_KEY,
      process.env.PLATFOLIO_STAGING_CANDIDATE_READ_ACCESS_KEY, process.env.PLATFOLIO_STAGING_CANDIDATE_READ_SECRET_KEY,
      process.env.PLATFOLIO_CATALOG_INTEGRATION_SETTINGS, process.env.GH_TOKEN]) {
      if (secret) detail = detail.replaceAll(secret, '[redacted]');
    }
    detail = redactCredentialShaped(detail).replace(/\s+/g, ' ').slice(0, 400);
    if (process.env.GITHUB_ACTIONS === 'true') console.error('::error title=Hub deployment::' + detail.replaceAll('%', '%25'));
    else console.error(detail);
    process.exitCode = 1;
  }
}
