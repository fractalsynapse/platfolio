import { setTimeout as delay } from 'node:timers/promises';
import { identityBootstrapVerifier, installationPublicServices } from './installation-provider.ts';
import { verifyWorkspaceRailwayHostnames, workspaceRailwayHostnames, workspaceSignInReady } from './railway-installation-addresses.ts';
import type { InstallationCheckpointObserver, InstallationDomainCommand, InstallationDomainTarget, InstallationEnvironment, InstallationLaunchInput, InstallationObserver, InstallationProvider, InstallationRecipePin, InstallationRecovery, InstallationTarget, InstallationMaintenance } from './installation-provider.ts';
import { exchangeRailwayCode, railwayAuthorization, railwayAuthorizedWorkspaces } from './railway-oauth.ts';
import { createRailwayEnvironment, createRailwayProject, listRailwayProjects } from './railway-project.ts';
import { customerInstallationNames, customerInstallationServices as services, installationReadiness as healthPaths, installationWorkerReadiness, privateInstallationRole, spokeRegistryBackendName, spokeRegistryPort } from './customer-installation-services.ts';
import { deployRailwayTemplate, railwayTemplateDigest, readRailwayTemplate, type RailwayAccess, type RailwayTemplateConfig } from './railway-template.ts';
import { configureRailwayService, deployRailwayService, retireRailwayServiceVariable, writeRailwayServiceVariables, writeRailwayVariable } from './railway-service.ts';
import { wipeRailwayProject } from './railway-removal.ts';
import { installationRegistryImage as registryImage, installationWorkloadsReady, isSpokeSupportWorker, readInstallationRemovalInventory, readInstallationServices as readServices } from './railway-installation-inventory.ts';
import { HttpRailwayTransport } from './railway-transport.ts';
import { workspaceServiceDomains } from './railway-installation-domains.ts';
import type { verifyRuntimeAddress } from './railway-workspace-address-change.ts';

const scope = 'workspace:admin';
const roles = Object.keys(services) as (keyof typeof services)[];

function identityAdminSettings(input?: InstallationTarget['identityAdministrator']) {
  if (!input) return {};
  const { verifier, salt } = identityBootstrapVerifier.parse(input);
  return Object.fromEntries([['PLATFOLIO_IDENTITY_ADMIN_VERIFIER', verifier], ['PLATFOLIO_IDENTITY_ADMIN_SALT', salt]]);
}

function setTemplateValue(variables: Record<string, unknown>, name: string, defaultValue: string) {
  variables[name] = { defaultValue };
}

export interface RailwayInstallationConfig {
  clientId: string;
  callback: string;
  templateCode: string;
  templateDigest: string;
  revision: string;
  installer?: RailwayTemplateConfig;
  verifyServiceAddress?: typeof verifyRuntimeAddress;
}

function forEnvironment(config: RailwayTemplateConfig, environment: InstallationEnvironment,
  input?: InstallationLaunchInput & Pick<InstallationTarget, 'identityAdministrator'>, hubSignInRegistration?: string, hostnames?: Record<string, string>) {
  const names = customerInstallationNames(environment);
  const staging = customerInstallationNames('staging');
  const source = config.services ?? {};
  const entries = Object.entries(source);
  if (entries.length !== roles.length ||
      roles.some((logical) => entries.filter(([, service]) => service.name === staging[logical]).length !== 1)) {
    throw new Error('The installer does not contain the expected services');
  }
  const services = Object.fromEntries(entries.map(([key, service]) => {
    const logical = roles.find((name) => staging[name] === service.name)!;
    const renamed = (value: unknown): unknown => {
      if (typeof value === 'string') {
        const placed = roles.reduce((current, name) => current.replaceAll(staging[name]!, names[name]!), value);
        return Object.entries(hostnames ?? {}).reduce((current, [name, hostname]) =>
          current.replaceAll('${{' + name + '.RAILWAY_PUBLIC_DOMAIN}}', hostname), placed);
      }
      if (Array.isArray(value)) return value.map(renamed);
      if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([field, inner]) => [field, renamed(inner)]));
      return value;
    };
    const { source, ...settings } = service;
    const placed = renamed(settings) as {
      name: string; networking?: { serviceDomains?: Record<string, { port?: number }> };
      variables?: Record<string, unknown>; deploy?: { healthcheckPath?: string };
    };
    const image = (source as { image?: unknown } | undefined)?.image;
    const domains = placed.networking?.serviceDomains;
    const publicService = Object.hasOwn(healthPaths, logical);
    const workerGateway = logical === 'worker';
    if (typeof image !== 'string' || Object.keys(source as object).some((key) => key !== 'image') ||
        !/^[^@\s]+@sha256:[a-f0-9]{64}$/.test(image) ||
        Boolean(domains) !== (publicService || workerGateway) ||
        (!publicService && !workerGateway && placed.networking !== undefined) ||
        (logical === 'registry' && !registryImage.test(image)) ||
        (workerGateway && (Object.keys(placed.networking ?? {}).some((name) => name !== 'serviceDomains') ||
          placed.deploy?.healthcheckPath !== installationWorkerReadiness ||
          Object.values(domains ?? {}).length !== 1 || Object.values(domains ?? {})[0]?.port !== spokeRegistryPort))) {
      throw new Error('The installer service layout is invalid');
    }
    const variables = placed.variables ??= {};
    if (input && logical === 'identity') {
      delete variables.PLATFOLIO_INSTALL_OWNER_PASSWORD;
      setTemplateValue(variables, 'PLATFOLIO_INSTALL_OWNER_EMAIL', input.ownerEmail);
      setTemplateValue(variables, 'PLATFOLIO_INSTALL_OWNER_VERIFIER', input.verifier);
      setTemplateValue(variables, 'PLATFOLIO_INSTALL_OWNER_SALT', input.salt);
      for (const [name, value] of Object.entries(identityAdminSettings(input.identityAdministrator))) {
        setTemplateValue(variables, name, value);
      }
    }
    if (input && logical === 'worker') {
      setTemplateValue(variables, 'RAILWAY_WORKSPACE_ID', input.workspaceId);
      delete variables.PLATFOLIO_LAUNCH_APP_PROJECT;
    }
    if (hubSignInRegistration && logical === 'api') setTemplateValue(variables, 'PLATFOLIO_HUB_SIGN_IN_REGISTRATION', hubSignInRegistration);
    // Placement changes service references. The approved registry address and image bytes stay pinned.
    return [key, { ...placed, source: { image } }];
  }));
  return { ...config, services } satisfies RailwayTemplateConfig;
}

/** Returns only the image inventory from the exact verified installer that provisioning can use. */
export function inspectRailwayInstaller(config: RailwayInstallationConfig) {
  if (!config.installer || !/^[a-f0-9]{40}$/.test(config.revision) ||
      railwayTemplateDigest(config.installer) !== config.templateDigest) return;

  try {
    const names = customerInstallationNames('staging');
    const { services } = forEnvironment(config.installer, 'staging');
    return roles.map((service) => {
      const image = Object.values(services).find((item) => item.name === names[service])!.source.image;
      const [repository, digest] = image.split('@') as [string, string];
      return { service, repository, digest };
    });
  } catch {
    return;
  }
}

/** Restore an older image inventory only when it reproduces the entire approved template. */
export function replayRailwayInstaller(config: RailwayInstallationConfig, pin: InstallationRecipePin) {
  if (!config.installer || !/^[a-f0-9]{40}$/.test(pin.revision) || !/^[a-f0-9]{64}$/.test(pin.templateDigest) ||
      pin.images.length !== roles.length || railwayTemplateDigest(config.installer) !== config.templateDigest) return;
  const staging = customerInstallationNames('staging');
  const sources = new Map(roles.map((role) => [staging[role], pin.images.find(({ service }) => service === role)]));
  const entries = Object.entries(config.installer.services ?? {});
  if (entries.length !== sources.size || entries.some(([, service]) => !sources.get(String(service.name))?.repository)) return;
  const installer = { ...config.installer, services: Object.fromEntries(entries.map(([id, service]) => {
    const pinned = sources.get(String(service.name))!;
    return [id, { ...service, source: { image: pinned.repository + '@' + pinned.digest } }];
  })) };
  const replay = { ...config, installer, revision: pin.revision, templateDigest: pin.templateDigest };
  return inspectRailwayInstaller(replay) ? replay : undefined;
}

async function readyOrigin(access: RailwayAccess, projectId: string, environmentId: string, environment: InstallationEnvironment,
  config: ReturnType<typeof forEnvironment>, request: typeof fetch, sleep: (ms: number) => Promise<unknown>,
  revision: string, retainedDatabase?: { serviceId: string; image: string }, verifySignIn = false) {
  const names = customerInstallationNames(environment);
  const expected = Object.values(config.services);
  const workloads = expected.map(({ name, source }) => name === names.database && retainedDatabase
    ? { name, image: retainedDatabase.image, id: retainedDatabase.serviceId } : { name, image: source?.image });
  const apiImage = expected.find(({ name }) => name === names.api)?.source?.image;
  for (let attempt = 0; attempt < 84; attempt++) {
    const entries = await readServices(access, projectId, environmentId);
    const supportWorker = retainedDatabase && entries.find((entry) => isSpokeSupportWorker(entry, environment, apiImage));
    if (entries.some((entry) => entry !== supportWorker && !expected.some(({ name }) => entry.serviceName === name))) {
      throw new Error('Unexpected service in the installation environment');
    }
    if (installationWorkloadsReady(workloads, entries.map((row) => ({ name: row.serviceName, id: row.serviceId,
      image: row.source?.image, ready: row.activeDeployments.some(({ status }) => status === 'SUCCESS') })))) {
      const privateServices = entries.filter(({ serviceName }) => !roles.some((role) => Object.hasOwn(healthPaths, role) && names[role] === serviceName));
      await Promise.all(privateServices.map(async ({ serviceId, serviceName, domains }) => {
        const { tcpProxies } = await access.transport.graphql<{ tcpProxies: { id: string }[] }>({
          ...access, operation: 'installationTcpIngress',
          query: 'query ($environmentId: String!, $serviceId: String!) { tcpProxies(environmentId: $environmentId, serviceId: $serviceId) { id } }',
          variables: { environmentId, serviceId },
        });
        const publicRoutes = [...domains.serviceDomains, ...domains.customDomains];
        const registryOnly = domains.serviceDomains.length === 1 && domains.customDomains.length <= 1 &&
          domains.customDomains.every(({ targetPort }) => targetPort === spokeRegistryPort) &&
          domains.serviceDomains[0]?.targetPort === spokeRegistryPort;
        if (tcpProxies.length || (publicRoutes.length && (serviceName !== names.worker || !registryOnly))) {
          throw new Error('A private installation service has unexpected public ingress');
        }
      }));
      const origins = await Promise.all((Object.entries(healthPaths) as [keyof typeof healthPaths, string][]).map(async ([logical, path]) => {
        const domain = entries.find(({ serviceName }) => serviceName === names[logical])?.domains.serviceDomains[0]?.domain;
        if (!domain || !/^[a-z0-9-]+\.up\.railway\.app$/.test(domain)) return;
        const origin = 'https://' + domain;
        const probe = (route: string) => request(origin + route, { redirect: 'error', signal: AbortSignal.timeout(5000) });
        const healthy = await probe(path)
          .then(async (response) => {
            if (!response.ok) return false;
            if (logical === 'api') {
              const ready = await response.json() as { checks?: { name: string; status: string }[] };
              if (!ready.checks?.some(({ name, status }) => name === 'database' && status === 'ok')) return false;
            }
            if (logical === 'identity') return true;
            const build = await probe(logical === 'site' ? '/version.json' : '/version');
            if (!build.ok) return false;
            const metadata = await build.json() as { commit?: string; installationRole?: unknown };
            return metadata.commit === revision && (logical === 'site' || metadata.installationRole === privateInstallationRole.value);
          }).catch(() => false);
        return healthy ? { logical, origin } : undefined;
      }));
      const gateway = entries.find(({ serviceName }) => serviceName === names.worker)?.domains.serviceDomains[0]?.domain;
      if (origins.every(Boolean) && gateway && await registryReady(gateway, request)) {
        const site = origins.find((result) => result?.logical === 'site')!.origin;
        const identity = origins.find((result) => result?.logical === 'identity')!.origin;
        if (!verifySignIn || await workspaceSignInReady(site, identity, request)) {
          return { site, identity, registry: 'https://' + gateway, api: origins.find((result) => result?.logical === 'api')!.origin };
        }
      }
    }
    await sleep(5000);
  }
  throw new Error('The new environment did not become ready');
}

async function registryReady(hostname: string, request: typeof fetch) {
  if (!/^[a-z0-9-]+\.up\.railway\.app$/.test(hostname)) return false;
  try {
    const probe = (route: string) => request('https://' + hostname + route, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    const [health, auth] = await Promise.all([probe('/status'), probe('/v2/')]);
    await Promise.all([health.body?.cancel(), auth.body?.cancel()]);
    return health.ok && auth.status === 401 && auth.headers.get('docker-distribution-api-version') === 'registry/2.0' &&
      auth.headers.get('www-authenticate')?.startsWith('Basic ') === true;
  } catch { return false; }
}

export function railwayInstallationProvider(config: RailwayInstallationConfig, request: typeof fetch = fetch,
  transport = new HttpRailwayTransport({ fetch: request }) as RailwayAccess['transport'], sleep: (ms: number) => Promise<unknown> = delay): InstallationProvider {
  const active = new Set<string>();
  return {
    id: 'railway', revision: config.revision,
    authorize() {
      const { state, verifier, url } = railwayAuthorization(config.clientId, config.callback, 'openid email profile ' + scope);
      return {
        state, url,
        async complete(callback) {
          if (callback.state !== state) throw new Error('Railway returned a different authorization state');
          const { access: token, expires } = await exchangeRailwayCode(request, config.clientId, config.callback, verifier, callback, scope);
          const workspaces = await railwayAuthorizedWorkspaces(token, transport);
          const access: RailwayAccess = { transport, credential: { kind: 'workspace', token } };
          async function launch(input: InstallationLaunchInput, observe: InstallationObserver | InstallationCheckpointObserver,
            recovery?: InstallationRecovery) {
            if (expires <= Date.now() || !workspaces.some(({ id }) => id === input.workspaceId)) throw new Error('The workspace was not authorized');
            const { workspaceId, name } = input;
            const key = JSON.stringify([workspaceId, name]);
            if (active.has(key)) throw new Error('A launch is already creating this project');
            active.add(key);
            try {
              await createInstallation(access, config, input, observe, request, sleep, recovery);
            } finally {
              active.delete(key);
            }
          }
          const authorized = (target: InstallationTarget) => expires > Date.now() && workspaces.some(({ id }) => id === target.workspaceId);
          return {
            expires, workspaces, launch, recover: launch,
            async inspectRemoval(target) {
              if (!authorized(target) || !(await railwayAuthorizedWorkspaces(token, transport)).some(({ id }) => id === target.workspaceId)) {
                throw new Error('The original workspace was not authorized');
              }
              return readInstallationRemovalInventory(access, target);
            },
            async domains(target, action, beforeWrite) {
              if (expires <= Date.now() || !workspaces.some(({ id }) => id === target.workspaceId)) {
                throw new Error('The original workspace was not authorized');
              }
              return installationDomains(access, target, action, beforeWrite, sleep, config.verifyServiceAddress);
            },
            async maintain(target, action, observe, beforeWrite) {
              if (expires <= Date.now() || !workspaces.some(({ id }) => id === target.workspaceId)) {
                throw new Error('The original workspace was not authorized');
              }
              await maintainInstallation(access, config, target, action, observe, beforeWrite, request, sleep);
            },
          };
        },
      };
    },
  };
}

async function createInstallation(access: RailwayAccess, config: RailwayInstallationConfig, input: InstallationLaunchInput, observe: InstallationObserver | InstallationCheckpointObserver,
  request: typeof fetch, sleep: (ms: number) => Promise<unknown>, recovery?: InstallationRecovery) {
  const { step, project, environment } = observe;
  await step('Verify the pinned installer', 'WORKING');
  const installer = recovery?.recipe ? replayRailwayInstaller(config, recovery.recipe) : config;
  if (!installer) throw new Error('The approved installer cannot be reproduced');
  const { templateId, serializedConfig } = await pinnedInstaller(access, installer);
  const plans = await Promise.all(input.environments.filter((name) => !recovery?.verified.includes(name))
    .map(async (name) => {
      const hostnames = recovery?.teamSlug && workspaceRailwayHostnames(recovery.teamSlug, input.name, name);
      if (recovery?.teamSlug && !hostnames) throw new Error('Choose a shorter team or workspace name for the Railway addresses');
      const [owner, identityAdministrator] = await Promise.all([recovery?.firstSignIn?.(name), recovery?.identityAdministrator?.(name)]);
      return { name, hostnames, config: forEnvironment(serializedConfig, name,
        { ...input, ...owner, ...(identityAdministrator ? { identityAdministrator } : {}) },
        recovery?.hubSignInRegistration?.(name), hostnames || undefined) };
    }));
  // Railway authorizes the exact rename in the created project. Its global availability query is outside the installation grant.
  await step('Verify the pinned installer', 'READY');

  const { name, workspaceId } = input;
  const description = recovery ? 'Platfolio installation ' + recovery.id : 'Platfolio project role installation/' + name;
  const projects = () => listRailwayProjects(access, workspaceId);
  const matches = (await projects()).filter((row) => row.name === name || row.id === recovery?.projectId);
  const owns = (row: typeof matches[number] | undefined) =>
    row?.workspaceId === workspaceId && row.name === name && row.description === description &&
    (!recovery?.projectId || recovery.projectId === row.id);
  let bound = matches[0];
  if (matches.length > 1 || (bound && (!recovery || !owns(bound))) || (!bound && recovery?.projectId)) {
    throw new Error('The original project could not be verified');
  }
  if (!bound) {
    if (!plans[0]) throw new Error('Choose an environment');
    await step('Create the hosting project', 'WORKING');
    await recovery?.beforeWrite();
    const id = await createRailwayProject(access, { name, workspaceId, description, defaultEnvironmentName: plans[0].name, prDeploys: false });
    bound = (await projects()).find((row) => row.id === id);
  }
  if (!bound || !owns(bound)) throw new Error('Could not verify the project and its placement');
  const id = bound.id;
  const initial = bound.environments.edges.map(({ node }) => node);
  const allowed = new Set(input.environments);
  if (!initial.length || initial.some((row) => !allowed.has(row.name as InstallationEnvironment)) ||
      new Set(initial.map((row) => row.name)).size !== initial.length ||
      recovery?.verified.some((name) => !initial.some((row) => row.name === name))) throw new Error('Unexpected environments in the bound project');
  await project(id);
  await step('Verify the hosting project', 'READY');

  for (const plan of plans) {
    const submitted = recovery?.submitted.includes(plan.name) ?? false;
    const label = (submitted ? 'Check the earlier deployment of ' : 'Deploy and check ') + plan.name;
    await step(label, 'WORKING');
    let placement = initial.find((row) => row.name === plan.name);
    if (submitted && !placement) throw new Error('Previously submitted environment is missing');
    if (!placement) {
      await recovery?.beforeWrite();
      placement = await createRailwayEnvironment(access, id, plan.name);
    }
    if (placement.name !== plan.name || !placement.id) throw new Error('The provider returned a different environment');
    if (!submitted) {
      if ((await readServices(access, id, placement.id)).length !== 0) throw new Error('The environment already contains services');
      const enrollment = plan.name === 'production' ? recovery?.marketplaceEnrollment?.(id) : undefined;
      if (enrollment) {
        const worker = Object.values(plan.config.services).find(({ name }) => name === customerInstallationNames(plan.name).worker)!;
        setTemplateValue(worker.variables ??= {}, 'PLATFOLIO_MARKETPLACE_ENROLLMENT', enrollment);
      }
      await recovery?.beforeWrite(plan.name);
      await deployRailwayTemplate(access, { projectId: id, environmentId: placement.id, workspaceId, templateId, serializedConfig: plan.config });
      await step('Deploy ' + plan.name + ' services', 'READY');
    }
    if (plan.hostnames && recovery) {
      await verifyWorkspaceRailwayHostnames(access, id, placement.id, plan.hostnames, () => recovery.beforeWrite(), sleep);
    }
    const origin = await readyOrigin(access, id, placement.id, plan.name, plan.config, request, sleep, installer.revision, undefined, Boolean(plan.hostnames));
    recovery?.observeApiOrigin?.(plan.name, origin.api);
    await environment(plan.name, origin.site);
    await observe.addresses?.(plan.name, origin);
    await step(label, 'READY');
  }
}
async function pinnedInstaller(access: RailwayAccess, config: RailwayInstallationConfig) {
  const { id: templateId, serializedConfig: saved } = await readRailwayTemplate(access, config.templateCode);
  const serializedConfig = config.installer ?? saved;
  if (!templateId || !serializedConfig || railwayTemplateDigest(serializedConfig) !== config.templateDigest) {
    throw new Error('The published installer changed');
  }
  return { templateId, serializedConfig };
}

async function maintainInstallation(access: RailwayAccess, config: RailwayInstallationConfig, target: InstallationTarget,
  action: InstallationMaintenance, observe: InstallationCheckpointObserver, beforeWrite: () => Promise<void>,
  request: typeof fetch, sleep: (ms: number) => Promise<unknown>) {
  const projects = async () => {
    if (action.action === 'wipe' && action.inventoryDigest &&
      !(await railwayAuthorizedWorkspaces(access.credential.token, access.transport)).some(({ id }) => id === target.workspaceId)) {
      throw new Error('The original workspace was not authorized');
    }
    return listRailwayProjects(access, target.workspaceId);
  };
  const project = (await projects()).find(({ id }) => id === target.projectId);
  if (!project && action.action === 'wipe') {
    await observe.step('Verify the hosting project is gone', 'READY');
    return;
  }
  const { project: verified, placements } = installationPlacement(target, project);
  if (action.action === 'wipe') {
    if (action.inventoryDigest && (await readInstallationRemovalInventory(access, target)).digest !== action.inventoryDigest) {
      throw new Error('The reviewed removal inventory changed');
    }
    for (const placement of action.inventoryDigest ? [] : placements) {
      const expected = Object.values(customerInstallationNames(placement.name as InstallationEnvironment));
      if ((await readServices(access, verified.id, placement.id)).some((entry) => !expected.includes(entry.serviceName) ||
        entry.serviceName === spokeRegistryBackendName(placement.name) && !registryImage.test(entry.source?.image ?? ''))) {
        throw new Error('The project contains an unexpected service');
      }
    }
    await observe.step('Remove the hosting project and its storage', 'WORKING');
    await beforeWrite();
    if (action.inventoryDigest && (await readInstallationRemovalInventory(access, target)).digest !== action.inventoryDigest) {
      throw new Error('The reviewed removal inventory changed');
    }
    const failure = await wipeRailwayProject({
      ...access, projectId: verified.id,
      projectExists: async () => (await projects()).some(({ id }) => id === verified.id),
    });
    if (failure) throw new Error(failure.message);
    await observe.step('Verify the hosting project is gone', 'READY');
    return;
  }

  const placement = placements.find(({ name }) => name === action.environment);
  if (!placement) throw new Error('The requested environment does not exist');
  const { serializedConfig } = await pinnedInstaller(access, config);
  const plan = forEnvironment(serializedConfig, action.environment);
  const desired = Object.values(plan.services);
  const names = customerInstallationNames(action.environment);
  const api = desired.find(({ name }) => name === names.api);
  const apiImage = api?.source?.image;
  const site = desired.find(({ name }) => name === names.site);
  const apiOrigin = site?.variables?.PLATFOLIO_INTERNAL_API_ORIGIN as { defaultValue?: unknown } | undefined;
  const sessionKeyName = 'PLATFOLIO_WEB_SESSION_KEY';
  const sessionReference = api?.variables?.[sessionKeyName] as { defaultValue?: unknown } | undefined;
  const sessionKeyReference = '${{' + names.site + '.' + sessionKeyName + '}}';
  const privateApiOrigin = 'http://${{' + names.api + '.RAILWAY_PRIVATE_DOMAIN}}:8080';
  const sessionsBehindApi = sessionReference !== undefined;
  if (sessionsBehindApi && (sessionReference.defaultValue !== sessionKeyReference || apiOrigin?.defaultValue !== privateApiOrigin)) {
    throw new Error('The reviewed installer has an invalid web session configuration');
  }
  const sharedServices = api?.variables?.PLATFOLIO_CROSS_SPOKE_SERVICES as { defaultValue?: unknown } | undefined;
  const sharedServicesSetting = sharedServices?.defaultValue;
  if (sharedServices !== undefined && sharedServicesSetting !== 'on' && sharedServicesSetting !== 'off') {
    throw new Error('The reviewed installer has an invalid shared-services setting');
  }
  const artifactOriginKey = 'PLATFOLIO_MARKETPLACE_ARTIFACT_ORIGIN';
  const worker = desired.find(({ name }) => name === names.worker);
  const apiArtifactOrigin = (api?.variables?.[artifactOriginKey] as { defaultValue?: unknown } | undefined)?.defaultValue;
  const workerArtifactOrigin = (worker?.variables?.[artifactOriginKey] as { defaultValue?: unknown } | undefined)?.defaultValue;
  if (apiArtifactOrigin !== workerArtifactOrigin || (apiArtifactOrigin !== undefined &&
      (typeof apiArtifactOrigin !== 'string' || !apiArtifactOrigin.startsWith('https://') || new URL(apiArtifactOrigin).origin !== apiArtifactOrigin))) {
    throw new Error('The reviewed installer has an invalid hub artifact registry origin');
  }
  const existing = await readServices(access, verified.id, placement.id);
  const core = existing.filter((entry) => !isSpokeSupportWorker(entry, action.environment, apiImage));
  if (core.length !== desired.length || desired.some(({ name }) => !core.some((row) => row.serviceName === name))) {
    throw new Error('The environment contains a different service layout');
  }
  const upgrade = new Set<string>([names.identity, names.api, names.worker, names.site]);
  const database = core.find(({ serviceName }) => serviceName === names.database);
  const databaseImage = database?.source?.image;
  if (!database || !databaseImage) throw new Error('Could not verify the existing installation database');
  for (const item of desired) {
    const source = existing.find(({ serviceName }) => serviceName === item.name)?.source?.image;
    if (!source || !/@sha256:[a-f0-9]{64}$/.test(source) ||
        (item.name !== names.database && !upgrade.has(item.name) && source !== item.source?.image)) {
      throw new Error('Database, secret storage, and registry changes require a separate upgrade procedure');
    }
  }
  // Preserve customer configuration, service identities, storage and networking.
  for (const name of upgrade) {
    const current = existing.find(({ serviceName }) => serviceName === name)!;
    const image = desired.find((item) => item.name === name)!.source!.image!;
    const scope = { environmentId: placement.id, serviceId: current.serviceId };
    const label = `Update ${name}`;
    await observe.step(label, 'WORKING');
    if (name === names.identity && target.identityAdministrator) {
      await beforeWrite();
      await writeRailwayServiceVariables(access, { projectId: verified.id, ...scope }, identityAdminSettings(target.identityAdministrator));
    }
    if (name === names.site) {
      await beforeWrite();
      await writeRailwayVariable(access, { projectId: verified.id, ...scope, ...privateInstallationRole });
    }
    if (sessionsBehindApi && name === names.api) {
      await beforeWrite();
      await writeRailwayServiceVariables(access, { projectId: verified.id, ...scope },
        { [sessionKeyName]: sessionKeyReference, HOST: '::' });
    }
    if (sessionsBehindApi && name === names.site) {
      await beforeWrite();
      await writeRailwayVariable(access, { projectId: verified.id, ...scope,
        name: 'PLATFOLIO_INTERNAL_API_ORIGIN', value: privateApiOrigin });
    }
    if (name === names.api && target.hubSignInRegistration) {
      await beforeWrite();
      await writeRailwayVariable(access, { projectId: verified.id, ...scope,
        name: 'PLATFOLIO_HUB_SIGN_IN_REGISTRATION', value: target.hubSignInRegistration });
    }
    if (name === names.api && (sharedServicesSetting === 'on' || sharedServicesSetting === 'off')) {
      await beforeWrite();
      await writeRailwayVariable(access, { projectId: verified.id, ...scope,
        name: 'PLATFOLIO_CROSS_SPOKE_SERVICES', value: sharedServicesSetting });
    }
    if ((name === names.api || name === names.worker) && typeof apiArtifactOrigin === 'string') {
      await beforeWrite();
      await writeRailwayVariable(access, { projectId: verified.id, ...scope, name: artifactOriginKey, value: apiArtifactOrigin });
    }
    await beforeWrite();
    if (current.source?.image !== image) await configureRailwayService(access, scope, { source: { image } });
    await beforeWrite();
    await deployRailwayService(access, scope);
    await waitForServiceDeployment(access, verified.id, scope, current.latestDeployment?.id, image, sleep);
    if (sessionsBehindApi && name === names.site) {
      await retireRailwayServiceVariable(access, { projectId: verified.id, ...scope }, 'PLATFOLIO_DB_URL', beforeWrite);
    }
    await observe.step(label, 'READY');
  }
  const origin = await readyOrigin(access, verified.id, placement.id, action.environment, plan, request, sleep, config.revision,
    { serviceId: database.serviceId, image: databaseImage });
  await observe.environment(action.environment, origin.site);
  await observe.addresses?.(action.environment, origin);
}

async function waitForServiceDeployment(access: RailwayAccess, projectId: string, scope: { environmentId: string; serviceId: string },
  previous: string | undefined, image: string, sleep: (ms: number) => Promise<unknown>) {
  for (let attempt = 0; attempt < 84; attempt++) {
    const service = (await readServices(access, projectId, scope.environmentId)).find(({ serviceId }) => serviceId === scope.serviceId);
    const next = service?.latestDeployment;
    if (next && next.id !== previous && service?.source?.image === image) {
      if (next.status === 'SUCCESS') return;
      if (['FAILED', 'CRASHED', 'REMOVED'].includes(next.status)) break;
    }
    await sleep(5000);
  }
  throw new Error('The new deployment could not be verified');
}

function installationPlacement(target: InstallationTarget,
  project: Awaited<ReturnType<typeof listRailwayProjects>>[number] | undefined) {
  if (!project || project.id !== target.projectId || project.workspaceId !== target.workspaceId || project.name !== target.name ||
      project.description !== `Platfolio installation ${target.id}`) throw new Error('The original project could not be verified');
  const placements = project.environments.edges.map(({ node }) => node);
  if (!placements.length || placements.some(({ name }) => !target.requested.some((expected) => expected === name)) ||
      new Set(placements.map(({ name }) => name)).size !== placements.length) throw new Error('The project contains an unexpected environment');
  return { project, placements };
}

async function installationDomains(access: RailwayAccess, target: InstallationDomainTarget, command: InstallationDomainCommand,
  beforeWrite: () => Promise<void>, sleep: (ms: number) => Promise<unknown>, verifyServiceAddress?: typeof verifyRuntimeAddress) {
  const project = (await listRailwayProjects(access, target.workspaceId)).find(({ id }) => id === target.projectId);
  const { placements } = installationPlacement(target, project);
  const installation = placements.find(({ name }) => name === 'production');
  if (!installation) throw new Error('The production environment is missing');
  const placement = await readServices(access, target.projectId, installation.id);
  const selected = command.service ?? 'site';
  if (!installationPublicServices.includes(selected)) throw new Error('Choose a public workspace service');
  return workspaceServiceDomains(access, target, installation.id, placement, command, beforeWrite, sleep, waitForServiceDeployment, verifyServiceAddress);
}
