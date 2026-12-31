import { currentFleetEnrollment, type FleetEnrollment } from './server-runner-discovery.ts';
import { readFleetPeer, verifiedFleetPeer } from './fleet-peer-trust.ts';
import { currentIngressBinding, fleetSupportsWorkspace, floatingGatewayMember, projectWorkspaceIngress, type FleetWorkspaceIngress } from './workspace-ingress.ts';
import { fleetAppHostname } from './app-recipe.ts';
import type { SharedFleetDownload } from './shared-fleet-installer.ts';
import { randomUUID } from 'node:crypto';
import type { ManagedServerRunners } from './managed-server-runners.ts';
import {
  claimFabricPlacement, listFabricPlacementOffers, openFabricPlacement, placementCapacityIsCurrent,
  projectFabricPlacement, recordFabricPlacement, type LiveFabricBinding, type ServerFabricPlacements, type WorkspaceFabricExecution,
} from './server-fabric-placement.ts';
import { runnerDigest, runnerDocumentDigest, type RunnerSchemas as Model } from './server-runner-wire.ts';

type Scope = Model['ServerRunnerIssuerScope'];
type Release = Model['SharedServerFleetRelease'];
type NativePackage = Model['ServerRunnerNativePackage'];
type Delegation = Model['SharedServerFleetDelegation'];
type Observation = Model['SharedServerFleetObservation'];
type ServerView = Model['SharedServerFleetServer'];
type Offer = Model['SharedServerFleetOfferInput'];
type RetainedPlan = Omit<Model['SharedServerFleetExecutionPlan'], 'placementId' | 'servicePlanDigest'> &
  { recipe?: Model['SharedServerFleetAppRecipe']; consumerApi?: string };
type Workload = { id: string; operationId: string; delegationId: string; consumer: Scope; digest: string; execution?: RetainedPlan };
type Assignment = Model['SharedServerFleetUpdateAssignment'];
type Review = Model['ServerFabricPlacementPlan'];
type RecordedRelease = { release: Release; appExecutionProfiles?: Model['IntegrationNativeDistributionEvidence']['appExecutionProfiles']; managedPostgres?: true; stagingCandidate?: true; native: Record<string, NativePackage>; workspaceFeatures?: Model['IntegrationNativeDistributionEvidence']['workspaceFeatures'] };
type Update = NonNullable<Observation['update']>;

export type SharedServerFleetJournal = {
  id: string;
  owner: Scope;
  revision: number;
  delegations: Record<string, Delegation>;
  workloads: Record<string, Workload>;
  workloadOperations?: Record<string, Workload>;
  placements: ServerFabricPlacements;
  observations: Record<string, Observation>;
  peerDirectory?: { fingerprint: string; revision: number };
  rollouts: Record<string, { id: string; generation: number; desired: RecordedRelease; assignments: Record<string, Assignment>;
    results: Record<string, Update>; retryGeneration?: Record<string, number>; serverSnapshot?: ServerView[];
    recoveryIngressRevision?: number }>;
  workspaceIngress?: FleetWorkspaceIngress;
  desiredRolloutId?: string;
  activationRevision?: number;
  downloads?: Record<string, SharedFleetDownload>;
  enrollment?: FleetEnrollment;
};

const stamp = (now: number) => new Date(now).toISOString();
const equals = (left: unknown, right: unknown) => runnerDocumentDigest(left) === runnerDocumentDigest(right);
const failure = {
  forbidden: { status: 403 }, missing: { status: 404 }, conflict: { status: 409 },
  stale: { status: 412 }, invalid: { status: 422 },
} as const;

export function newSharedServerFleet(owner: Scope): SharedServerFleetJournal {
  return { id: 'fleet-' + runnerDocumentDigest(owner).slice(7, 39), owner, revision: 1,
    delegations: {}, workloads: {}, placements: {}, observations: {}, rollouts: {} };
}

export function projectFleetServer(fleet: SharedServerFleetJournal, managed: ManagedServerRunners, runnerId: string, now: number):
  ServerView | undefined {
  const row = managed.runners[runnerId];
  if (!row?.receipt.bindingRevision) return;
  const observation = fleet.observations[runnerId];
  const current = observation?.bindingRevision === row.receipt.bindingRevision ? observation : undefined;
  const rollout = activeRollout(fleet);
  const update = rollout?.results[runnerId];
  const expired = !current || !placementCapacityIsCurrent(current.capacity, now) ||
    now - Date.parse(current.observedAt) >= 90_000 || now - Date.parse(current.proxy.observedAt) >= 90_000;
  let state: ServerView['state'] = 'checking';
  if (row.receipt.state === 'revoked') state = 'revoked';
  else if (current && expired || !current && row.receiptEvidenceAt && now - row.receiptEvidenceAt >= 90_000) state = 'offline';
  else if (update?.state === 'rolled_back' || update?.state === 'blocked') state = update.state;
  else if (update?.state === 'draining') state = 'draining';
  else if (update?.state === 'applying') state = 'upgrading';
  else if (rollout && current && !releaseMatches(rollout.desired, current)) state = 'queued';
  else if (current && !expired && rollout && row.receipt.state === 'ready' && current.proxy.state === 'verified') state = 'ready';

  const firstBlocker = update?.firstBlocker ?? current?.proxy.firstBlocker;
  return { id: runnerId, hostname: row.host.hostname, bindingRevision: row.receipt.bindingRevision, state,
    ...(current ? { observedAt: current.observedAt, capacity: current.capacity, observedRelease: current.installedRelease,
      observedArtifactDigest: current.artifactDigest, proxy: current.proxy } : {}),
    ...(firstBlocker ? { firstBlocker } : {}) };
}

function releaseMatches(desired: RecordedRelease, observation: Observation) {
  return equals(desired.release, observation.installedRelease) &&
    desired.release.proxyDigest === observation.proxy.imageDigest &&
    Object.values(desired.native).some(native => native.artifactDigest === observation.artifactDigest);
}

function activeRollout(fleet: SharedServerFleetJournal) {
  return fleet.desiredRolloutId ? fleet.rollouts[fleet.desiredRolloutId] : undefined;
}

function binding(fleet: SharedServerFleetJournal, managed: ManagedServerRunners, runnerId: string, now: number): LiveFabricBinding | undefined {
  const view = projectFleetServer(fleet, managed, runnerId, now);
  if (!view?.capacity || view.state === 'revoked') return;
  return { id: runnerId, revision: view.bindingRevision, fabricId: fleet.id, ready: view.state === 'ready', capacity: view.capacity };
}

function canUse(fleet: SharedServerFleetJournal, scope: Scope, delegationId: string) {
  if (delegationId === fleet.id) return equals(scope, fleet.owner);
  const delegation = fleet.delegations[delegationId];
  return delegation?.state === 'active' && equals(scope, delegation.consumer);
}

export function changeFleetDelegation(fleet: SharedServerFleetJournal, actor: Scope, change: Model['SharedServerFleetChange']) {
  if (change.expectedRevision !== fleet.revision) return failure.stale;
  if (change.action === 'offer_delegation' && change.consumer) {
    if (!equals(actor, fleet.owner) || equals(actor, change.consumer)) return failure.forbidden;
    if (Object.values(fleet.delegations).some(row => row.state !== 'revoked' && equals(row.consumer, change.consumer))) return failure.conflict;
    const row: Delegation = { id: randomUUID(), consumer: change.consumer, state: 'awaiting_acceptance', revision: 1 };
    fleet.delegations[row.id] = row;
    fleet.revision++;
    return { status: 201, body: row } as const;
  }
  if ((change.action !== 'accept_delegation' && change.action !== 'revoke_delegation') || !change.delegationId) return failure.invalid;
  const row = fleet.delegations[change.delegationId];
  if (!row) return failure.missing;
  if (change.action === 'accept_delegation') {
    if (!equals(row.consumer, actor)) return failure.forbidden;
    if (row.state !== 'awaiting_acceptance') return failure.conflict;
    row.state = 'active';
  } else {
    if (!equals(fleet.owner, actor)) return failure.forbidden;
    if (row.state === 'revoked') return failure.conflict;
    row.state = 'revoked';
  }
  row.revision++;
  fleet.revision++;
  return { status: 200, body: row } as const;
}

/** Called with the consumer's verified interactive review, inside the fleet owner's journal transaction. */
export function submitFleetOffer(fleet: SharedServerFleetJournal, scope: Scope, input: Offer, reviewed: Review, now: number, execution?: RetainedPlan, workspace?: WorkspaceFabricExecution) {
  if (!canUse(fleet, scope, input.delegationId)) return failure.forbidden;
  const recipe = execution?.recipe;
  const removing = input.successor?.action === 'remove';
  if (removing && (reviewed.subject.kind !== 'app_environment' || execution || workspace)) return failure.invalid;
  if (recipe && (!equals(recipe.scope, scope) || runnerDocumentDigest(recipe) !== input.servicePlanDigest ||
      reviewed.subject.kind !== 'app_environment' || recipe.appId !== reviewed.subject.appId ||
      recipe.environment !== reviewed.subject.environment || recipe.releaseId !== reviewed.subject.releaseId)) return failure.invalid;
  if (workspace && (scope.installationRole !== 'hub' || reviewed.subject.kind !== 'workspace' || !equals(scope, fleet.owner))) return failure.forbidden;
  const digest = runnerDocumentDigest([scope, input, reviewed, ...(execution ? [execution] : []), ...(workspace ? [workspace] : [])]);
  const previous = fleet.workloads[input.workloadId];
  if (previous && !equals(previous.consumer, scope)) return failure.missing;
  const existing = fleet.workloadOperations?.[input.operationId] ??
    (previous?.operationId === input.operationId ? previous : undefined);
  if (existing) return existing.id === input.workloadId && equals(existing.consumer, scope) && existing.digest === digest
    ? { status: 200, body: existing } as const : failure.conflict;

  const active = activeRollout(fleet)?.desired;
  const desired = active?.release;
  const profile = reviewed.appExecutionProfile;
  if (recipe?.managedPostgres && !active?.managedPostgres) return failure.invalid;
  if (recipe?.appIngressDomain && (!profile || recipe.appIngressDomain !== fleet.workspaceIngress?.workspaceDomain) ||
      profile && recipe?.services.some(service => service.privatePort) && !recipe.appIngressDomain ||
      Boolean(recipe?.privateRegistryServices?.length) !== Boolean(profile) ||
      profile && (!reviewed.consumerIntegrationDigest || !execution?.consumerApi || !active?.appExecutionProfiles?.includes(profile))) return failure.invalid;
  if (!desired || fleet.revision !== reviewed.fabricRevision || fleet.id !== reviewed.fabricId ||
      reviewed.servicePlanDigest !== input.servicePlanDigest || !equals(reviewed.resources, input.requirements) ||
      desired.bundleDigest !== reviewed.integrationDigest) return failure.stale;
  const current = previous && fleet.placements[previous.operationId];
  const emptyApp = current?.cancelled && current.released && !current.predecessor && !current.verified &&
    current.review.subject.kind === 'app_environment' && sameWorkload(current.review.subject, reviewed.subject) &&
    previous?.delegationId === input.delegationId;
  if (fleet.placements[input.operationId] || Boolean(previous && !emptyApp) !== Boolean(input.successor)) return failure.conflict;

  let predecessor: ServerFabricPlacements[string]['predecessor'];
  if (previous && input.successor) {
    const serving = current?.verified ? current : current?.predecessor && fleet.placements[current.predecessor.operationId];
    if (!current || !serving?.verified || serving.released || !serving.attempt ||
        !current.verified && projectFabricPlacement(current, now).state !== 'blocked' ||
        previous.delegationId !== input.delegationId || serving.planDigest !== input.successor.predecessorPlanDigest ||
        serving.attempt.assignment.placementId !== input.successor.placementId ||
        !sameWorkload(serving.review.subject, reviewed.subject)) return failure.stale;
    if (input.successor.action === 'rollback' && !Object.values(fleet.placements).some(row => row.verified &&
        row.attempt?.assignment.placementId === input.successor!.placementId && equals(row.pin, input.desiredPin) &&
        row.review.servicePlanDigest === input.servicePlanDigest)) return failure.invalid;
    if (removing && (fleet.observations[serving.attempt.assignment.runnerId]?.appRemoval !== true ||
        serving.review.servicePlanDigest !== input.servicePlanDigest ||
        !equals(serving.pin, input.desiredPin) || !equals(serving.review.subject, reviewed.subject) ||
        !equals(serving.review.resources, reviewed.resources) || !equals(serving.review.serviceNames, reviewed.serviceNames))) return failure.stale;
    const { placementId, runnerId, bindingRevision } = serving.attempt.assignment;
    if (!reviewed.candidates.some(row => row.runnerId === runnerId && row.bindingRevision === bindingRevision && row.state === 'eligible')) {
      return failure.stale;
    }
    predecessor = { operationId: serving.operationId, placementId, runnerId, bindingRevision, ...(removing ? { remove: true } : {}) };
  }
  if (!openFabricPlacement(fleet.placements, input.operationId, {
    scope, pin: input.desiredPin, planDigest: input.planDigest, review: reviewed, ...(predecessor ? { predecessor } : {}),
    ...(workspace ? { workspace } : {}),
  }, now)) return failure.invalid;
  const row = { id: input.workloadId, operationId: input.operationId, consumer: scope, delegationId: input.delegationId, digest,
    ...(execution ? { execution } : {}) };
  const history = fleet.workloadOperations ??= {};
  if (previous) history[previous.operationId] ??= previous;
  history[row.operationId] = row;
  fleet.workloads[row.id] = row;
  return { status: 201, body: row } as const;
}

function availableAppProfile(fleet: SharedServerFleetJournal, placement: ServerFabricPlacements[string], runnerId: string) {
  const { review, predecessor } = placement;
  const desired = activeRollout(fleet)?.desired;
  if (predecessor?.remove) return fleet.observations[runnerId]?.appRemoval === true &&
    desired?.release.bundleDigest === review.integrationDigest;
  const profile = review.appExecutionProfile;
  if (!profile) return true;
  return desired?.release.bundleDigest === review.integrationDigest && desired.appExecutionProfiles?.includes(profile) === true;
}

function sameWorkload(left: Review['subject'], right: Review['subject']) {
  return left.kind === 'workspace' ? right.kind === 'workspace' && left.name === right.name :
    right.kind === 'app_environment' && left.appId === right.appId && left.environment === right.environment;
}

function runnerUpdating(fleet: SharedServerFleetJournal, runnerId: string) {
  const state = activeRollout(fleet)?.results[runnerId]?.state;
  return state === 'draining' || state === 'applying';
}

export function listFleetOffers(fleet: SharedServerFleetJournal, managed: ManagedServerRunners, runnerId: string, now: number) {
  const runner = binding(fleet, managed, runnerId, now);
  if (!runner) return [];
  return Object.values(fleet.workloads).flatMap(row => {
    const placement = fleet.placements[row.operationId];
    if (!placement || placement.review.subject.kind === 'app_environment' && runnerUpdating(fleet, runnerId)) return [];
    const ingressReady = !placement.workspace?.installer.provenance ||
      fleetSupportsWorkspace(fleet, runnerId) && projectWorkspaceIngress(fleet, managed, now, false)?.state === 'ready';
    return listFabricPlacementOffers({ [row.operationId]: placement }, runner, now)
      .filter(offer => offer.mode === 'reconcile' || ingressReady && availableAppProfile(fleet, placement, runnerId) && canUse(fleet, row.consumer, row.delegationId));
  }).slice(0, 100);
}

export function claimFleetOffer(fleet: SharedServerFleetJournal, managed: ManagedServerRunners, runnerId: string,
  claim: Model['ServerFabricPlacementClaim'], requestKey: string, now: number) {
  const runner = binding(fleet, managed, runnerId, now);
  if (!runner) return failure.forbidden;
  const workload = Object.values(fleet.workloads).find(row => fleet.placements[row.operationId]?.offerId === claim.offerId);
  if (!workload) return failure.missing;
  const placement = fleet.placements[workload.operationId];
  if (placement?.review.subject.kind === 'app_environment' && runnerUpdating(fleet, runnerId)) return failure.stale;
  if (!placement?.attempt?.started) {
    if (!canUse(fleet, workload.consumer, workload.delegationId)) return failure.forbidden;
    if (placement && !availableAppProfile(fleet, placement, runnerId)) return failure.stale;
    if (placement?.workspace?.installer.provenance &&
        (!fleetSupportsWorkspace(fleet, runnerId) || projectWorkspaceIngress(fleet, managed, now, false)?.state !== 'ready')) return failure.stale;
  }
  // Include historical running reservations until their volumes and placements are adopted.
  const reservations = Object.fromEntries([...Object.entries(managed.placements).map(([id, row]) => ['retained:' + id, row] as const),
    ...Object.entries(fleet.placements)]);
  return claimFabricPlacement(reservations, runner, claim, requestKey, now);
}

export function readFleetExecutionPlan(fleet: SharedServerFleetJournal, managed: ManagedServerRunners, runnerId: string,
  placementId: string, lease: Model['ServerFabricAssignment'], now: number) {
  const runner = managed.runners[runnerId];
  const record = fleet.placements[lease.operationId];
  const attempt = record?.attempt;
  if (!runner || runner.receipt.state === 'revoked' || lease.runnerId !== runnerId || lease.bindingRevision !== runner.receipt.bindingRevision) {
    return failure.forbidden;
  }
  if (!attempt || !attempt.started || record.cancelled || record.verified || lease.placementId !== placementId ||
      Date.parse(lease.expiresAt) <= now || !equals(attempt.assignment, lease)) return failure.stale;
  const workload = Object.values(fleet.workloads).find(row => row.operationId === lease.operationId);
  if (!workload?.execution) return failure.missing;
  if (!canUse(fleet, workload.consumer, workload.delegationId)) return failure.forbidden;
  const { plan, scopedInputRefs, recipe } = workload.execution;
  return { status: 200, body: { plan, scopedInputRefs, placementId,
    ...(recipe?.privateRegistryServices?.length ? { privateRegistryServices: recipe.privateRegistryServices } : {}),
    servicePlanDigest: record.review.servicePlanDigest } satisfies Model['SharedServerFleetExecutionPlan'] } as const;
}

export function readFleetRecipe(fleet: SharedServerFleetJournal, managed: ManagedServerRunners, runnerId: string,
  placementId: string, lease: Model['ServerFabricAssignment'], now: number) {
  const authorized = readFleetExecutionPlan(fleet, managed, runnerId, placementId, lease, now);
  if (!('body' in authorized)) return authorized;
  const recipe = fleet.workloadOperations?.[lease.operationId]?.execution?.recipe;
  if (!recipe || runnerDocumentDigest(recipe) !== authorized.body.servicePlanDigest) return failure.stale;
  return { status: 200, body: { operationId: lease.operationId, placementId, servicePlanDigest: authorized.body.servicePlanDigest,
    recipe } satisfies Model['SharedServerFleetRecipe'] } as const;
}

export function readFleetWorkload(fleet: SharedServerFleetJournal, scope: Scope, workloadId: string, now: number, managed?: ManagedServerRunners):
  Model['SharedServerFleetWorkload'] | undefined {
  const row = fleet.workloads[workloadId];
  if (!row || !equals(row.consumer, scope)) return;
  const record = fleet.placements[row.operationId];
  if (!record) return;
  const placement = projectFabricPlacement(record, now);
  const attempt = record.attempt;
  const assignment = attempt?.assignment;
  const runner = assignment && managed?.runners[assignment.runnerId];
  const recipe = row.execution?.recipe;
  const domain = recipe?.appIngressDomain ?? runner?.target.workspaceDomain;
  const routes: Model['SharedServerFleetRoute'][] = record.verified && !record.released && domain && recipe?.services.some(service => service.privatePort)
    ? [{ origin: 'https://' + fleetAppHostname(scope, recipe.appId, recipe.environment, domain),
      revision: fleet.peerDirectory?.revision ?? fleet.revision, https: 'verified', dns: 'pending' }] : [];
  const active = placement.state === 'started' && assignment?.mode === 'execute' &&
    runner?.receipt.bindingRevision === assignment.bindingRevision && runner?.receipt.state !== 'revoked' &&
    canUse(fleet, scope, row.delegationId);
  return { id: row.id, operationId: row.operationId, placement, routes,
    ...(record.verified ? { verifiedServicePlanDigest: record.review.servicePlanDigest } : {}),
    ...(record.verified && record.released && record.predecessor?.remove ? { removed: true } : {}),
    ...(active && !record.predecessor?.remove ? { inputLease: { assignmentId: assignment.id, runnerId: assignment.runnerId, bindingRevision: assignment.bindingRevision,
      servicePlanDigest: assignment.servicePlanDigest, expiresAt: assignment.expiresAt } } : {}) };
}

export function delegatedFleetCapacity(fleet: SharedServerFleetJournal, managed: ManagedServerRunners, delegate: Delegation, now: number, removal = false):
  Model['DelegatedServerFleetCapacity'] | undefined {
  const inventory = fleetInventory(fleet, managed, delegate.consumer, now);
  if (inventory?.mode !== 'delegated' || !inventory.desiredRelease || delegate.state !== 'active') return;
  const admitted = activeRollout(fleet)?.desired;
  const appExecutionProfiles = admitted?.appExecutionProfiles;
  return { fleetId: fleet.id, fleetRevision: fleet.revision, delegationRevision: delegate.revision,
    desiredRelease: inventory.desiredRelease,
    ...(appExecutionProfiles ? { appExecutionProfiles } : {}),
    ...(admitted?.managedPostgres ? { managedPostgres: admitted.managedPostgres } : {}),
    ...(removal ? { appRemoval: true as const } : {}),
    ...(inventory.workspaceIngress?.state === 'ready' ? { appIngressDomain: inventory.workspaceIngress.workspaceDomain } : {}),
    candidates: inventory.servers.filter(server => !removal || fleet.observations[server.id]?.appRemoval === true)
      .slice(0, 100).map(server => ({
      runnerId: server.id, bindingRevision: server.bindingRevision, state: 'eligible',
      ...(server.capacity ? { capacity: server.capacity } : {}),
    })) };
}

/** Desired release metadata comes from the admitted artifact, not the submitted request. */
export function activateFleetRelease(fleet: SharedServerFleetJournal, desired: RecordedRelease, expectedRevision: number) {
  if (activeRollout(fleet) && equals(activeRollout(fleet)!.desired, desired)) return activeRollout(fleet);
  if (expectedRevision !== fleet.revision || Object.keys(desired.native).length !== 4 ||
      Object.entries(desired.native).some(([platform, pkg]) => pkg.platform !== platform ||
        pkg.integrationReleaseId !== desired.release.integrationReleaseId || pkg.bundleDigest !== desired.release.bundleDigest ||
        pkg.descriptorDigest !== desired.release.nativeDescriptorDigest || pkg.protocol !== desired.release.protocol)) return;
  const rollout = { id: randomUUID(), generation: ++fleet.revision, desired, assignments: {}, results: {} };
  fleet.rollouts[rollout.id] = rollout;
  fleet.desiredRolloutId = rollout.id;
  return rollout;
}

function gatewayUpdateEligibility(fleet: SharedServerFleetJournal, managed: ManagedServerRunners,
  rollout: NonNullable<ReturnType<typeof activeRollout>>, runnerId: string, now: number) {
  const ingress = fleet.workspaceIngress;
  const gateways = ingress?.floating?.members;
  if (!ingress || !gateways?.some(member => member.runnerId === runnerId)) return {};
  const active = projectWorkspaceIngress(fleet, managed, now, true)?.failover?.activeRunnerId;
  const hasWorkloads = [managed.placements, fleet.placements].some(placements =>
    Object.values(placements).some(placement =>
      !placement.released && !placement.cancelled && (placement.verified || placement.attempt?.started)));
  const hasVerifiedIngress = ingress.lastVerifiedAt !== undefined || Object.values(managed.rollouts).some(previous =>
    previous.targets.some(({ target, state }) => target.workspaceIngressRevision !== undefined && state === 'ready'));
  // Carry the initial recovery through its first verified gateway without restarting that gateway.
  const recovering = !hasWorkloads && (rollout.recoveryIngressRevision === ingress.revision ||
    !hasVerifiedIngress && active === undefined);
  if (!recovering && !active) return;
  const waitForStandbys = active !== undefined && (recovering || gateways.some(member => {
    if (member.runnerId === active) return false;
    const other = fleet.observations[member.runnerId];
    return !other || !releaseMatches(rollout.desired, other);
  }));
  if (waitForStandbys && active === runnerId) return;
  const peersReady = gateways.filter(member => member.runnerId !== runnerId).every(member => {
    const other = fleet.observations[member.runnerId];
    const peerIngress = other?.proxy.workspaceIngress;
    const progress = rollout.results[member.runnerId]?.state;
    const assignment = rollout.assignments[member.runnerId];
    return other && other.bindingRevision === member.bindingRevision && currentObservation(other, now) &&
      (recovering ? other.proxy.state === 'verified' && managed.runners[member.runnerId]?.receipt.state === 'ready' :
        peerIngress?.revision === ingress.revision && peerIngress.https === 'verified') && progress !== 'applying' &&
      (!assignment || Date.parse(assignment.expiresAt) <= now ||
        waitForStandbys && active === member.runnerId ||
        progress === 'verified' || progress === 'rolled_back' || progress === 'blocked');
  });
  if (peersReady) return recovering ? { recoveryIngressRevision: ingress.revision } : {};
}

export function issueFleetUpdate(fleet: SharedServerFleetJournal, managed: ManagedServerRunners, runnerId: string, now: number) {
  const rollout = activeRollout(fleet);
  const row = managed.runners[runnerId];
  const observed = fleet.observations[runnerId];
  if (!rollout || !row?.receipt.bindingRevision || row.receipt.state === 'revoked' ||
      !observed || observed.bindingRevision !== row.receipt.bindingRevision || releaseMatches(rollout.desired, observed)) return;
  const result = rollout.results[runnerId];
  if (rollout.desired.stagingCandidate && result?.state !== 'applying' &&
      Object.entries(rollout.results).some(([id, update]) => id !== runnerId &&
        (update.state === 'blocked' || update.state === 'rolled_back'))) return;
  if (result?.state === 'blocked' || result?.state === 'rolled_back') return;
  const eligibility = result?.state === 'applying' ? {} : gatewayUpdateEligibility(fleet, managed, rollout, runnerId, now);
  if (!eligibility) return;
  const generation = rollout.retryGeneration?.[runnerId] ?? rollout.generation;
  const previous = rollout.assignments[runnerId];
  if (previous?.generation === generation && previous.bindingRevision === row.receipt.bindingRevision && Date.parse(previous.expiresAt) > now) return previous;
  const nativePackage = rollout.desired.native[row.target.package.platform];
  if (!nativePackage) return;
  if (previous?.generation === generation && previous.bindingRevision === row.receipt.bindingRevision) {
    previous.expiresAt = stamp(now + 15 * 60_000);
    return previous;
  }
  const assignment: Assignment = { id: randomUUID(), fleetId: fleet.id, runnerId, bindingRevision: row.receipt.bindingRevision,
    generation, desiredRelease: rollout.desired.release, nativePackage,
    previousArtifactDigest: observed.artifactDigest, expiresAt: stamp(now + 15 * 60_000) };
  if (eligibility.recoveryIngressRevision !== undefined) rollout.recoveryIngressRevision = eligibility.recoveryIngressRevision;
  rollout.assignments[runnerId] = assignment;
  delete rollout.results[runnerId];
  return assignment;
}

/** Resolve the exact reviewed package for the runner's current native update. */
export function fleetUpdateArtifact(fleet: SharedServerFleetJournal, managed: ManagedServerRunners, runnerId: string,
  assignmentId: string, digest: string, now: number) {
  const rollout = activeRollout(fleet);
  const runner = managed.runners[runnerId];
  const assignment = rollout?.assignments[runnerId];
  if (!rollout || !runner || runner.receipt.state === 'revoked' || !assignment ||
      assignment.id !== assignmentId || assignment.fleetId !== fleet.id || assignment.runnerId !== runnerId ||
      assignment.bindingRevision !== runner.receipt.bindingRevision ||
      assignment.generation !== (rollout.retryGeneration?.[runnerId] ?? rollout.generation)) return;
  const result = rollout.results[runnerId]?.state;
  const observed = fleet.observations[runnerId];
  // Package reads use the issued grant. A peer heartbeat or change in VIP
  // ownership can change scheduling between the two reads without changing
  // the grant. Applying still checks the current gateway safety conditions.
  if (!(result === 'applying' || Date.parse(assignment.expiresAt) > now) ||
      (result !== undefined && result !== 'draining' && result !== 'applying') ||
      observed?.bindingRevision !== assignment.bindingRevision || observed.artifactDigest !== assignment.previousArtifactDigest) return;
  const platform = runner.target.package.platform;
  const native = rollout.desired.native[platform];
  if (!native || !equals(native, assignment.nativePackage)) return;
  if (digest === native.artifactDigest) return native;
  if (digest !== assignment.previousArtifactDigest) return;
  const previous = Object.values(fleet.rollouts).find(record => equals(record.desired.release, observed.installedRelease));
  const previousNative = previous?.desired.native[platform];
  if (previousNative?.artifactDigest === digest) return previousNative;
}

function currentObservation(input: Observation, now: number) {
  return [input.observedAt, input.proxy.observedAt].every(time => {
    const age = now - Date.parse(time);
    return age >= -5000 && age < 90_000;
  }) && placementCapacityIsCurrent(input.capacity, now);
}

export function observeFleetRunner(fleet: SharedServerFleetJournal, managed: ManagedServerRunners, runnerId: string,
  input: Observation, independentlyVerified: boolean, now: number) {
  const row = managed.runners[runnerId];
  if (!row?.receipt.bindingRevision || row.receipt.state === 'revoked') return failure.forbidden;
  if (row.receipt.bindingRevision !== input.bindingRevision || !currentObservation(input, now)) return failure.stale;
  const previous = fleet.observations[runnerId];
  if (previous && Date.parse(input.observedAt) < Date.parse(previous.observedAt)) return failure.stale;

  if (input.peer && !verifiedFleetPeer(input.peer, { runnerId, bindingRevision: input.bindingRevision,
    privateAddress: row.target.privateAddress }, now)) return failure.invalid;
  if (input.ingressNetwork && input.ingressNetwork.address !== row.target.privateAddress) return failure.invalid;
  if (input.proxy.workspaceIngress?.floating?.state === 'active' &&
      (!input.proxy.workspaceIngress.floating.ownershipEpoch || !input.proxy.workspaceIngress.floating.leafDigest)) return failure.invalid;

  const rollout = activeRollout(fleet);
  const desired = rollout?.desired;
  if (!desired || ![desired, ...Object.values(fleet.rollouts).map(row => row.desired)].some(candidate =>
    equals(candidate.release, input.installedRelease) && Object.values(candidate.native).some(native => native.artifactDigest === input.artifactDigest))) {
    return failure.invalid;
  }
  const update = input.update;
  if (update) {
    const assignment = rollout?.assignments[runnerId];
    const result = rollout?.results[runnerId];
    if (!assignment || assignment.id !== update.assignmentId || assignment.generation !== update.generation ||
        assignment.bindingRevision !== input.bindingRevision) return failure.stale;
    // A runner can finish or restore an already acknowledged package write with the issuer offline.
    const terminal = update.state === 'verified' || update.state === 'rolled_back' || update.state === 'blocked';
    const replay = result && equals(result, update);
    if ((!terminal || result?.state !== 'applying') && !replay && Date.parse(assignment.expiresAt) <= now) return failure.stale;
    if (!replay && update.sequence !== (result?.sequence ?? 0) + 1) return failure.stale;
    if (update.state === 'verified' && (!releaseMatches(desired, input) || input.proxy.state !== 'verified') ||
        update.state === 'rolled_back' && input.artifactDigest !== assignment.previousArtifactDigest) return failure.invalid;
    const permitted = result?.state === 'draining' ? ['draining', 'applying', 'blocked'] :
      result?.state === 'applying' ? ['verified', 'rolled_back', 'blocked'] :
        result ? [] : ['draining', 'blocked'];
    if (!replay && !permitted.includes(update.state)) return failure.conflict;
    if (!replay && update.state === 'applying' && rollout?.desired.stagingCandidate &&
        Object.entries(rollout.results).some(([id, status]) => id !== runnerId &&
          (status.state === 'blocked' || status.state === 'rolled_back'))) return failure.conflict;
    if (!replay && update.state === 'applying' && !gatewayUpdateEligibility(fleet, managed, rollout!, runnerId, now)) return failure.conflict;
    if (!replay && update.state === 'applying') {
      // Draining fences app claims. An expired app lease cannot authorize a write during the update.
      const unsettled = (placement: ServerFabricPlacements[string]) =>
        !placement.verified && !placement.cancelled && placement.attempt?.assignment.runnerId === runnerId && placement.attempt.started;
      if (Object.values(managed.placements).some(unsettled) || Object.values(fleet.placements).some(placement =>
        unsettled(placement) && (placement.review.subject.kind !== 'app_environment' ||
          Date.parse(placement.attempt!.assignment.expiresAt) > now))) return failure.conflict;
    }
  }

  let deployment: { progress: Model['ServerFabricPlacementProgress']; assignment?: Model['ServerFabricAssignment'] } | undefined;
  if (input.deployment) {
    const event = input.deployment;
    const placement = Object.values(fleet.placements).find(row => row.attempt?.assignment.id === event.assignmentId);
    const workload = placement && Object.values(fleet.workloads).find(row => row.operationId === placement.operationId);
    if (!placement || !workload) return failure.missing;
    const runner = binding(fleet, managed, runnerId, now);
    if (!runner || event.state === 'started' && !canUse(fleet, workload.consumer, workload.delegationId)) return failure.forbidden;
    const placed = recordFabricPlacement(fleet.placements, runner, event, independentlyVerified, now);
    if (!('body' in placed)) return placed;
    deployment = placed.body;
  }

  const peer = input.peer ?? previous?.peer;
  const ingressNetwork = input.ingressNetwork ?? (previous?.bindingRevision === input.bindingRevision ? previous.ingressNetwork : undefined);
  fleet.observations[runnerId] = { ...input, ...(ingressNetwork ? { ingressNetwork } : {}),
    ...(peer?.bindingRevision === input.bindingRevision ? { peer } : {}) };
  if (rollout && update) rollout.results[runnerId] = update;
  const ingress = fleet.workspaceIngress?.floating ? fleet.workspaceIngress : currentIngressBinding(managed, runnerId);
  const verifiedIngress = ingress?.floating ? projectWorkspaceIngress(fleet, managed, now, true) : undefined;
  if (ingress && (verifiedIngress?.state === 'ready' && verifiedIngress.failover?.activeRunnerId === runnerId ||
      !ingress.floating && ingress.revision === input.proxy.workspaceIngress?.revision && input.proxy.state === 'verified' &&
      input.proxy.workspaceIngress?.dns === 'verified' && input.proxy.workspaceIngress.https === 'verified')) {
    if (ingress.floating) ingress.lastVerifiedAt = now;
    const tlsRollout = managed.rollouts[ingress.rolloutId];
    const target = tlsRollout?.targets.find(row => row.target.targetId === ingress.target.targetId);
    if (tlsRollout && target?.state === 'checking') {
      target.state = 'ready';
      target.completedAt = stamp(now);
      tlsRollout.state = 'succeeded';
    }
  }
  return { status: 200, body: { acceptedAt: stamp(now), fleetRevision: fleet.revision,
    ...(deployment ? { deployment } : {}), ...(update ? { update: projectFleetServer(fleet, managed, runnerId, now)! } : {}) } } as const;
}

/** Scope the signed directory to current, approved runner bindings. */
export function fleetPeerConfiguration(fleet: SharedServerFleetJournal, managed: ManagedServerRunners, runnerId: string, now: number):
  Model['SharedServerFleetRouteConfiguration'] | undefined {
  const recipient = managed.runners[runnerId];
  if (!recipient?.receipt.bindingRevision) return;
  const currentPeer = fleet.observations[runnerId]?.peer;
  const checking = recipient.receipt.state === 'checking' && currentPeer?.bindingRevision === recipient.receipt.bindingRevision;
  if (recipient.receipt.state !== 'ready' && !checking) return;
  const placements = Object.values(fleet.placements).filter(({ cancelled, released }) => !cancelled && !released);
  const servingRunners = new Set(placements.flatMap(({ verified, attempt }) => {
    const lease = attempt?.assignment;
    return verified && lease && managed.runners[lease.runnerId]?.receipt.bindingRevision === lease.bindingRevision
      ? [lease.runnerId] : [];
  }));
  // Existing workloads and reviewed quorum members retain peer trust while
  // the approved binding checks readiness after a runner restart.
  const quorumMembers = fleet.workspaceIngress?.floating?.members;
  const approvedPeers = Object.values(fleet.observations).flatMap(({ peer }) => {
    const row = peer && managed.runners[peer.runnerId];
    if (!peer || !row?.receipt.bindingRevision) return [];
    const retainedPeerChecking = row.receipt.state === 'checking' && (servingRunners.has(peer.runnerId) || quorumMembers?.some(member =>
      member.runnerId === peer.runnerId && member.bindingRevision === row.receipt.bindingRevision));
    return (row.receipt.state === 'ready' || retainedPeerChecking) &&
      verifiedFleetPeer(peer, { runnerId: row.receipt.runnerId, bindingRevision: row.receipt.bindingRevision,
        privateAddress: row.target.privateAddress }, now) ? [peer] : [];
  });
  const endpoints = new Map(approvedPeers.map(peer => [peer.runnerId, peer]));
  const ingress = fleetSupportsWorkspace(fleet, runnerId) ? fleet.workspaceIngress : undefined;
  const floating = ingress?.floating;
  const gateway = floating ? Boolean(floatingGatewayMember(fleet, managed, runnerId, checking)) : ingress?.gatewayId === runnerId;
  const routeIngress = ingress && { revision: ingress.revision, workspaceDomain: ingress.workspaceDomain,
    role: gateway ? 'gateway' as const : 'backend' as const, ...(gateway && floating ? { floating } : {}) };
  const routes = placements.flatMap(placement => {
    const lease = placement.attempt?.assignment;
    if (!lease) return [];
    const host = managed.runners[lease.runnerId];
    const provisional = host?.receipt.state === 'ready' && placement.attempt?.backendReady && Date.parse(lease.expiresAt) > now;
    if (!host || (!placement.verified && !provisional)) return [];
    const peer = endpoints.get(lease.runnerId);
    const endpoint = peer && readFleetPeer(peer, now);
    if (!peer || !endpoint || lease.bindingRevision !== peer.bindingRevision) return [];
    const recipe = fleet.workloadOperations?.[lease.operationId]?.execution?.recipe;
    const origins = placement.workspace?.origins[lease.runnerId];
    const hosts = origins ? Object.values(origins).map(origin => new URL(origin).hostname) :
      recipe?.services.some(service => service.privatePort) ? [fleetAppHostname(recipe.scope, recipe.appId, recipe.environment,
        recipe.appIngressDomain ?? host.target.workspaceDomain)] : [];
    return hosts.map(hostname => ({ host: hostname, placementId: lease.placementId, runnerId: lease.runnerId,
      backend: peer.endpoint, backendIdentity: 'peer-' + runnerDigest(endpoint.certificate.raw).slice(7) }));
  }).sort((left, right) => left.host.localeCompare(right.host));
  const unique = [...new Map(routes.map(route => [runnerDocumentDigest(route), route])).values()];
  const conflicts = new Set(unique.filter((route, index) => index && unique[index - 1]?.host === route.host).map(route => route.host));
  const projectable = unique.filter(route => !conflicts.has(route.host));
  // The global revision advances on both route changes and trust withdrawal.
  const directory = fleet.peerDirectory;
  if (!directory && !approvedPeers.length) return;
  const fingerprint = runnerDocumentDigest([approvedPeers, projectable, fleet.workspaceIngress?.revision ?? null]);
  if (!directory || directory.fingerprint !== fingerprint) {
    fleet.peerDirectory = { fingerprint, revision: (directory?.revision ?? 0) + 1 };
  }
  const revision = fleet.peerDirectory!.revision;
  const suffix = '.' + recipient.target.workspaceDomain;
  const sharedSuffix = routeIngress?.role === 'gateway' ? '.' + routeIngress.workspaceDomain : undefined;
  const entries = projectable.flatMap(({ runnerId: destination, ...entry }) =>
    destination !== runnerId && (entry.host.endsWith(suffix) || sharedSuffix && entry.host.endsWith(sharedSuffix))
      ? [{ ...entry, placementRevision: revision }] : []).slice(0, 1000);
  return { fleetId: fleet.id, runnerId, revision, approvedPeers, entries,
    ...(routeIngress ? { workspaceIngress: routeIngress } : {}) };
}

export function fleetInventory(fleet: SharedServerFleetJournal, managed: ManagedServerRunners, consumer: Scope, now: number):
  Model['SharedServerFleet'] | undefined {
  const owner = equals(consumer, fleet.owner);
  if (!owner && !Object.values(fleet.delegations).some(row => row.state === 'active' && equals(row.consumer, consumer))) return;
  const desired = activeRollout(fleet)?.desired.release;
  const servers = Object.keys(managed.runners).flatMap(id => {
    const row = projectFleetServer(fleet, managed, id, now);
    if (!row) return [];
    if (owner) return [row];
    if (row.state !== 'ready') return [];
    return [{ id: row.id, hostname: 'available-server', bindingRevision: row.bindingRevision, state: row.state,
      ...(row.capacity ? { capacity: { ...row.capacity,
        gpus: (row.capacity.gpus ?? []).map((gpu, index) => ({ ...gpu, deviceId: 'device-' + (index + 1) })) } } : {}) }];
  });
  const awaitingApproval = owner ? Object.entries(managed.discovery.registrations).flatMap(([id, row]) =>
    row.receipt.state === 'pending_approval' && !managed.runners[id] ? [{ id, hostname: row.host.hostname }] : []) : [];
  const enrollment = owner ? currentFleetEnrollment(managed, now) : undefined;
  const workspaceIngress = projectWorkspaceIngress(fleet, managed, now, owner);
  return { id: fleet.id, revision: fleet.revision, mode: owner ? 'owner' : 'delegated', servers, awaitingApproval,
    ...(enrollment ? { enrollment: { generation: enrollment.generation, expiresAt: enrollment.expiresAt,
      registrationCount: enrollment.registrationCount } } : {}),
    ...(desired ? { desiredRelease: desired } : {}), ...(workspaceIngress ? { workspaceIngress } : {}), ...(owner ? { delegations: Object.values(fleet.delegations).slice(0, 100) } : {}) };
}

export function convergeFleetRelease(managed: ManagedServerRunners, owner: Scope, desired: RecordedRelease, activationRevision: number, now: number) {
  const fleet = managed.sharedFleet ?? newSharedServerFleet(owner);
  if (!equals(fleet.owner, owner) || activationRevision < (fleet.activationRevision ?? 0)) return;
  if (activationRevision === fleet.activationRevision && !equals(activeRollout(fleet)?.desired, desired)) return;
  const previous = activeRollout(fleet);
  if (previous && !equals(previous.desired, desired)) {
    previous.serverSnapshot = Object.keys(managed.runners).flatMap(id => {
      const row = projectFleetServer(fleet, managed, id, now);
      return row ? [row] : [];
    });
  }
  if (!activateFleetRelease(fleet, desired, fleet.revision)) return;
  fleet.activationRevision = activationRevision;
  managed.sharedFleet = fleet;
  return fleet;
}

export function fleetRollout(fleet: SharedServerFleetJournal, managed: ManagedServerRunners, consumer: Scope, rolloutId: string, now: number):
  Model['SharedServerFleetRollout'] | undefined {
  if (!equals(fleet.owner, consumer)) return;
  const current = activeRollout(fleet);
  const rollout = fleet.rollouts[rolloutId] ?? (current?.desired.release.integrationReleaseId === rolloutId ? current : undefined);
  if (!rollout) return;
  const servers = (rollout.serverSnapshot ?? Object.keys(managed.runners).flatMap(id => {
    const row = projectFleetServer(fleet, managed, id, now);
    return row ? [row] : [];
  })).slice(0, 100);
  const firstBlocker = servers.find(row => row.firstBlocker)?.firstBlocker;
  return { id: rollout.id, revision: rollout.generation, desiredRelease: rollout.desired.release, servers,
    ...(firstBlocker ? { firstBlocker } : {}) };
}
