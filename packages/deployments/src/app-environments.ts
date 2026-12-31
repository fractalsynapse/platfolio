import { createHash, randomUUID } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import { databaseObservationReference } from '@platfolio/api-contract/database-observation';
import type { components } from '@platfolio/api-contract/product-types';
import type { CustomerHostingCommand, Store } from '@platfolio/contracts';
import { AppHostingMappingsSchema, OpenAppDestinationSchema, type AppEnvironmentDraft, type AppEnvironmentWriteResult } from '../../contracts/src/app-environment.ts';
import type { DependencyCapabilities } from './deployment-dependencies.ts';
import type { AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import { workloadObservedAt, type AvailabilityState } from '../../contracts/src/notification-inbox.ts';
import { reportableWorkerServices } from '../../contracts/src/worker-report-grant.ts';
import type { appDrafts, AppDraftScope } from './app-drafts.ts';
import type { DeploymentReview } from './deployment-reviews.ts';
import { workerProcessingEvidence } from './worker-processing.ts';
import { compileAcquiredPlan, compileHostingPlan, declaredHostingInput, readinessMappingIssue, sharedIdentityMappingIssue } from './hosting-plan.ts';
import { acquiredDeployment } from './acquired-release.ts';
import { withDiscoveredInputs } from './configuration-inputs.ts';
import { composeHostingBase, hostingOrigins, maintainerHosting, rebaseHostingMappings } from './maintainer-hosting.ts';
import { placementMappingIssue } from './compose-placement.ts';

type Environment = components['schemas']['Environment'];
type Mappings = components['schemas']['HostingMappings'];
type MappingView = components['schemas']['EnvironmentHostingMappings'];
type Definition = components['schemas']['AppDeploymentDefinition'];
type AppAddress = AppDraftScope & { appId: string };
type Address = AppAddress & { environment: string };
type HostingStore = Pick<Store, 'getTeamMember' | 'listAppEnvironments' | 'createAppEnvironment' | 'writeAppEnvironment' |
  'latestAppDeployment' | 'withAppDeploymentExecution' | 'latestAppHealthExecution' | 'readAppDeploymentEvidence' | 'findAppDraft' |
  'findAppDefinition' | 'readSpokeAcquisition' | 'notificationInbox' | 'workerProcessingReports'>;
export type CheckVolumes = (input: Extract<CustomerHostingCommand, { action: 'hosting-volume-check' }>['body']) => Promise<boolean>;
export type ListVolumes = (input: Extract<CustomerHostingCommand, { action: 'hosting-volume-choices' }>['body']) =>
  Promise<Array<Omit<components['schemas']['EligibleHostingVolume'], 'volume'>> | undefined>;
export type OpenAppAddress = (target: Address, service: string) => Promise<string | null | undefined>;
type CheckConnection = (scope: AppAddress, id: string) => Promise<boolean>;

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const nextRevision = () => '"' + randomUUID() + '"';

function managedDatabaseEvidence(record: AppDeploymentRecord, availability: AvailabilityState | undefined, now: number): Environment['evidence'] {
  const sample = availability?.deploymentId === record.id ? availability.databases : undefined;
  return (record.managedDatabases ?? []).map(({ name, kind, instanceId, observedAt: deployedAt }) => {
    const current = sample && sample.at >= deployedAt ? sample : undefined;
    const result = current?.results.find((entry) => entry.instanceId === instanceId)?.result;
    const observedAt = current && result ? current.at : deployedAt;
    const age = now - Date.parse(observedAt);
    return { source: 'provider', reference: databaseObservationReference(name, kind), observedAt,
      result: age < -5000 ? 'unknown' : result ?? 'verified',
      freshness: age > 180_000 ? 'stale' : age < -5000 || result === 'unknown' ? 'unknown' : 'current' };
  });
}

function describe(draft: AppEnvironmentDraft): Environment {
  return { name: draft.name, state: 'unconfigured', evidence: [],
    ...(draft.openAppDestination ? { openAppDestination: draft.openAppDestination } : {}),
    ...(draft.mappings.connectionId ? { hostingConnectionId: draft.mappings.connectionId } : {}) };
}

function mappingResponse(draft: AppEnvironmentDraft, issues: MappingView['issues'] = [], eligibleVolumes?: MappingView['eligibleVolumes'],
  managedDatabases?: MappingView['managedDatabases'], settingOrigins?: MappingView['settingOrigins']) {
  return { status: 200, etag: draft.revision,
    body: { revision: draft.revision, mappings: draft.mappings, issues, ...(eligibleVolumes ? { eligibleVolumes } : {}),
      ...(managedDatabases ? { managedDatabases } : {}), ...(settingOrigins ? { settingOrigins } : {}) } } as const;
}

function failure(result: Exclude<AppEnvironmentWriteResult, { status: 'saved' }>) {
  switch (result.status) {
    case 'missing': return { status: 404 } as const;
    case 'forbidden': return { status: 403 } as const;
    case 'limit': return { status: 422, reason: 'An app can have up to 100 environments.' } as const;
    case 'conflict': return { status: 409, reason: 'This environment or request key is already in use.' } as const;
    case 'stale': return { status: 412, reason: 'The Compose source or hosting settings changed. Reload before saving again.' } as const;
  }
}

function mappingIssue(source: Definition, mappings: AppEnvironmentDraft['mappings']): string | undefined {
  const dependencies = new Map(source.dependencies?.map(dependency => [dependency.id, dependency]));
  if (mappings.dependencies?.some(({ id, mode }) => !dependencies.get(id)?.modes.includes(mode))) {
    return 'Select a declared mode for a dependency in this definition.';
  }
  const dependencyInputs = new Set([...dependencies.values()].flatMap(({ inputs }) =>
    inputs.map(({ service, input }) => JSON.stringify([service, input]))));
  const detected = new Map(source.services.map((item) => [item.name, item]));
  const mapped = new Map(mappings.services.map((item) => [item.service, item]));
  if (mapped.size !== mappings.services.length) return 'Set one mapping per Compose service.';
  const identityIssue = sharedIdentityMappingIssue(mappings.services, source.services, source.sourceKind === 'acquisition');
  if (identityIssue) return identityIssue.message;
  for (const item of mappings.services) {
    const service = detected.get(item.service);
    if (!service) return 'Choose services named in the Compose definition.';
    const placementIssue = placementMappingIssue(item, mapped, source.sourceKind === 'acquisition');
    if (placementIssue) return placementIssue;
    const readinessIssue = readinessMappingIssue(item);
    if (readinessIssue) return readinessIssue;
    if (item.exposure === 'https' && (item.runtime !== 'container' || item.containerPort === undefined)) {
      return 'Select a container and a declared TCP container port for HTTPS exposure.';
    }
    if (item.containerPort !== undefined && !service.containerPorts.includes(item.containerPort)) {
      return 'Choose a declared TCP container port for the selected Compose service.';
    }
    const inputs = new Set<string>();
    for (const entry of item.inputs) {
      if (dependencyInputs.has(JSON.stringify([item.service, entry.input]))) {
        return 'Let the reviewed capability supply each dependency input.';
      }
      if (inputs.has(entry.input) || (source.sourceKind === 'acquisition'
        ? !service.inputs.includes(entry.input) : !declaredHostingInput(item, service.inputs, entry))) {
        return 'Map each input once using its name in the Compose service.';
      }
      inputs.add(entry.input);
      if (entry.source === 'resource') {
        const dependency = mapped.get(entry.service);
        if (entry.service === item.service || !dependency || dependency.runtime === 'container') {
          return 'Use outputs from a separately mapped managed service in this environment.';
        }
      }
    }
    if (item.buildTarget && item.imageSource?.kind && item.imageSource.kind !== 'build') return 'Choose a Dockerfile target only when building the image.';
    if (item.imageSource?.kind === 'build' && service.source !== 'build') return 'Choose a service with a Compose build context.';
    if (item.imageSource?.kind === 'compose_image' && !service.image) return 'Choose a service with a declared registry image.';
    const converted = new Set(item.bindMounts?.flatMap((mount) => mount.action === 'named_volume' ? [mount.volume] : []));
    const volumes = new Set<string>();
    for (const entry of item.volumes) {
      if (volumes.has(entry.volume) || !service.volumes.includes(entry.volume) && !converted.has(entry.volume)) {
        return 'Map each volume once using its name in the Compose service.';
      }
      volumes.add(entry.volume);
      if (entry.storage === 'existing' && item.runtime !== 'container') return 'Select an existing disk on a container mount. Managed databases use their own storage.';
    }
  }
}

export function appEnvironments(store: HostingStore, inspect: ReturnType<typeof appDrafts>['inspect'],
  hostingConnected: CheckConnection, checkVolumes?: CheckVolumes, listVolumes?: ListVolumes,
  activeWebAddress?: (address: Address) => Promise<string | undefined>, activeServiceAddress?: OpenAppAddress,
  dependencyCapabilities?: DependencyCapabilities) {
  async function readDraft(address: Address) {
    return (await store.listAppEnvironments(address.teamId, address.appId)).find(({ name }) => name === address.environment);
  }
  async function read(address: Address) {
    if ((await store.getTeamMember(address.teamId, address.personId)).ok) return readDraft(address);
  }

  async function recordedDeployment(address: Address, draft: AppEnvironmentDraft): Promise<Environment> {
    const result = describe(draft);
    const current = await store.latestAppDeployment(address);
    if (current?.action === 'remove') {
      const saved = await store.readAppDeploymentEvidence({ ...address, id: current.id });
      const plan = (saved?.review as DeploymentReview | undefined)?.plan;
      const href = plan?.review?.href;
      const fleet = Boolean(plan?.serverFabricPlacement);
      return { ...result, state: 'unconfigured', evidence: [{ source: current.removal || fleet ? 'provider' : 'platfolio', freshness: 'current',
        observedAt: current.updatedAt, result: 'verified', reference: fleet ? 'Server Fleet removal verified' : 'Environment removal verified',
        ...(href ? { link: { rel: 'environment-removal', href: new URL('/dashboard/operations/' + current.id, href).href } } : {}),
      }] };
    }
    if (!current?.observed?.length) return result;
    const [recorded, availability, endpoint] = await Promise.all([store.readAppDeploymentEvidence({ ...address, id: current.id }),
      store.notificationInbox.availability(address), current.action === 'stop_keep_data' ? undefined : store.latestAppHealthExecution(address, current.id)]);
    const review = recorded?.review as DeploymentReview | undefined;
    const applied = review?.plan.proposed;
    if (review?.kind !== 'deployment') return result;
    if (!applied) {
      const plan = review.providerPlan;
      const environment = plan?.environments.find(({ name }) => name === address.environment);
      const observed = current.observed;
      // A verified image in an uploaded Compose definition may predate release pins.
      // Expose the journal entry so a review can target this deployment precisely.
      if (current.action === 'stop_keep_data' || !current.projectId || plan?.provider !== 'railway' ||
          plan.instanceId !== address.appId || plan.teamId !== address.teamId || !environment ||
          environment.services.length !== observed.length || !environment.services.every(({ name, digest }) =>
            observed.some((service) => service.service === name && service.digest === digest))) return result;
      return { ...result, state: 'unknown', evidence: [{ source: 'provider', freshness: 'stale',
        observedAt: current.updatedAt, result: 'verified', reference: current.id }] };
    }
    const now = Date.now();
    const workloadAt = workloadObservedAt(availability);
    const age = workloadAt ? now - Date.parse(workloadAt) : Infinity;
    const fresh = availability?.deploymentId === current.id && age >= -5000 && age <= 180_000 ? availability : undefined;
    // A successful resume already has fresh provider and health evidence before the next availability poll.
    const resumeAge = now - Date.parse(current.updatedAt);
    const recentReadback = (current.action === 'resume' || review.providerPlan?.provider === 'server') &&
      resumeAge >= -5000 && resumeAge <= 180_000;
    const providerState = current.action === 'stop_keep_data' ? 'stopped'
      : !fresh ? recentReadback ? 'healthy' : 'unknown'
        : fresh.failedSamples === 0 ? 'healthy' : fresh.failedSamples >= 2 ? 'degraded' : 'unknown';
    const endpointAge = endpoint ? now - Date.parse(endpoint.observedAt) : Infinity;
    const endpointFresh = endpointAge >= -5000 && endpointAge <= 180_000;
    const failure = endpointFresh && endpoint?.result === 'failed';
    const endpointUnconfirmed = endpoint && (!endpointFresh || endpoint.result !== 'verified');
    const state = failure ? 'degraded' : providerState === 'healthy' && endpointUnconfirmed ? 'unknown' : providerState;
    const evidence: Environment['evidence'] = [
      { source: 'provider', freshness: recentReadback ? 'current' : 'stale', observedAt: current.updatedAt, result: 'verified', reference: current.id },
    ];
    if (fresh && workloadAt) evidence.push({ source: 'provider', freshness: 'current', observedAt: workloadAt,
      result: providerState === 'healthy' ? 'verified' : providerState === 'degraded' ? 'failed' : 'pending' });
    if (endpoint) {
      const result = endpoint.result === 'verified' || endpoint.result === 'failed' ? endpoint.result : 'unknown';
      evidence.push({ source: 'application', freshness: result === 'unknown' ? 'unknown'
        : endpointFresh ? 'current' : 'stale', observedAt: endpoint.observedAt,
      result, reference: 'Configured HTTPS readiness endpoints' });
    }
    if (state !== 'stopped') evidence.push(...managedDatabaseEvidence(current, availability, now));
    const { retainedPlacement, plan } = review;
    const environmentPlan = review.providerPlan?.environments.find(({ name }) => name === address.environment);
    const workers = new Set(state !== 'stopped' && environmentPlan ? reportableWorkerServices(environmentPlan) : []);
    const processing = workers.size
      ? (await workerProcessingEvidence(store, current, now)).filter(({ service }) => workers.has(service)) : undefined;
    if (retainedPlacement && plan.review && (current.action === 'resume' || state === 'stopped')) {
      const proof = { source: 'provider', freshness: recentReadback ? 'current' : 'stale', observedAt: current.updatedAt, result: 'verified' } as const;
      evidence.push({ ...proof, link: { rel: 'retained-lifecycle', href: plan.review.href },
        reference: state === 'stopped' ? 'Workloads stopped and storage retained' : 'Same storage and release verified after resume' });
      for (const volume of retainedPlacement.volumes) {
        const service = retainedPlacement.workloads.find(({ serviceId }) => serviceId === volume.serviceId);
        const mount = (service?.name ? service.name + ' · ' : '') + volume.mountPath;
        evidence.push({ ...proof, link: { rel: 'retained-volume', href: plan.review.href }, reference: mount.slice(0, 256) });
      }
    }
    const hostname = review.providerPlan?.provider === 'server' ? current.serverHostname : current.providerHostname;
    const renewableDependencies = state !== 'stopped' && current.state === 'succeeded' && review.providerPlan?.provider === 'railway'
      ? review.dependencyPlacements?.filter(({ renewable }) => renewable).map(({ id }) => id) : undefined;
    return { ...result, state, applied,
      ...(renewableDependencies?.length ? { renewableDependencies } : {}),
      ...(plan.targetConnection ? { hostingConnectionId: plan.targetConnection } : {}),
      ...(state !== 'stopped' && hostname ? { webUrl: 'https://' + hostname } : {}),
      ...(processing ? { workerProcessing: processing } : {}),
      evidence: evidence.slice(0, 100) };
  }

  async function connectionIssue(scope: AppAddress, id: string | undefined) {
    if (id && !await hostingConnected(scope, id)) return 'Select a verified hosting connection for this team.';
  }

  async function boundVolumePlacement(scope: Address, source: Definition, connectionId: Mappings['connectionId']) {
    const { teamId, appId, environment } = scope;
    if (environment !== 'production' && environment !== 'staging') return;
    const active = await store.latestAppDeployment(scope);
    if (!active?.observed?.length) return;
    const [app, evidence] = await Promise.all([store.findAppDraft(teamId, { id: appId }),
      store.readAppDeploymentEvidence({ ...scope, id: active.id })]);
    const applied = evidence?.review as DeploymentReview | undefined;
    const plan = applied?.providerPlan;
    const placement = plan?.environments.find(({ name }) => name === environment);
    if (!app || !applied?.providerTarget || (connectionId && connectionId !== applied.plan.targetConnection) || plan?.instanceId !== appId || plan.teamId !== teamId ||
      source.definitionDigest !== (app.compose?.digest ?? app.acquisition?.recipeDigest) || !placement) return;
    return { target: { id: app.id, name: app.slug, teamId, provider: plan.provider, workspaceId: applied.providerTarget },
      environment, volumes: placement.volumes ?? [] } as const;
  }

  async function volumeIssue(scope: Address, source: Definition, mappings: AppEnvironmentDraft['mappings']) {
    const selected = mappings.services.flatMap(({ service, volumes }) => volumes.flatMap((volume) =>
      volume.storage === 'existing' ? [{ service, volume: volume.volume, resourceId: volume.resourceId }] : []));
    if (!selected.length) return;
    const message = 'Select a disk already attached to this app, environment, service, and mount.';
    if (!checkVolumes || new Set(selected.map(({ resourceId }) => resourceId)).size !== selected.length) return message;
    const binding = await boundVolumePlacement(scope, source, mappings.connectionId);
    if (!binding) return message;
    const selections = selected.flatMap(({ service, volume, resourceId }) => {
      const declared = binding.volumes.find(({ name, service: owner }) => name === volume && owner === service);
      return declared ? [{ service, resourceId, mountPath: declared.mountPath }] : [];
    });
    if (selections.length !== selected.length || !await checkVolumes({ target: binding.target, environment: binding.environment, selections })) return message;
  }

  async function volumeChoices(address: Address, source: Definition, connectionId: Mappings['connectionId']) {
    if (!listVolumes) return;
    const binding = await boundVolumePlacement(address, source, connectionId);
    if (!binding) return;
    const declared = binding.volumes.filter(({ service, name }) =>
      source.services.some((entry) => entry.name === service && entry.volumes.includes(name)));
    if (!declared.length) return;
    if (declared.length > 100) return;
    const mounts = declared.map(({ service, mountPath }) => ({ service, mountPath }));
    const choices = await listVolumes({ target: binding.target, environment: binding.environment, mounts });
    return choices?.flatMap((choice) => {
      const matched = declared.find(({ service, mountPath }) => service === choice.service && mountPath === choice.mountPath);
      return matched ? [{ ...choice, volume: matched.name }] : [];
    });
  }

  async function write(address: AppAddress, input: Mappings | components['schemas']['EnvironmentCreate'], key: string,
    target?: { environment: string; revision: string }) {
    const member = await store.getTeamMember(address.teamId, address.personId);
    if (!member.ok) return { status: 404 } as const;
    if (member.value.role !== 'owner') return { status: 403 } as const;
    const source = await inspect(address, address.appId);
    if (!source) return { status: 404 } as const;
    const creating = 'name' in input;
    const name = creating ? input.name : target!.environment;
    if (creating && source.deploymentEnvironments && !source.deploymentEnvironments.some((environment) => environment === name)) {
      return { status: 422, reason: 'Choose an environment enabled by the acquired release.' } as const;
    }
    const app = source.hostingDefaults ? await store.findAppDefinition(address.teamId, address.appId, source.definitionDigest) : undefined;
    const defaults = maintainerHosting(app, name);
    const selected = AppHostingMappingsSchema.safeParse(creating ? { definitionDigest: source.definitionDigest, services: defaults?.services ?? [],
      ...(input.hostingConnectionId ? { connectionId: input.hostingConnectionId } : {}) } : input);
    if (!selected.success) return { status: 422, reason: 'Check the saved hosting settings and try again.' } as const;
    const mappings = selected.data;
    if (!creating && defaults) for (const mapping of mappings.services) {
      const original = defaults.services.find(({ service }) => service === mapping.service);
      if (mapping.healthPath === undefined && original?.healthPath && mapping.runtime === 'container' &&
          mapping.exposure === 'https' && mapping.containerPort) mapping.healthPath = original.healthPath;
    }
    if (!creating && source.definitionDigest !== mappings.definitionDigest) return failure({ status: 'stale' });
    const reason = mappingIssue(source, mappings) ?? await connectionIssue(address, mappings.connectionId) ??
      await volumeIssue({ ...address, environment: name }, source, mappings);
    if (reason) return { status: 422, reason } as const;
    // Key order in the HTTP body is insignificant. Array order is retained.
    const canonical = JSON.stringify([name, target?.revision, input], (_name, value) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value);
    const prior = target ? await readDraft({ ...address, environment: name }) : undefined;
    const draft = { ...prior, teamId: address.teamId, appId: address.appId, name, revision: nextRevision(), mappings };
    const recorded = { draft, actorId: address.personId, key: hash(key), requestHash: hash(canonical) };
    return target ? store.writeAppEnvironment({ ...recorded, previousRevision: target.revision })
      : store.createAppEnvironment(recorded);
  }

  async function browserView(address: Address, draft: AppEnvironmentDraft): Promise<Environment> {
    const result = await recordedDeployment(address, draft);
    const custom = result.webUrl && await activeWebAddress?.(address).catch(() => undefined);
    if (custom) result.webUrl = custom;
    if (!result.openAppDestination) return result.webUrl ? { ...result, openAppUrl: result.webUrl } : result;
    if (!result.applied || result.state === 'stopped') return result;
    const destination = result.openAppDestination;
    const origin = await activeServiceAddress?.(address, destination.service).catch(() => undefined);
    return origin ? { ...result, openAppUrl: new URL(destination.path, origin).href } : result;
  }

  return {
    async list(address: AppAddress, pagination: { limit?: number; cursor?: string }) {
      if (!await inspect(address, address.appId)) return;
      const environments = await store.listAppEnvironments(address.teamId, address.appId);
      const page = paginateById(environments.map((item) => ({ id: item.name, item })),
        pagination.limit ?? 30, pagination.cursor, [address.teamId, address.appId, address.personId]);
      return { ...page, items: await Promise.all(page.items.map(({ id: environment, item }) => recordedDeployment({ ...address, environment }, item))) };
    },
    async read(address: Address) {
      const draft = await read(address);
      return draft && browserView(address, draft);
    },
    async setOpenAppDestination(address: Address, input: components['schemas']['OpenAppDestinationWrite'], key: string) {
      const member = await store.getTeamMember(address.teamId, address.personId);
      if (!member.ok) return { status: 404 } as const;
      if (member.value.role !== 'owner') return { status: 403 } as const;
      const destination = OpenAppDestinationSchema.nullable().safeParse(input.destination);
      if (!destination.success) return { status: 422, reason: 'Enter a path on the selected public service, such as /docs.' } as const;
      const saved = await store.withAppDeploymentExecution(address.appId, async () => {
        const draft = await readDraft(address);
        if (!draft) return { status: 404 } as const;
        if (destination.data) {
          const current = await store.latestAppDeployment(address);
          if (!current?.observed?.length || current.action === 'stop_keep_data' || current.action === 'remove') {
            return { status: 422, reason: 'Choose a running public service in this environment.' } as const;
          }
          const origin = await activeServiceAddress?.(address, destination.data.service).catch(() => null);
          if (origin === null) return { status: 503, reason: 'The service address could not be checked. Try again shortly.' } as const;
          if (!origin) return { status: 422, reason: 'Choose a service with an active HTTPS address.' } as const;
        }
        const { openAppDestination: _previous, ...rest } = draft;
        const result = await store.writeAppEnvironment({
          draft: { ...rest, ...(destination.data ? { openAppDestination: destination.data } : {}) },
          change: 'open_app_destination', actorId: address.personId, previousRevision: draft.revision,
          key: hash(JSON.stringify(['open-app-destination', key])),
          requestHash: hash(JSON.stringify([address.appId, address.environment, destination.data])),
        });
        if (result.status === 'saved') return { status: 200, body: await browserView(address, result.draft) } as const;
        if (result.status === 'stale') return { status: 409, reason: 'Configuration changed. Reload and try again.' } as const;
        return failure(result);
      });
      return saved ?? { status: 409, reason: 'Wait for the current app operation and try again.' } as const;
    },
    async create(address: AppAddress, input: components['schemas']['EnvironmentCreate'], key: string) {
      const result = await write(address, input, key);
      if ('reason' in result || typeof result.status === 'number') return result;
      if (result.status !== 'saved') return failure(result);
      const location = '/api/v2/teams/' + address.teamId + '/apps/' + address.appId + '/environments/' + result.draft.name;
      return { status: 201, location, body: describe(result.draft) } as const;
    },
    async readMappings(address: Address) {
      const member = await store.getTeamMember(address.teamId, address.personId);
      if (!member.ok) return { status: 404 } as const;
      const draft = await readDraft(address);
      if (!draft) return { status: 404 } as const;
      const source = await inspect(address, address.appId);
      if (!source) return { status: 404 } as const;
      const savedDigest = draft.mappings.definitionDigest;
      const current = await store.findAppDefinition(address.teamId, address.appId, source.definitionDigest);
      const previous = savedDigest === source.definitionDigest ? current
        : await store.findAppDefinition(address.teamId, address.appId, savedDigest);
      const imported = maintainerHosting(current, address.environment);
      const base = imported ?? (previous?.compose?.hostingDefaults ? composeHostingBase(current, address.environment) : undefined);
      const revised = base && savedDigest !== source.definitionDigest ? rebaseHostingMappings(draft.mappings,
        composeHostingBase(previous, address.environment), base, source.definitionDigest) : undefined;
      const projected = revised ? { ...draft, mappings: revised.mappings } : draft;
      const mappingProblem = revised?.removed.length ? 'Review overrides for services removed from Compose: ' + revised.removed.join(', ')
        : source.definitionDigest !== projected.mappings.definitionDigest ? 'Review the mappings against the current Compose source.'
          : mappingIssue(source, projected.mappings);
      const reason = mappingProblem ?? await connectionIssue(address, projected.mappings.connectionId);
      const eligible = member.value.role === 'owner' && !reason ? await volumeChoices(address, source, projected.mappings.connectionId) : undefined;
      const effective = current?.compose && !reason ? withDiscoveredInputs(projected, current) : projected;
      const saved = current?.acquisition && await store.readSpokeAcquisition(address.teamId, current.acquisition.receiptId);
      const managedDatabases = !mappingProblem && current ? current.compose
        ? compileHostingPlan(current, effective, undefined, false, undefined, dependencyCapabilities).managedDatabases
        : saved ? compileAcquiredPlan(current, effective, acquiredDeployment(saved), undefined, dependencyCapabilities).managedDatabases : undefined : undefined;
      return mappingResponse(effective, reason ? [{ code: 'invalid_request', message: reason }] : [], eligible, managedDatabases,
        base && hostingOrigins(effective.mappings, base));
    },
    async saveMappings(address: Address, input: Mappings, key: string, revision: string) {
      const result = await write(address, input, key, { environment: address.environment, revision });
      if ('reason' in result || typeof result.status === 'number') return result;
      if (result.status !== 'saved') return failure(result);
      const app = await store.findAppDefinition(address.teamId, address.appId, result.draft.mappings.definitionDigest);
      const base = maintainerHosting(app, address.environment);
      return mappingResponse(result.draft, [], undefined, undefined, base && hostingOrigins(result.draft.mappings, base));
    },
  };
}
