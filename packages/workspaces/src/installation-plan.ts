import { readFileSync } from 'node:fs';
import { buildPlan, parseCompose, parseComposeDeploymentConfiguration, validateManifest, type Manifest } from '@platfolio/manifest';
import { installationIssuer, type DeploymentProfile } from '@platfolio/contracts/installation-runtime';

type Environment = 'production' | 'staging';
type Profile = { role: DeploymentProfile; environment: Environment; name: string; registry: boolean };
type ResolveArtifact = (service: string) => string | undefined;
type InstallationDefinition = { compose: string; hosting: string };

export const installationInternalHttp = (host: string, port: number) => `http://${host}:${port}`;

export function installationRuntimeVariables(origins: { site: string; api: string; identity: string; internalApi: string },
  profile: DeploymentProfile) {
  const selection = { PLATFOLIO_DEPLOY_PROFILE: profile };
  const issuer = installationIssuer(origins.identity);
  return {
    api: { ...selection, HOST: '::', PLATFOLIO_ALLOWED_ORIGINS: origins.site, PLATFOLIO_API_ORIGIN: origins.api,
      PLATFOLIO_IDENTITY_ISSUER: issuer, PLATFOLIO_IDENTITY_JWKS_URI: issuer + '/protocol/openid-connect/certs' },
    site: { ...selection, PLATFOLIO_SITE_ORIGIN: origins.site, PLATFOLIO_URL: origins.api,
      PLATFOLIO_IDENTITY_ISSUER: issuer, PLATFOLIO_INTERNAL_API_ORIGIN: origins.internalApi },
    identity: { ...selection, ...(profile === 'hub' ? { PLATFOLIO_ACCOUNT_POLICY: 'public' } : {}),
      PLATFOLIO_SITE_ORIGIN: origins.site, KC_HOSTNAME: origins.identity, KC_HOSTNAME_STRICT: 'true' },
  };
}

export function installationHostingConfiguration(profiles: readonly string[] = []) {
  const source = readFileSync(new URL('../../../.platfolio/hosting.yaml', import.meta.url), 'utf8');
  return parseComposeDeploymentConfiguration(source, profiles);
}

function installationManifest(profile: Profile, resolve: ResolveArtifact, definition?: InstallationDefinition) {
  const source = definition?.compose ?? readFileSync(new URL('../../../compose.yaml', import.meta.url), 'utf8');
  const profiles = profile.role === 'hub' && !profile.registry ? ['hub', 'hub-without-registry'] : [profile.role];
  const configuration = definition ? parseComposeDeploymentConfiguration(definition.hosting, profiles) :
    installationHostingConfiguration(profiles);
  const parsed = parseCompose(source, { configuration, resolveArtifact: resolve });
  if (!parsed.manifest || parsed.issues.length) {
    throw new Error('The first-party installation Compose could not be resolved: ' + parsed.issues.map(({ path, code }) => path + ' ' + code).join(', '));
  }
  const { manifest } = parsed;
  const { environment, name } = profile;
  manifest.metadata.name = name;
  if (environment === 'production') manifest.metadata.mode = 'hosted';
  manifest.spec.environments.production.enabled = environment === 'production';
  manifest.spec.environments.staging.enabled = environment === 'staging';
  if (manifest.spec.environments.preview.enabled) throw new Error('Select exactly one installation environment.');
  const other = environment === 'production' ? 'staging' : 'production';
  for (const service of Object.values(manifest.spec.services)) {
    delete service.environmentDomains?.[other];
    delete service.environmentValues?.[other];
  }
  return manifest;
}

export function compileInstallationTemplate(profile: Profile & { instanceId: string; generatedDomains?: boolean; provider?: string },
  resolve: ResolveArtifact, configure?: (manifest: Manifest) => void, definition?: InstallationDefinition) {
  const { environment, instanceId, generatedDomains } = profile;
  const manifest = installationManifest(profile, resolve, definition);
  configure?.(manifest);
  const problems = validateManifest(manifest).filter(({ code }) =>
    (environment === 'production' || code !== 'no-production') &&
    (!generatedDomains || code !== 'kind-web-unreachable'));
  if (problems.length) throw new Error('Installation manifest did not validate: ' +
    problems.map(({ path, code }) => path + ' ' + code).join(', '));
  const plan = buildPlan(manifest, { environment, teamId: 'platfolio', instanceId, ...(profile.provider ? { provider: profile.provider } : {}),
    ...(generatedDomains ? { domains: 'generated-public' } : {}) });
  if (plan.environments.length !== 1 || plan.environments[0]?.name !== environment) {
    throw new Error('The installation plan must contain only the selected environment.');
  }
  return plan;
}
