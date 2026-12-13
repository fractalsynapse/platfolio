import { customerInstallationNames, privateInstallationRole } from '../packages/contracts/src/customer-installation-services.ts';
import { railwayPostgresTemplate, railwayTemplateDigest, readPrivateRailwayDatabase, type RailwayAccess } from '../packages/contracts/src/railway-template.ts';
import { RAILWAY_AUTHORIZATION_CALLBACK } from '../packages/contracts/src/customer-hosting-commands.ts';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import type { EnvName } from '../packages/manifest/src/environments.ts';
import { installationInternalHttp, installationIssuer, installationKeySet, installationManifest, installationPlan } from '../packages/workspaces/src/installation-plan.ts';
import { HttpRailwayTransport } from '../packages/contracts/src/railway-transport.ts';
import { parseSourceImage, resolveSourceImage } from './customer-source-images.ts';
import { openBaoConfig } from './customer-installation-topology.ts';
import { readReleaseCandidate, resolveCheckoutCandidate } from './platform-candidate.ts';

const reference = (service: string, variable: string) => '${{' + service + '.' + variable + '}}';
const publicOrigin = (service: string) => 'https://' + reference(service, 'RAILWAY_PUBLIC_DOMAIN');
const privateHost = (service: string) => reference(service, 'RAILWAY_PRIVATE_DOMAIN');
const secret = '${{secret(48, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")}}';
const hex = (length: number) => '${{secret(' + length + ', "0123456789abcdef")}}';
const subject = hex(8) + '-' + hex(4) + '-4' + hex(3) + '-a' + hex(3) + '-' + hex(12);
interface TemplateVariable { defaultValue: string; description?: string; isOptional?: boolean }

function variables(values: Record<string, string>) {
  return Object.fromEntries(Object.entries(values).map(([name, defaultValue]) => [name, { defaultValue }]));
}

// Railway’s template config addresses services and mounts by UUID. Keep those IDs stable across renders.
function resourceId(name: string) {
  const hex = createHash('sha256').update('platfolio-railway-template:' + name).digest('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), '4' + hex.slice(13, 16), '8' + hex.slice(17, 20), hex.slice(20, 32)].join('-');
}

function service(name: string, image: string, values: Record<string, TemplateVariable>, options: {
  readonly start?: string | undefined;
  readonly port?: number;
  readonly health?: string | undefined;
  readonly volume?: string | undefined;
} = {}) {
  if (!/@sha256:[a-f0-9]{64}$/.test(image)) throw new Error('Installer images must be pinned by digest');
  const { start, port, health, volume } = options;
  return {
    name, source: { image }, variables: values,
    ...(start || health ? { deploy: { numReplicas: 1,
      ...(start ? { startCommand: start } : {}),
      ...(health ? { healthcheckPath: health, healthcheckTimeout: 240 } : {}),
    } } : {}),
    ...(port ? { networking: { serviceDomains: { '<hasDomain>': { port } } } } : {}),
    ...(volume ? { volumeMounts: { [resourceId(name + '-data')]: { mountPath: volume } } } : {}),
  };
}

type DatabaseTemplate = Awaited<ReturnType<typeof managedInstallerDatabase>>;

export async function managedInstallerDatabase(access: RailwayAccess, resolve = resolveSourceImage) {
  const template = await readPrivateRailwayDatabase(access, railwayPostgresTemplate, 'main');
  const source = (template?.service as { source?: { image?: string } } | undefined)?.source?.image;
  const pinned = source && await resolve(source);
  const digest = pinned?.split('@')[1];
  if (!template || !source || !/^sha256:[a-f0-9]{64}$/.test(digest ?? '')) {
    throw new Error('The Railway PostgreSQL template must resolve to a pinned registry image');
  }
  const settings = template.service as {
    variables?: Record<string, TemplateVariable>;
    volumeMounts?: Record<string, { mountPath: string }>;
    deploy?: Record<string, unknown>;
  };
  if (!settings.variables || !settings.volumeMounts || !Object.keys(settings.volumeMounts).length ||
      !['DATABASE_URL', 'PGHOST', 'PGPORT', 'POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PASSWORD'].every((name) =>
        typeof settings.variables?.[name]?.defaultValue === 'string')) {
    throw new Error('The Railway PostgreSQL template is missing storage or connection outputs.');
  }
  return { ...settings, variables: settings.variables, volumeMounts: settings.volumeMounts,
    source: { image: source.split('@')[0]! + '@' + digest } };
}

function customerControlPlanePlan(candidateFile: string) {
  const candidate = readReleaseCandidate(candidateFile);
  const manifest = installationManifest({ role: 'spoke', environment: 'production', name: 'platfolio', registry: true }, (name) => {
    const image = candidate.images[name];
    return image && image.image + '@' + image.digest;
  });
  const { environments: [placement] } = installationPlan(manifest, 'production', 'platfolio', true);
  if (placement!.databases.length !== 1 || placement!.databases[0]?.kind !== 'postgres') {
    throw new Error('The installation must declare its PostgreSQL database.');
  }
  function workload(name: string) {
    const target = placement!.services.find((entry) => entry.name === name);
    if (!target?.port) throw new Error('The installation needs a port for ' + name);
    const volume = placement!.volumes?.find((entry) => entry.service === name)?.mountPath;
    const env = Object.fromEntries(target.env.map(({ name, literal }) => [name, literal!]));
    return { ...target, port: target.port, env, volume };
  }
  return { sourceCommit: candidate.sourceCommit, database: placement!.databases[0]!.name, api: workload('api'),
    site: workload('site'), identity: workload('identity'), storage: workload('artifact-backend'),
    vault: workload('openbao'), worker: workload('installation-worker') };
}

export async function renderRailwayInstaller(candidateFile: string, registryOrigin: string, databaseTemplate: DatabaseTemplate,
  environment: EnvName = 'staging', crossSpokeServices?: 'on' | 'off', artifactOrigin?: string) {
  const registry = new URL(registryOrigin);
  if (registry.protocol !== 'https:' || registry.origin !== registryOrigin) throw new Error('Use an exact HTTPS marketplace origin');
  if (artifactOrigin && (new URL(artifactOrigin).origin !== artifactOrigin || !artifactOrigin.startsWith('https://'))) {
    throw new Error('Use an exact HTTPS marketplace registry origin');
  }
  const artifactSettings = artifactOrigin ? { PLATFOLIO_MARKETPLACE_ARTIFACT_ORIGIN: artifactOrigin } : {};
  const plan = customerControlPlanePlan(candidateFile);
  if (!plan.worker.volume) throw new Error('The installation worker needs persistent launch state.');
  const { database, identity, site, api, worker, vault, registry: storage } = customerInstallationNames(environment);
  const issuer = installationIssuer(publicOrigin(identity));
  const ownerSubject = reference(identity, 'PLATFOLIO_INSTALL_OWNER_SUBJECT');
  const image = ({ image, digest }: {image: string; digest: string}) => image + '@' + digest;
  const apiImage = image(plan.api);
  // Installed spokes already use the digest-only Vault reference. Preserve it during an update.
  const vaultImage = parseSourceImage(image(plan.vault));
  if (!vaultImage?.digest) throw new Error('The installation Vault needs a verified image.');
  const team = 'team-' + ownerSubject;
  const key = reference(worker, 'PLATFOLIO_LAUNCH_WORKER_KEY');
  const fromManifest = (spec: typeof plan.api) => Object.fromEntries((spec.references ?? []).map(({ database: resource, variable, output }) => {
    if (resource !== plan.database) throw new Error('Unexpected installation database reference');
    return [variable, reference(database, output ?? 'DATABASE_URL')];
  }));

  const serializedConfig = { services: {
      [resourceId(database)]: { ...databaseTemplate, name: database, networking: undefined },
      [resourceId(identity)]: service(identity, plan.identity.image + '@' + plan.identity.digest, {
        ...variables({ ...plan.identity.env, ...fromManifest(plan.identity), PORT: String(plan.identity.port), KC_HOSTNAME: publicOrigin(identity),
          KC_HOSTNAME_STRICT: 'true', PLATFOLIO_SITE_ORIGIN: publicOrigin(site),
          PLATFOLIO_INSTALL_OWNER_SUBJECT: subject, PLATFOLIO_INSTALL_OWNER_PASSWORD: secret, PLATFOLIO_PRIVATE_SETUP_KEY: secret,
          PLATFOLIO_MAIL_RELAY_KEY: secret,
        }),
        PLATFOLIO_INSTALL_OWNER_EMAIL: { defaultValue: '', description: 'The email address for the first Platfolio owner.' },
        'PLATFOLIO_ACCOUNT_POLICY': { defaultValue: 'managed', description: 'Use managed for administrator-approved users or public for self-service accounts.' },
      }, { port: plan.identity.port, start: plan.identity.command, health: plan.identity.healthPath }),
      [resourceId(api)]: service(api, apiImage, variables({ ...plan.api.env, ...fromManifest(plan.api), PORT: String(plan.api.port), HOST: '::',
        PLATFOLIO_API_ORIGIN: publicOrigin(api), PLATFOLIO_INSTALLATION_ID: '${{RAILWAY_PROJECT_ID}}',
        PLATFOLIO_IDENTITY_ISSUER: issuer, PLATFOLIO_IDENTITY_JWKS_URI: installationKeySet(issuer),
        PLATFOLIO_ALLOWED_ORIGINS: publicOrigin(site), PLATFOLIO_SCM_DRIVER: 'git', [privateInstallationRole.name]: privateInstallationRole.value,
        PLATFOLIO_INSTALL_OWNER_SUBJECT: ownerSubject, PLATFOLIO_LAUNCH_TEAM: team, PLATFOLIO_LAUNCH_WORKER_KEY: key,
        PLATFOLIO_PRIVATE_SETUP_KEY: reference(identity, 'PLATFOLIO_PRIVATE_SETUP_KEY'),
        PLATFOLIO_MAIL_RELAY_KEY: reference(identity, 'PLATFOLIO_MAIL_RELAY_KEY'),
        PLATFOLIO_WEB_SESSION_KEY: reference(site, 'PLATFOLIO_WEB_SESSION_KEY'),
        PLATFOLIO_LAUNCH_WORKER_URL: installationInternalHttp(privateHost(worker), 8080),
        ...artifactSettings,
        ...(crossSpokeServices ? { PLATFOLIO_CROSS_SPOKE_SERVICES: crossSpokeServices } : {}),
      }), { port: plan.api.port, health: plan.api.healthPath }),
      [resourceId(site)]: service(site, plan.site.image + '@' + plan.site.digest, variables({ ...plan.site.env, ...fromManifest(plan.site), PORT: String(plan.site.port),
        PLATFOLIO_WEB_SESSION_KEY: hex(64),
        PLATFOLIO_INTERNAL_API_ORIGIN: installationInternalHttp(privateHost(api), plan.api.port),
        PLATFOLIO_SITE_ORIGIN: publicOrigin(site), PLATFOLIO_URL: publicOrigin(api), PLATFOLIO_IDENTITY_ISSUER: issuer,
        [privateInstallationRole.name]: privateInstallationRole.value,
      }), { port: plan.site.port, health: plan.site.healthPath }),
      [resourceId(vault)]: service(vault, vaultImage.repository + '@' + vaultImage.digest, variables({ ...plan.vault.env, RAILWAY_RUN_UID: '0',
        BAO_LOCAL_CONFIG: openBaoConfig(privateHost(vault), vault, 'static'), PLATFOLIO_OPENBAO_SEAL_KEY: hex(64),
      }),
        { start: plan.vault.command, volume: plan.vault.volume }),
      [resourceId(storage)]: service(storage, image(plan.storage), variables(plan.storage.env),
        { health: plan.storage.healthPath, volume: plan.storage.volume }),
      [resourceId(worker)]: service(worker, image(plan.worker), {
        ...variables({ PORT: '8080', HOST: '::', RAILWAY_RUN_UID: '0', PLATFOLIO_LAUNCH_STATE_DIR: plan.worker.volume,
          PLATFOLIO_LAUNCH_TEAM: team, PLATFOLIO_LAUNCH_WORKER_KEY: secret, PLATFOLIO_OPENBAO_WORKER_SECRET: secret,
          PLATFOLIO_OPENBAO_URL: 'http://' + privateHost(vault) + ':8200', PLATFOLIO_REGISTRY_ORIGIN: registryOrigin,
          PLATFOLIO_RETAINED_REGISTRY: installationInternalHttp(privateHost(storage), plan.storage.port),
          PLATFOLIO_SPOKE_REGISTRY_ORIGIN: publicOrigin(worker),
          ...artifactSettings,
          PLATFOLIO_RAILWAY_OAUTH_CALLBACK: publicOrigin(api) + RAILWAY_AUTHORIZATION_CALLBACK,
        }),
        RAILWAY_WORKSPACE_ID: { defaultValue: '', description: 'The ID of the Railway workspace that owns this project.' },
        PLATFOLIO_LAUNCH_APP_PROJECT: { defaultValue: '', isOptional: true, description: 'Limit Railway authorization to an existing app project.' },
      }, { start: plan.worker.command, health: plan.worker.healthPath, volume: plan.worker.volume, port: plan.worker.port }),
    } };
  return { sourceCommit: plan.sourceCommit, serializedConfig, configDigest: railwayTemplateDigest(serializedConfig) };
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const { values } = parseArgs({ options: { candidate: { type: 'string' }, registry: { type: 'string' }, environment: { type: 'string' } } });
  if (!values.candidate || !values.registry) throw new Error('Pass --candidate and --registry to render the installer');
  resolveCheckoutCandidate(values.candidate, fileURLToPath(new URL('..', import.meta.url)));
  const environment = values.environment ?? 'staging';
  if (environment !== 'staging' && environment !== 'production') throw new Error('Choose staging or production');
  const token = process.env.RAILWAY_TOKEN;
  if (!token) throw new Error('Supply a Railway workspace grant to resolve the current PostgreSQL template.');
  const database = await managedInstallerDatabase({ transport: new HttpRailwayTransport(), credential: { kind: 'workspace', token } });
  const installer = await renderRailwayInstaller(values.candidate, values.registry, database, environment);
  // Railway expands references in its own variables. Preserve the JSON until the hub decodes it.
  process.stdout.write(JSON.stringify(installer, null, 2).replaceAll('$', '\\u0024') + '\n');
}
