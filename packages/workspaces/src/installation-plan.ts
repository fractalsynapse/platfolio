import { readFileSync } from 'node:fs';
import { parse, stringify } from 'yaml';
import { buildPlan, parseCompose, parseComposeDeploymentConfiguration, validateManifest, type Manifest } from '@platfolio/manifest';
import { installationIssuer, installationReadiness, installationWorkerReadiness, spokeRegistryPort, workerData, workerStart } from '@platfolio/contracts/installation-runtime';

type Environment = 'production' | 'staging';
type Profile = { role: 'hub' | 'spoke'; environment: Environment; name: string; registry: boolean };
type ResolveArtifact = (service: string) => string | undefined;

export const installationInternalHttp = (host: string, port: number) => `http://${host}:${port}`;

export function installationRuntimeVariables(origins: { site: string; api: string; identity: string; internalApi: string },
  role: 'hub' | 'private') {
  const installationRole = { PLATFOLIO_INSTALLATION_ROLE: role };
  const issuer = installationIssuer(origins.identity);
  return {
    api: { ...installationRole, HOST: '::', PLATFOLIO_ALLOWED_ORIGINS: origins.site, PLATFOLIO_API_ORIGIN: origins.api,
      PLATFOLIO_IDENTITY_ISSUER: issuer, PLATFOLIO_IDENTITY_JWKS_URI: issuer + '/protocol/openid-connect/certs' },
    site: { ...installationRole, PLATFOLIO_SITE_ORIGIN: origins.site, PLATFOLIO_URL: origins.api,
      PLATFOLIO_IDENTITY_ISSUER: issuer, PLATFOLIO_INTERNAL_API_ORIGIN: origins.internalApi },
    identity: { ...(role === 'hub' ? { ...installationRole, PLATFOLIO_ACCOUNT_POLICY: 'public' } : {}),
      PLATFOLIO_SITE_ORIGIN: origins.site, KC_HOSTNAME: origins.identity, KC_HOSTNAME_STRICT: 'true' },
  };
}

function installationManifest(profile: Profile, resolve: ResolveArtifact) {
  const source = readFileSync(new URL('../../../compose.yaml', import.meta.url), 'utf8');
  const configuration = parseComposeDeploymentConfiguration(stringify(parse(source)['x-platfolio-installation']));
  if (profile.registry) {
    configuration.services = { ...configuration.services, 'artifact-gateway': { hosting: { public: true } } };
  } else configuration.omitServices = ['artifact-backend', 'artifact-gateway'];
  const parsed = parseCompose(source, { configuration, resolveArtifact: (name) => {
    const service = name === 'artifact-gateway' ? 'api' : name;
    return Object.hasOwn(installationReadiness, service) ? resolve(service) : undefined;
  } });
  if (!parsed.manifest || parsed.issues.length || parsed.manifest.metadata.name !== 'platfolio-hub') {
    throw new Error('The first-party installation Compose could not be resolved: ' + parsed.issues.map(({ path, code }) => path + ' ' + code).join(', '));
  }
  const { manifest } = parsed;
  const { environment, role, name } = profile;
  manifest.metadata.name = name;
  if (environment === 'production') manifest.metadata.mode = 'hosted';
  manifest.spec.environments.production.enabled = environment === 'production';
  manifest.spec.environments.staging.enabled = environment === 'staging';
  if (manifest.spec.environments.preview.enabled) throw new Error('Select exactly one Railway environment.');
  for (const [service, path] of Object.entries(installationReadiness)) {
    const workload = manifest.spec.services[service];
    if (!workload?.port) throw new Error('The installation needs a container port for ' + service);
    workload.healthPath = path;
  }
  if (role === 'spoke') {
    const services = manifest.spec.services;
    const gateway = services['artifact-gateway'];
    if (!gateway) throw new Error('The private installation needs a registry gateway');
    delete services['artifact-gateway'];
    services['installation-worker'] = { ...gateway, port: spokeRegistryPort, start: workerStart, healthPath: installationWorkerReadiness,
      domains: [], environmentDomains: {} };
    manifest.spec.resources?.volumes.push({ name: 'launch-state', service: 'installation-worker', mountPath: workerData });
  }
  return manifest;
}

export function compileInstallationTemplate(profile: Profile & { instanceId: string; generatedDomains?: boolean },
  resolve: ResolveArtifact, configure?: (manifest: Manifest) => void) {
  const { environment, instanceId, generatedDomains } = profile;
  const manifest = installationManifest(profile, resolve);
  configure?.(manifest);
  const problems = validateManifest(manifest).filter(({ code }) =>
    (environment === 'production' || code !== 'no-production') &&
    (!generatedDomains || code !== 'kind-web-unreachable'));
  if (problems.length) throw new Error('Installation manifest did not validate: ' +
    problems.map(({ path, code }) => path + ' ' + code).join(', '));
  const plan = buildPlan(manifest, { environment, teamId: 'platfolio', instanceId,
    ...(generatedDomains ? { domains: 'generated-public' } : {}) });
  if (plan.environments.length !== 1 || plan.environments[0]?.name !== environment) {
    throw new Error('The installation plan must contain only the selected environment.');
  }
  return plan;
}
