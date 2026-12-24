import { customerInstallationNames, spokeInstallationProfile } from '../../../contracts/src/customer-installation-services.ts';
import { railwayPostgresTemplate, railwayTemplateDigest, readPrivateRailwayDatabase, type RailwayAccess } from '../../../contracts/src/railway-template.ts';
import { RAILWAY_AUTHORIZATION_CALLBACK } from '../../../contracts/src/customer-hosting-commands.ts';
import { railwayTemplateService as service, templateResourceId as resourceId,
  templateVariables as variables, templateReference as reference, type TemplateVariable } from '../../../contracts/src/railway-template-service.ts';
import type { EnvName } from '../../../manifest/src/environments.ts';
import { installationInternalHttp, compileInstallationTemplate, installationRuntimeVariables } from '../../../workspaces/src/installation-plan.ts';
import { parseSourceImage, resolveSourceImage } from '../artifacts/customer-source-images.ts';
import { openBaoConfig } from '../../../workspaces/src/installation-topology.ts';
import { readReleaseCandidate } from '../../../manifest/src/platform-candidate.ts';
import { managedPostgresOutputs } from '../../../contracts/src/infra.ts';

const publicOrigin = (service: string) => 'https://' + reference(service, 'RAILWAY_PUBLIC_DOMAIN');
const privateHost = (service: string) => reference(service, 'RAILWAY_PRIVATE_DOMAIN');
const secret = '${{secret(48, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")}}';
const hex = (length: number) => '${{secret(' + length + ', "0123456789abcdef")}}';
const subject = hex(8) + '-' + hex(4) + '-4' + hex(3) + '-a' + hex(3) + '-' + hex(12);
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
      !Object.values(managedPostgresOutputs).every((name) =>
        typeof settings.variables?.[name]?.defaultValue === 'string')) {
    throw new Error('The Railway PostgreSQL template is missing storage or connection outputs.');
  }
  return { ...settings, variables: settings.variables, volumeMounts: settings.volumeMounts,
    source: { image: source.split('@')[0]! + '@' + digest } };
}

type Definition = Parameters<typeof compileInstallationTemplate>[3];

function spokeControlPlanePlan(candidateFile: string, definition?: Definition) {
  const candidate = readReleaseCandidate(candidateFile);
  const { environments: [placement] } = compileInstallationTemplate({
    role: spokeInstallationProfile.value, environment: 'production', name: 'platfolio', registry: true, instanceId: 'platfolio', generatedDomains: true, provider: 'railway',
  }, (name) => {
    const image = candidate.images[name];
    return image && image.image + '@' + image.digest;
  }, undefined, definition);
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
  const core = ['api', 'site', 'identity', 'artifact-backend', 'openbao', 'installation-worker'];
  const auxiliary = placement!.services.filter(({ name }) => !core.includes(name));
  return { sourceCommit: candidate.sourceCommit, database: placement!.databases[0]!.name, api: workload('api'),
    site: workload('site'), identity: workload('identity'), storage: workload('artifact-backend'),
    vault: workload('openbao'), worker: workload('installation-worker'),
    auxiliary: auxiliary.map((spec) => {
      const mounts = (placement!.volumes ?? []).filter(({ service }) => service === spec.name);
      if (placement!.domains.some(({ service }) => service === spec.name) || spec.secrets.length || spec.preDeployCommand ||
          spec.bundledPostgres || spec.replicas !== 1 || mounts.length > 1 || mounts.some(({ existingVolumeId }) => existingVolumeId)) {
        throw new Error('The private installation template cannot place the declared settings for ' + spec.name);
      }
      return { ...spec, volume: mounts[0]?.mountPath };
    }) };
}

export async function renderRailwayInstaller(candidateFile: string, registryOrigin: string | undefined, databaseTemplate: DatabaseTemplate,
  environment: EnvName = 'staging', crossSpokeServices?: 'on' | 'off', artifactOrigin?: string, definition?: Definition,
  releaseOptions?: { releaseTag?: string; useEnvironmentIdentity?: boolean; pairing?: { site: string; workspaceName: string } }) {
  if (registryOrigin && (!registryOrigin.startsWith('https://') || new URL(registryOrigin).origin !== registryOrigin)) {
    throw new Error('Use an exact HTTPS marketplace origin');
  }
  if (artifactOrigin && (new URL(artifactOrigin).origin !== artifactOrigin || !artifactOrigin.startsWith('https://'))) {
    throw new Error('Use an exact HTTPS marketplace registry origin');
  }
  const artifactSettings = artifactOrigin ? { PLATFOLIO_MARKETPLACE_ARTIFACT_ORIGIN: artifactOrigin } : {};
  const pairing = releaseOptions?.pairing;
  const installationId = releaseOptions?.useEnvironmentIdentity ? '${{RAILWAY_ENVIRONMENT_ID}}' : '${{RAILWAY_PROJECT_ID}}';
  const plan = spokeControlPlanePlan(candidateFile, definition);
  if (!plan.worker.volume) throw new Error('The installation worker needs persistent launch state.');
  const { database, identity, site, api, worker, vault, registry: storage } = customerInstallationNames(environment);
  const runtime = installationRuntimeVariables({ site: publicOrigin(site), api: publicOrigin(api), identity: publicOrigin(identity),
    internalApi: installationInternalHttp(privateHost(api), plan.api.port) }, spokeInstallationProfile.value);
  const ownerSubject = reference(identity, 'PLATFOLIO_INSTALL_OWNER_SUBJECT');
  const image = ({ image, digest }: {image: string; digest: string}) => image + '@' + digest;
  const apiImage = image(plan.api);
  // Installed spokes already use the digest-only Vault reference. Preserve it during an update.
  const vaultImage = parseSourceImage(image(plan.vault));
  if (!vaultImage?.digest) throw new Error('The installation Vault needs a verified image.');
  const team = 'team-' + ownerSubject;
  const key = reference(worker, 'PLATFOLIO_LAUNCH_WORKER_KEY');
  const fromManifest = (spec: Pick<typeof plan.api, 'references'>) => Object.fromEntries((spec.references ?? []).map(({ database: resource, variable, output }) => {
    if (resource !== plan.database) throw new Error('Unexpected installation database reference');
    return [variable, reference(database, output ?? 'DATABASE_URL')];
  }));

  const serializedConfig = { services: {
      [resourceId(database)]: { ...databaseTemplate, name: database, networking: undefined },
      [resourceId(identity)]: service(identity, plan.identity.image + '@' + plan.identity.digest, {
        ...variables({ ...plan.identity.env, ...fromManifest(plan.identity), ...runtime.identity, PORT: String(plan.identity.port),
          PLATFOLIO_INSTALL_OWNER_SUBJECT: subject, PLATFOLIO_INSTALL_OWNER_PASSWORD: secret, PLATFOLIO_PRIVATE_SETUP_KEY: secret,
          PLATFOLIO_MAIL_RELAY_KEY: secret, PLATFOLIO_TEAM_OIDC_SECRET: secret,
        }),
        PLATFOLIO_INSTALL_OWNER_EMAIL: { defaultValue: '', description: 'The email address for the first Platfolio owner.' },
        'PLATFOLIO_ACCOUNT_POLICY': { defaultValue: 'managed', description: 'Use managed for administrator-approved users or public for self-service accounts.' },
      }, { port: plan.identity.port, start: plan.identity.command, health: plan.identity.healthPath }),
      [resourceId(api)]: service(api, apiImage, variables({ ...plan.api.env, ...fromManifest(plan.api), ...runtime.api, PORT: String(plan.api.port),
        PLATFOLIO_INSTALLATION_ID: installationId, PLATFOLIO_SCM_DRIVER: 'git',
        PLATFOLIO_INSTALL_OWNER_SUBJECT: ownerSubject, PLATFOLIO_LAUNCH_TEAM: team, PLATFOLIO_LAUNCH_WORKER_KEY: key,
        PLATFOLIO_PRIVATE_SETUP_KEY: reference(identity, 'PLATFOLIO_PRIVATE_SETUP_KEY'),
        PLATFOLIO_MAIL_RELAY_KEY: reference(identity, 'PLATFOLIO_MAIL_RELAY_KEY'),
        PLATFOLIO_WEB_SESSION_KEY: reference(site, 'PLATFOLIO_WEB_SESSION_KEY'),
        PLATFOLIO_LAUNCH_WORKER_URL: installationInternalHttp(privateHost(worker), 8080),
        ...artifactSettings,
        ...(releaseOptions?.releaseTag ? { PLATFOLIO_RELEASE_TAG: releaseOptions.releaseTag } : {}),
        ...(crossSpokeServices ? { PLATFOLIO_CROSS_SPOKE_SERVICES: crossSpokeServices } : {}),
      }), { port: plan.api.port, health: plan.api.healthPath }),
      [resourceId(site)]: service(site, plan.site.image + '@' + plan.site.digest, variables({ ...plan.site.env, ...fromManifest(plan.site), ...runtime.site, PORT: String(plan.site.port),
        PLATFOLIO_WEB_SESSION_KEY: hex(64),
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
          PLATFOLIO_INTERNAL_API_ORIGIN: runtime.site.PLATFOLIO_INTERNAL_API_ORIGIN,
          ...(releaseOptions?.useEnvironmentIdentity ? { PLATFOLIO_INSTALLATION_ID: installationId } : {}),
          PLATFOLIO_OPENBAO_URL: 'http://' + privateHost(vault) + ':8200',
          PLATFOLIO_TEAM_OIDC_SECRET: reference(identity, 'PLATFOLIO_TEAM_OIDC_SECRET'),
          PLATFOLIO_TEAM_OIDC_ORIGIN: publicOrigin(identity),
          ...(registryOrigin ? { PLATFOLIO_REGISTRY_ORIGIN: registryOrigin } : {}),
          PLATFOLIO_RETAINED_REGISTRY: installationInternalHttp(privateHost(storage), plan.storage.port),
          PLATFOLIO_SPOKE_REGISTRY_ORIGIN: publicOrigin(worker),
          ...(pairing ? { PLATFOLIO_MARKETPLACE_PAIRING_SITE: pairing.site, PLATFOLIO_MARKETPLACE_PAIRING_NAME: pairing.workspaceName } : {}),
          ...artifactSettings,
          PLATFOLIO_RAILWAY_OAUTH_CALLBACK: publicOrigin(api) + RAILWAY_AUTHORIZATION_CALLBACK,
        }),
        RAILWAY_WORKSPACE_ID: { defaultValue: '', description: 'The ID of the Railway workspace that owns this project.' },
        PLATFOLIO_LAUNCH_APP_PROJECT: { defaultValue: '', isOptional: true, description: 'Limit Railway authorization to an existing app project.' },
      }, { start: plan.worker.command, health: plan.worker.healthPath, volume: plan.worker.volume, port: plan.worker.port }),
    } };
  const coreNames = new Set(Object.values(customerInstallationNames(environment)));
  for (const workload of plan.auxiliary) {
    const name = workload.name + '-' + environment;
    if (coreNames.has(name)) throw new Error('The auxiliary workload conflicts with an installation service');
    const env = Object.fromEntries(workload.env.map(({ name, literal }) => [name, literal!]));
    const projected = service(name, image(workload), variables({ ...env, ...fromManifest(workload) }),
      { start: workload.command, health: workload.healthPath, volume: workload.volume });
    Object.assign(serializedConfig.services, { [resourceId(name)]: projected });
  }
  return { sourceCommit: plan.sourceCommit, serializedConfig, configDigest: railwayTemplateDigest(serializedConfig) };
}
