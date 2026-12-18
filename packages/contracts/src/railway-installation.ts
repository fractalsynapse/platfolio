import { railwayIsWorkspaceToken, railwayWorkspaceTokenHasScope } from './railway-workspace-token.ts';
import { reviewedPairingSettings } from './railway-installation-pairing.ts';
import { setTimeout as delay } from 'node:timers/promises';
import { identityBootstrapVerifier, installationDeploymentControlVariable, installationPublicServices, managedUpdateCredentialVariable } from './installation-provider.ts';
import { verifyWorkspaceRailwayHostnames, workspaceRailwayHostnames } from './railway-installation-addresses.ts';
import type { InstallationAuthorization, InstallationCheckpointObserver, InstallationDomainCommand, InstallationDomainTarget, InstallationEnvironment, InstallationLaunchInput, InstallationObserver, InstallationProvider, InstallationRecipePin, InstallationRecovery, InstallationTarget, InstallationMaintenance } from './installation-provider.ts';
import { exchangeRailwayCode, railwayAuthorization, railwayAuthorizedWorkspaces } from './railway-oauth.ts';
import { createRailwayEnvironment, createRailwayProject, listRailwayProjects, type RailwayProject } from './railway-project.ts';
import { customerInstallationNames, customerInstallationServices as services, installationReadiness as healthPaths, installationWorkerReadiness, spokeInstallationProfile, spokeRegistryBackendName, spokeRegistryPort } from './customer-installation-services.ts';
import { railwayTemplateDigest, readRailwayTemplate, type RailwayAccess, type RailwayTemplateConfig } from './railway-template.ts';
import { waitForInstallationDeployment, writeRailwayInstallation, type RailwayInstallationWriter } from './railway-installation-write.ts';
import { wipeRailwayProject } from './railway-removal.ts';
import { installationRegistryImage as registryImage, isSpokeSupportWorker, readInstallationRemovalInventory,
  readInstallationServices as readServices, retireInstallationSiteDatabaseReference } from './railway-installation-inventory.ts';
import { HttpRailwayTransport } from './railway-transport.ts';
import { workspaceServiceDomains } from './railway-installation-domains.ts';
import type { verifyRuntimeAddress } from './railway-workspace-address-change.ts';
import { planRailwayInstallation, reconcileRailwayInstallation } from './railway-installation-readiness.ts';
import { reconcileInstallation, type InstallationReconciler } from './installation-deployment.ts';
import { physicalServiceName } from './railway-provider.ts';
import { placeReviewedInstallationServices } from './railway-installation-additions.ts';
const scope = 'workspace:admin';
const registrationKey = 'PLATFOLIO_HUB_SIGN_IN_REGISTRATION';
const roles = Object.keys(services) as (keyof typeof services)[];
function installerServiceNames(config: RailwayTemplateConfig, environment: InstallationEnvironment) {
  const staging = customerInstallationNames('staging');
  const target = customerInstallationNames(environment);
  const names = new Map(roles.map((role) => [staging[role], { role: String(role), target: target[role] }]));
  const found = Object.values(config.services ?? {}).map(({ name }) => String(name));
  if (found.length > 100 || new Set(found).size !== found.length || [...names.keys()].some((name) => !found.includes(name))) {
    throw new Error('The installer does not contain the expected services');
  }
  for (const name of found) {
    if (names.has(name)) continue;
    const extra = /^(?<role>[a-z][a-z0-9-]{0,48})-staging$/.exec(name)?.groups?.role;
    if (!extra || roles.some((role) => role === extra)) throw new Error('The installer contains an invalid auxiliary service name');
    names.set(name, { role: extra, target: physicalServiceName(extra, environment) });
  }
  return names;
}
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
  templateId?: string;
  revision: string;
  installer?: RailwayTemplateConfig;
  verifyServiceAddress?: typeof verifyRuntimeAddress;
}
function forEnvironment(config: RailwayTemplateConfig, environment: InstallationEnvironment,
  input?: InstallationLaunchInput & Pick<InstallationTarget, 'identityAdministrator' | 'deploymentControl' | 'managedUpdateCredential'>,
  hubSignInRegistration?: string, hostnames?: Record<string, string>) {
  const names = installerServiceNames(config, environment);
  const services = Object.fromEntries(Object.entries(config.services ?? {}).map(([key, service]) => {
    const { role: logical } = names.get(String(service.name))!;
    const renamed = (value: unknown): unknown => {
      if (typeof value === 'string') {
        let placed = value;
        for (const [prior, { target }] of names) placed = placed.replaceAll(prior, target);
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
    if (logical === 'api') {
      delete variables[installationDeploymentControlVariable];
      delete variables[managedUpdateCredentialVariable];
      if (input?.deploymentControl === 'hub_managed' && input.managedUpdateCredential) {
        setTemplateValue(variables, managedUpdateCredentialVariable, input.managedUpdateCredential);
      }
      if (input?.deploymentControl) setTemplateValue(variables, installationDeploymentControlVariable, input.deploymentControl);
      if (hubSignInRegistration) setTemplateValue(variables, 'PLATFOLIO_HUB_SIGN_IN_REGISTRATION', hubSignInRegistration);
    }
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
    const names = installerServiceNames(config.installer, 'staging');
    const { services } = forEnvironment(config.installer, 'staging');
    return [...names].map(([name, { role: service }]) => {
      const image = Object.values(services).find((item) => item.name === name)!.source.image;
      const [repository, digest] = image.split('@') as [string, string];
      return { service, repository, digest };
    });
  } catch {
    return;
  }
}

/** Restore an older image inventory only when it reproduces the entire approved template. */
export function replayRailwayInstaller(config: RailwayInstallationConfig, pin: InstallationRecipePin) {
  if (pin.installer) {
    const replay = { ...config, installer: pin.installer, revision: pin.revision, templateDigest: pin.templateDigest };
    const inspected = inspectRailwayInstaller(replay);
    if (!inspected || inspected.length !== pin.images.length ||
        inspected.some((image) => !pin.images.some((item) => item.service === image.service &&
          item.repository === image.repository && item.digest === image.digest))) return;
    return replay;
  }
  if (!config.installer || !/^[a-f0-9]{40}$/.test(pin.revision) || !/^[a-f0-9]{64}$/.test(pin.templateDigest) ||
      railwayTemplateDigest(config.installer) !== config.templateDigest) return;
  if (!inspectRailwayInstaller(config)) return;
  const names = installerServiceNames(config.installer, 'staging');
  const pins = new Map(pin.images.map((image) => [image.service, image]));
  const sources = new Map([...names].flatMap(([name, { role }]) => {
    const pinned = pins.get(role);
    return pinned?.repository ? [[name, pinned] as const] : [];
  }));
  if (sources.size !== pin.images.length) return;
  const entries = Object.entries(config.installer.services ?? {}).filter(([, { name }]) => sources.has(String(name)));
  const installer = { ...config.installer, services: Object.fromEntries(entries.map(([id, service]) => {
    const pinned = sources.get(String(service.name))!;
    return [id, { ...service, source: { image: pinned.repository + '@' + pinned.digest } }];
  })) };
  const replay = { ...config, installer, revision: pin.revision, templateDigest: pin.templateDigest };
  return inspectRailwayInstaller(replay) ? replay : undefined;
}

export function railwayInstallationProvider(config: RailwayInstallationConfig, request: typeof fetch = fetch,
  transport = new HttpRailwayTransport({ fetch: request }) as RailwayAccess['transport'], sleep: (ms: number) => Promise<unknown> = delay, reconciler: InstallationReconciler = reconcileInstallation, write: RailwayInstallationWriter = writeRailwayInstallation): InstallationProvider {
  const bind = railwayInstallationAccess(config, request, transport, sleep, reconciler, write);
  return {
    id: 'railway', revision: config.revision,
    authorize() {
      const { state, verifier, url } = railwayAuthorization(config.clientId, config.callback, 'openid email profile ' + scope);
      return {
        state, url,
        async complete(callback) {
          if (callback.state !== state) throw new Error('Railway returned a different authorization state');
          const { access: token, expires } = await exchangeRailwayCode(request, config.clientId, config.callback, verifier, callback, scope);
          return bind(token, expires);
        },
      };
    },
    authorizeProject(target) {
      const projectScope = 'project:member';
      const { state, verifier, url } = railwayAuthorization(config.clientId, config.callback, 'openid email profile ' + projectScope);
      return { state, url, async complete(callback) {
        if (callback.state !== state) throw new Error('Railway returned a different authorization state');
        const { access: token, expires } = await exchangeRailwayCode(request, config.clientId, config.callback, verifier, callback, projectScope);
        const access: RailwayAccess = { transport, credential: { kind: 'workspace', token } };
        const { externalWorkspaces } = await transport.graphql<{
          externalWorkspaces: { id: string; projects: { id: string; name: string }[] }[];
        }>({ operation: 'authorizedInstallationProject', credential: access.credential,
          query: 'query { externalWorkspaces { id projects { id name } } }' });
        const workspace = externalWorkspaces?.[0];
        const selected = workspace?.projects?.[0];
        if (externalWorkspaces?.length !== 1 || workspace?.id !== target.workspaceId ||
            workspace.projects.length !== 1 || selected?.id !== target.projectId || selected.name !== target.name) {
          throw new Error('Authorize only the original Railway project');
        }
        const readProject = async () => {
          if (expires <= Date.now()) throw new Error('The Railway project grant expired');
          const { project } = await transport.graphql<{ project?: RailwayProject & {
            environments: { pageInfo: { hasNextPage: boolean } };
          } }>({ operation: 'installationProject', credential: access.credential,
            query: 'query ($id: String!) { project(id: $id) { id name workspaceId description environments(first: 100) { edges { node { id name } } pageInfo { hasNextPage } } } }',
            variables: { id: target.projectId } });
          if (project?.environments.pageInfo?.hasNextPage !== false) throw new Error('Could not verify the original Railway project');
          return project;
        };
        const environmentId = installationPlacement(target, await readProject()).placements.find(({ name }) => name === 'production')?.id;
        if (!environmentId) throw new Error('The original production environment is missing');
        const verify = async () => {
          const project = await readProject();
          if (!installationPlacement(target, project).placements.some(({ name, id }) => name === 'production' && id === environmentId)) {
            throw new Error('The original Railway environment changed');
          }
          return project;
        };
        return {
          expires, workspaces: [],
          project: { id: selected.id, name: selected.name, workspaceId: workspace.id, spokeId: target.id },
          async launch() { throw new Error('Project access is limited to updating the original workspace'); },
          async maintain(current, action, observe, beforeWrite) {
            if (action.action !== 'update' || action.environment !== 'production' ||
                current.id !== target.id || current.projectId !== target.projectId ||
                current.workspaceId !== target.workspaceId || current.name !== target.name) {
              throw new Error('Project access is limited to updating the original workspace');
            }
            await maintainInstallation(reconciler, write, access, config, current, action, observe,
              async () => { await verify(); await beforeWrite(); }, request, sleep, async () => [], verify);
          },
        };
      } };
    },
  };
}

/** Bind a Railway workspace credential independent of how the caller acquired it. */
export function railwayInstallationAccess(config: RailwayInstallationConfig, request: typeof fetch = fetch,
  transport = new HttpRailwayTransport({ fetch: request }) as RailwayAccess['transport'],
  sleep: (ms: number) => Promise<unknown> = delay, reconciler: InstallationReconciler = reconcileInstallation,
  write: RailwayInstallationWriter = writeRailwayInstallation) {
  const active = new Set<string>();
  return async (token: string, expires = Number.POSITIVE_INFINITY, workspaceId?: string): Promise<InstallationAuthorization> => {
    const readWorkspaces = async () => {
      if (workspaceId === undefined) return railwayAuthorizedWorkspaces(token, transport);
      return await railwayWorkspaceTokenHasScope(transport, token, workspaceId) && await railwayIsWorkspaceToken(transport, token)
        ? [{ id: workspaceId, name: workspaceId }] : [];
    };
    const workspaces = await readWorkspaces();
    const access: RailwayAccess = { transport, credential: { kind: 'workspace', token } };
    const authorized = (workspaceId: string) => expires > Date.now() && workspaces.some(({ id }) => id === workspaceId);
    async function launch(input: InstallationLaunchInput, observe: InstallationObserver | InstallationCheckpointObserver,
      recovery?: InstallationRecovery) {
      if (!authorized(input.workspaceId)) throw new Error('The workspace was not authorized');
      const key = JSON.stringify([input.workspaceId, input.name]);
      if (active.has(key)) throw new Error('A launch is already creating this project');
      active.add(key);
      try {
        await createInstallation(reconciler, write, access, config, input, observe, request, sleep, recovery);
      } finally {
        active.delete(key);
      }
    }
    function requireWorkspace({ workspaceId }: { workspaceId: string }) {
      if (!authorized(workspaceId)) throw new Error('The original workspace was not authorized');
    }
    return {
      expires, workspaces, launch, recover: launch,
      async inspectRemoval(target) {
        requireWorkspace(target);
        if (!(await readWorkspaces()).some(({ id }) => id === target.workspaceId)) {
          throw new Error('The original workspace was not authorized');
        }
        return readInstallationRemovalInventory(access, target);
      },
      async domains(target, action, beforeWrite) {
        requireWorkspace(target);
        return installationDomains(access, target, action, beforeWrite, sleep, config.verifyServiceAddress);
      },
      async maintain(target, action, observe, beforeWrite) {
        requireWorkspace(target);
        await maintainInstallation(reconciler, write, access, config, target, action, observe, beforeWrite, request, sleep, readWorkspaces);
      },
    };
  };
}

async function createInstallation(reconciler: InstallationReconciler, write: RailwayInstallationWriter, access: RailwayAccess, config: RailwayInstallationConfig, input: InstallationLaunchInput, observe: InstallationObserver | InstallationCheckpointObserver,
  request: typeof fetch, sleep: (ms: number) => Promise<unknown>, recovery?: InstallationRecovery) {
  await observe.step('Verify the pinned installer', 'WORKING');
  const installer = recovery?.recipe ? replayRailwayInstaller(config, recovery.recipe) : config;
  if (!installer) throw new Error('The approved installer cannot be reproduced');
  const { templateId, serializedConfig } = await pinnedInstaller(access, installer);
  const plans = await Promise.all(input.environments.filter((name) => !recovery?.verified.includes(name))
    .map(async (name) => {
      const hostnames = recovery?.teamSlug && workspaceRailwayHostnames(recovery.teamSlug, input.name, name);
      if (recovery?.teamSlug && !hostnames) throw new Error('Choose a shorter team or workspace name for the Railway addresses');
      const [owner, identityAdministrator] = await Promise.all([recovery?.firstSignIn?.(name), recovery?.identityAdministrator?.(name)]);
      const config = forEnvironment(serializedConfig, name,
        { ...input, ...owner, ...(identityAdministrator ? { identityAdministrator } : {}),
          ...(recovery?.deploymentControl ? { deploymentControl: recovery.deploymentControl } : {}),
          ...(recovery?.managedUpdateCredential ? { managedUpdateCredential: recovery.managedUpdateCredential } : {}) },
        recovery?.hubSignInRegistration?.(name), hostnames || undefined);
      const deployment = planRailwayInstallation(name, installer.revision, installer.templateDigest, Object.values(config.services));
      return { name, hostnames, config, deployment };
    }));
  // Railway authorizes the exact rename in the created project. Its global availability query is outside the installation grant.
  await observe.step('Verify the pinned installer', 'READY');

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
    if (recovery?.projectCreateSubmitted) {
      await observe.step('Check the previously submitted project creation', 'WORKING');
      throw new Error('The original project creation is still unconfirmed. Resume the saved launch to check provider state.');
    }
    await observe.step('Create the hosting project', 'WORKING');
    if (recovery?.beforeProjectCreate) await recovery.beforeProjectCreate();
    else await recovery?.beforeWrite();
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
  await observe.project(id);
  await observe.step('Verify the hosting project', 'READY');

  for (const plan of plans) {
    const submitted = recovery?.submitted.includes(plan.name) ?? false;
    const label = (submitted ? 'Check the earlier deployment of ' : 'Deploy and check ') + plan.name;
    await observe.step(label, 'WORKING');
    let placement = initial.find((row) => row.name === plan.name);
    if (submitted && !placement) throw new Error('Previously submitted environment is missing');
    if (!placement) {
      await recovery?.beforeWrite();
      placement = await createRailwayEnvironment(access, id, plan.name);
    }
    if (placement.name !== plan.name || !placement.id) throw new Error('The provider returned a different environment');
    const environmentId = placement.id;
    const origin = await reconcileRailwayInstallation(reconciler, access, { projectId: id, environmentId },
      plan.deployment, request, sleep, {
        verifySignIn: Boolean(plan.hostnames),
        ...(recovery?.recipe?.profileDigest ? { profileDigest: recovery.recipe.profileDigest } : {}),
        ...(recovery?.recipe?.releaseTag ? { releaseTag: recovery.recipe.releaseTag } : {}),
        ...(!submitted || plan.hostnames ? { async apply() {
          if (!submitted) {
            const enrollment = plan.name === 'production' ? recovery?.marketplaceEnrollment?.(id) : undefined;
            if (enrollment) {
              const worker = Object.values(plan.config.services).find(({ name }) => name === customerInstallationNames(plan.name).worker)!;
              setTemplateValue(worker.variables ??= {}, 'PLATFOLIO_MARKETPLACE_ENROLLMENT', enrollment);
            }
            await write(access, { projectId: id, environmentId, workspaceId },
              { kind: 'place', templateId, template: plan.config }, {
                async checkpointBeforePlacement() { await recovery?.beforeWrite(plan.name); }, sleep,
              });
            await observe.step('Deploy ' + plan.name + ' services', 'READY');
          }
          if (plan.hostnames && recovery) {
            await verifyWorkspaceRailwayHostnames(access, id, environmentId, plan.hostnames, () => recovery.beforeWrite(), sleep);
          }
        } } : {}),
      });
    recovery?.observeApiOrigin?.(plan.name, origin.api);
    await observe.environment(plan.name, origin.site);
    await observe.addresses?.(plan.name, origin);
    await observe.step(label, 'READY');
  }
}
async function pinnedInstaller(access: RailwayAccess, config: RailwayInstallationConfig) {
  const { id: templateId, serializedConfig: saved } = await readRailwayTemplate(access, config.templateCode);
  const serializedConfig = config.installer ?? saved;
  if (!templateId || (config.templateId && templateId !== config.templateId) ||
      !serializedConfig || railwayTemplateDigest(serializedConfig) !== config.templateDigest) {
    throw new Error('The published installer changed');
  }
  return { templateId, serializedConfig };
}

async function maintainInstallation(reconciler: InstallationReconciler, write: RailwayInstallationWriter, access: RailwayAccess, config: RailwayInstallationConfig, target: InstallationTarget,
  action: InstallationMaintenance, observe: InstallationCheckpointObserver, beforeWrite: () => Promise<void>,
  request: typeof fetch, sleep: (ms: number) => Promise<unknown>, readWorkspaces: () => Promise<InstallationAuthorization['workspaces']>,
  readProject?: () => Promise<RailwayProject>) {
  const projects = async () => {
    if (action.action === 'wipe' && action.inventoryDigest &&
      !(await readWorkspaces()).some(({ id }) => id === target.workspaceId)) {
      throw new Error('The original workspace was not authorized');
    }
    return listRailwayProjects(access, target.workspaceId);
  };
  const project = readProject ? await readProject() : (await projects()).find(({ id }) => id === target.projectId);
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
  const selectedConfig = action.recipe ? replayRailwayInstaller(config, action.recipe) : config;
  if (!selectedConfig) throw new Error('The approved installer cannot be reproduced');
  const retained = readProject && !action.addServices?.length ? selectedConfig.installer : undefined;
  const { serializedConfig, templateId } = retained && railwayTemplateDigest(retained) === selectedConfig.templateDigest
    ? { serializedConfig: retained, templateId: undefined } : await pinnedInstaller(access, selectedConfig);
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
  const scope = { projectId: verified.id, environmentId: placement.id, workspaceId: target.workspaceId };
  const approved = new Set((action.addServices ?? []).map((name) => physicalServiceName(name, action.environment)));
  const upgrade = new Set<string>([names.identity, names.api, names.worker, names.site]);
  if (Object.values(names).some((name) => approved.has(name))) throw new Error('Existing installation services require a separate review');
  const read = () => readServices(access, verified.id, placement.id);
  const current = await read();
  const required = desired.filter(({ name }) => !approved.has(name));
  if (new Set(current.map(({ serviceName }) => serviceName)).size !== current.length ||
      new Set(current.map(({ serviceId }) => serviceId)).size !== current.length ||
      required.some(({ name }) => !current.some(({ serviceName }) => serviceName === name)) ||
      current.some((entry) => !desired.some(({ name }) => entry.serviceName === name) &&
        !isSpokeSupportWorker(entry, action.environment, apiImage))) {
    throw new Error('The environment contains a different service layout');
  }
  const database = current.find(({ serviceName }) => serviceName === names.database);
  const databaseImage = database?.source?.image;
  if (!database || !databaseImage) throw new Error('Could not verify the existing installation database');
  for (const item of required) {
    const source = current.find(({ serviceName }) => serviceName === item.name)?.source?.image;
    if (!source || !/@sha256:[a-f0-9]{64}$/.test(source) ||
        (item.name !== names.database && !upgrade.has(item.name) && source !== item.source?.image)) {
      throw new Error('Database, secret storage, and registry changes require a separate upgrade procedure');
    }
  }
  if (approved.size && !templateId) throw new Error('The reviewed additions require the original installer template');
  const existing = approved.size && templateId ? await placeReviewedInstallationServices({ access, scope, templateId,
    template: plan, approved, submitted: action.additionsSubmitted === true, initial: current,
    checkpointAddition: action.checkpointAddition, beforeWrite, read, write, sleep }) : current;
  const core = existing.filter((entry) => !isSpokeSupportWorker(entry, action.environment, apiImage));
  if (core.length !== desired.length || desired.some(({ name }) => !core.some((row) => row.serviceName === name))) {
    throw new Error('The environment contains a different service layout');
  }
  const deployment = planRailwayInstallation(action.environment, selectedConfig.revision, selectedConfig.templateDigest, desired, {
    services: new Map(core.map(({ serviceName, serviceId }) => [serviceName, serviceId])),
    database: { serviceId: database.serviceId, image: databaseImage },
  });
  const independentPairing = reviewedPairingSettings(worker?.variables);
  const reviewedWorkerCommand = (worker?.deploy as { startCommand?: unknown } | undefined)?.startCommand;
  const releaseTag = (api?.variables?.PLATFOLIO_RELEASE_TAG as { defaultValue?: string } | undefined)?.defaultValue;
  const updates = [...upgrade].map((name) => {
    const current = core.find(({ serviceName }) => serviceName === name)!;
    const selected = desired.find((item) => item.name === name)!;
    const variables = {
      ...(name === names.worker ? independentPairing : {
        [spokeInstallationProfile.name]: spokeInstallationProfile.value,
      }),
      ...(name === names.identity ? identityAdminSettings(target.identityAdministrator) : {}),
      ...(name === names.site ? {
        ...(sessionsBehindApi ? { PLATFOLIO_INTERNAL_API_ORIGIN: privateApiOrigin } : {}),
      } : {}),
      ...(name === names.api ? {
        ...(releaseTag ? { PLATFOLIO_RELEASE_TAG: releaseTag } : {}),
        ...(target.deploymentControl ? { [installationDeploymentControlVariable]: target.deploymentControl } : {}),
        ...(target.deploymentControl === 'hub_managed' && target.managedUpdateCredential
          ? { [managedUpdateCredentialVariable]: target.managedUpdateCredential } : {}),
        ...(sessionsBehindApi ? { [sessionKeyName]: sessionKeyReference, HOST: '::' } : {}),
        ...(target.hubSignInRegistration ? { [registrationKey]: target.hubSignInRegistration } : {}),
        ...(typeof sharedServicesSetting === 'string' ? { PLATFOLIO_CROSS_SPOKE_SERVICES: sharedServicesSetting } : {}),
      } : {}),
      ...((name === names.api || name === names.worker) && typeof apiArtifactOrigin === 'string'
        ? { [artifactOriginKey]: apiArtifactOrigin } : {}),
    };
    const settings = name === names.worker && typeof reviewedWorkerCommand === 'string'
      ? { numReplicas: 1, startCommand: reviewedWorkerCommand } : undefined;
    return { name, id: current.serviceId, image: selected.source.image, variables, ...(settings ? { settings } : {}) };
  });
  const origin = await reconcileRailwayInstallation(reconciler, access, scope, deployment, request, sleep, {
    update: true,
    ...(action.recipe?.profileDigest ? { profileDigest: action.recipe.profileDigest } : {}),
    ...(action.recipe?.releaseTag ? { releaseTag: action.recipe.releaseTag } : {}),
    async apply() {
      await write(access, scope, { kind: 'update', services: updates }, {
        beforeWrite, sleep,
        progress: (name, state) => observe.step('Update ' + name, state),
        async afterService(name) {
          if (sessionsBehindApi && name === names.site) {
            const site = updates.find((entry) => entry.name === name)!;
            await retireInstallationSiteDatabaseReference(access, { ...scope, siteName: name,
              siteId: site.id, siteImage: site.image }, beforeWrite);
          }
        },
      });
    },
  });
  await observe.environment(action.environment, origin.site);
  await observe.addresses?.(action.environment, origin);
}

function waitForServiceDeployment(access: RailwayAccess, projectId: string, scope: { environmentId: string; serviceId: string },
  previous: string | undefined, image: string, sleep: (ms: number) => Promise<unknown>) {
  return waitForInstallationDeployment(() => readServices(access, projectId, scope.environmentId), scope.serviceId, previous, image, sleep);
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
