import { randomUUID } from 'node:crypto';
import { runnerDocumentDigest, type RunnerSchemas as Model } from './server-runner-wire.ts';

type Capacity = Model['ServerRunnerObservedCapacity'];
type Resources = Model['ServerFabricPlacementResources'];
type Offer = Model['ServerFabricOffer'];
type Assignment = Model['ServerFabricAssignment'];
type Progress = Model['ServerFabricPlacementProgress'];
type Claim = Model['ServerFabricPlacementClaim'];
type Event = Model['ServerFabricPlacementEvent'];
type PlacementReview = Model['ServerFabricPlacementPlan'];
type Pin = Model['Pin'];

export type WorkspaceFabricExecution = {
  spokeId: string;
  approvalId: string;
  adapterRevision: string;
  installer: Model['ServerSpokeInstaller'];
  origins: Record<string, Model['ServerSpokeOrigins']>;
  change?: { action: 'update' | 'rollback'; expected: Model['Pin']; recoveryPoint?: Model['ServerRunnerRecoveryPoint'] };
};

const leaseLifetime = 120_000;
const sampleLifetime = 90_000;
const stamp = (time: number) => new Date(time).toISOString();

type OfferRecord = {
  operationId: string;
  offerId: string;
  scope: Model['ServerRunnerIssuerScope'];
  planDigest: string;
  pin: Pin;
  review: PlacementReview;
  workspace?: WorkspaceFabricExecution;
  predecessor?: { operationId: string; placementId: string; runnerId: string; bindingRevision: number; remove?: true };
  released?: boolean;
  expiresAt: number;
  round: number;
  excluded: string[];
  attempt?: {
    assignment: Assignment;
    placement: { gpuIds: string[] };
    sequence: number;
    started: boolean;
    backendReady?: boolean;
    requestDigest: string;
    lastEventDigest?: string;
  };
  verified?: boolean;
  cancelled?: boolean;
};

export type ServerFabricPlacements = Record<string, OfferRecord>;
export type LiveFabricBinding = {
  id: string;
  revision: number;
  fabricId: string;
  ready: boolean;
  capacity: Capacity;
};
type LiveBinding = LiveFabricBinding;
type Result<T> = { status: 200 | 201; body: T } | { status: 403 | 404 | 409 | 412 | 422 };
type Review = {
  scope: Model['ServerRunnerIssuerScope'];
  planDigest: string;
  pin: Pin;
  review: PlacementReview;
  workspace?: WorkspaceFabricExecution;
  predecessor?: NonNullable<OfferRecord['predecessor']>;
};

export function placementCapacityIsCurrent(capacity: Capacity, now: number) {
  const age = now - Date.parse(capacity.observedAt);
  return age >= -5000 && age < sampleLifetime &&
    capacity.cpuUsedMillis <= capacity.cpuCores * 1000 &&
    capacity.memoryUsedBytes <= capacity.memoryBytes &&
    capacity.storageUsedBytes + capacity.availableStorageBytes <= capacity.storageBytes &&
    new Set(capacity.gpus?.map(gpu => gpu.deviceId)).size === (capacity.gpus?.length ?? 0) &&
    (capacity.gpus?.every(gpu => gpu.memoryUsedBytes === undefined || gpu.memoryUsedBytes <= gpu.memoryBytes) ?? true);
}

/** Run writes under the issuing installation and team's runner journal transaction. */
export function openFabricPlacement(placements: ServerFabricPlacements, id: string, plan: Review, now: number) {
  const existing = placements[id];
  if (existing) return existing.planDigest === plan.planDigest && !existing.cancelled ? projectFabricPlacement(existing, now) : undefined;
  const { kind } = plan.review.subject;
  if ((kind === 'workspace') !== (plan.scope.installationRole === 'hub') ||
      !plan.review.candidates.some(candidate => candidate.state === 'eligible')) return;
  const created: OfferRecord = { ...plan, operationId: id, offerId: randomUUID(), expiresAt: now + leaseLifetime, round: 1, excluded: [] };
  placements[id] = created;
  return projectFabricPlacement(created, now);
}

function advance(record: OfferRecord, now: number) {
  const old = record.attempt;
  if (old && !record.predecessor?.remove) record.excluded.push(old.assignment.runnerId);
  delete record.attempt;
  record.offerId = randomUUID();
  record.round++;
  record.expiresAt = now + leaseLifetime;
}

function refresh(record: OfferRecord, now: number) {
  if (record.cancelled || record.verified) return;
  const attempt = record.attempt;
  if (attempt && !attempt.started && Date.parse(attempt.assignment.expiresAt) <= now) advance(record, now);
  else if (!attempt && record.expiresAt <= now) advance(record, now);
}

function eligible(record: OfferRecord, binding: LiveBinding, now: number) {
  return !record.excluded.includes(binding.id) && binding.fabricId === record.review.fabricId &&
    binding.ready && (!record.predecessor || record.predecessor.runnerId === binding.id && record.predecessor.bindingRevision === binding.revision) &&
    placementCapacityIsCurrent(binding.capacity, now) &&
    record.review.candidates.some(row => row.runnerId === binding.id && row.state === 'eligible' && row.bindingRevision === binding.revision);
}

function offer(record: OfferRecord, binding: LiveBinding, now: number): Offer | undefined {
  if (record.cancelled || record.verified) return;
  const attempt = record.attempt;
  let mode: Offer['mode'] = 'execute';
  if (attempt) {
    if (!attempt.started || Date.parse(attempt.assignment.expiresAt) > now ||
        attempt.assignment.runnerId !== binding.id || attempt.assignment.bindingRevision !== binding.revision) return;
    mode = 'reconcile';
  } else {
    if (!eligible(record, binding, now) || record.expiresAt <= now) return;
  }
  return { id: record.offerId, round: record.round, planDigest: record.planDigest,
    servicePlanDigest: record.review.servicePlanDigest, resources: record.review.resources, serviceNames: record.review.serviceNames,
    mode, expiresAt: stamp(mode === 'reconcile' ? now + leaseLifetime : record.expiresAt) };
}

export function expireFabricPlacements(placements: ServerFabricPlacements, now: number) {
  for (const record of Object.values(placements)) refresh(record, now);
}

export function listFabricPlacementOffers(placements: ServerFabricPlacements, binding: LiveBinding, now: number): Offer[] {
  expireFabricPlacements(placements, now);
  return Object.values(placements).flatMap(record => {
    const available = offer(record, binding, now);
    return available ? [available] : [];
  }).slice(0, 100);
}

function fits(placements: ServerFabricPlacements, id: string, capacity: Capacity, wanted: Resources,
  predecessor: OfferRecord['predecessor']) {
  const incumbent = predecessor && placements[predecessor.operationId]?.attempt;
  const allocations = Object.values(placements).flatMap(row => {
    if (row.released || row.predecessor?.remove || row.attempt?.assignment.runnerId !== id) return [];
    return [row.attempt];
  });
  const totals = { cpu: 0, memory: 0, storage: 0 };
  const pending = { ...totals };
  const takenGpus = new Set<string>();
  for (const allocation of allocations) {
    const { assignment: { resources }, placement, started } = allocation;
    totals.cpu += resources.cpuMillis;
    totals.memory += resources.memoryBytes;
    totals.storage += resources.storageBytes;
    if (!started) {
      pending.cpu += resources.cpuMillis;
      pending.memory += resources.memoryBytes;
      pending.storage += resources.storageBytes;
    }
    if (allocation !== incumbent) for (const gpu of placement.gpuIds) takenGpus.add(gpu);
  }
  const cpu = Math.max(0, wanted.cpuMillis - (incumbent?.assignment.resources.cpuMillis ?? 0));
  const memory = Math.max(0, wanted.memoryBytes - (incumbent?.assignment.resources.memoryBytes ?? 0));
  const storage = Math.max(0, wanted.storageBytes - (incumbent?.assignment.resources.storageBytes ?? 0));
  if (cpu + Math.max(totals.cpu, capacity.cpuUsedMillis + pending.cpu) > capacity.cpuCores * 1000 ||
      memory + Math.max(totals.memory, capacity.memoryUsedBytes + pending.memory) > capacity.memoryBytes ||
      storage + totals.storage > capacity.storageBytes || storage + pending.storage > capacity.availableStorageBytes) return;

  const gpu = wanted.gpu;
  if (!gpu) return { gpuIds: [] };
  const gpuIds = (capacity.gpus ?? []).filter(device => device.allocatable && !takenGpus.has(device.deviceId) &&
    device.memoryUsedBytes !== undefined && device.memoryBytes - device.memoryUsedBytes >= gpu.minMemoryPerDeviceBytes &&
    (!gpu.model || gpu.model === device.model)).slice(0, gpu.count).map(device => device.deviceId);
  return gpuIds.length === gpu.count ? { gpuIds } : undefined;
}

export function claimFabricPlacement(placements: ServerFabricPlacements, binding: LiveBinding, claim: Claim,
  requestKey: string, now: number): Result<Assignment> {
  const record = Object.values(placements).find(row => row.offerId === claim.offerId);
  if (!record) return { status: 404 };
  if (claim.round !== record.round || claim.planDigest !== record.planDigest || claim.bindingRevision !== binding.revision) return { status: 412 };
  if (record.verified || record.cancelled) return { status: 409 };
  const requestDigest = runnerDocumentDigest([requestKey, binding.id, claim]);
  if (record.attempt?.requestDigest === requestDigest && Date.parse(record.attempt.assignment.expiresAt) > now) {
    return { status: 201, body: record.attempt.assignment };
  }
  expireFabricPlacements(placements, now);
  if (record.offerId !== claim.offerId) return { status: 412 };
  const current = offer(record, binding, now);
  if (!current) return { status: 409 };
  const previous = record.attempt;
  if (record.workspace && Object.values(placements).some(other => other !== record && other.workspace &&
      !other.cancelled && !other.verified && other.attempt?.assignment.runnerId === binding.id)) return { status: 409 };
  if (current.mode === 'execute' && (!placementCapacityIsCurrent(claim.capacity, now) ||
      Date.parse(claim.capacity.observedAt) < Date.parse(binding.capacity.observedAt))) return { status: 412 };
  const placement = previous?.placement ?? (record.predecessor?.remove ? { gpuIds: [] }
    : fits(placements, binding.id, claim.capacity, current.resources, record.predecessor));
  if (!placement) return { status: 422 };
  const assignment: Assignment = {
    id: randomUUID(), scope: record.scope, operationId: record.operationId, offerId: record.offerId, round: record.round,
    placementId: previous?.assignment.placementId ?? record.predecessor?.placementId ?? randomUUID(), runnerId: binding.id, bindingRevision: binding.revision,
    planDigest: record.planDigest, servicePlanDigest: current.servicePlanDigest, pin: record.pin, subject: record.review.subject,
    resources: current.resources, mode: current.mode, expiresAt: stamp(now + leaseLifetime),
    ...(record.predecessor?.remove ? { removePredecessor: record.predecessor.operationId } : {}),
  };
  record.attempt = { assignment, placement, sequence: 0, started: Boolean(previous?.started), requestDigest };
  return { status: 201, body: assignment };
}

export function projectFabricPlacement(record: OfferRecord, now: number): Progress {
  const attempt = record.attempt;
  const state: Progress['state'] = record.verified ? 'verified' : record.cancelled ? 'blocked' :
    attempt?.started && (attempt.assignment.mode === 'reconcile' || Date.parse(attempt.assignment.expiresAt) <= now) ? 'reconciling' :
      attempt?.started ? 'started' : attempt ? 'reserved' :
        record.review.candidates.some(row => row.state === 'eligible' && !record.excluded.includes(row.runnerId)) ? 'offering' : 'blocked';
  return { round: record.round, state, ...(attempt ? { runnerId: attempt.assignment.runnerId,
    placementId: attempt.assignment.placementId, leaseExpiresAt: attempt.assignment.expiresAt } : {}) };
}

export function recordFabricPlacement(placements: ServerFabricPlacements, binding: LiveBinding, event: Event,
  observed: boolean, now: number): Result<{ progress: Progress; assignment?: Assignment }> {
  const record = Object.values(placements).find(row => row.attempt?.assignment.id === event.assignmentId);
  const attempt = record?.attempt;
  if (!record || !attempt) return { status: 404 };
  const lease = attempt.assignment;
  if (lease.runnerId !== binding.id || lease.bindingRevision !== binding.revision || lease.scope.teamId !== record.scope.teamId) return { status: 403 };
  const digest = runnerDocumentDigest(event);
  if (event.sequence === attempt.sequence && digest === attempt.lastEventDigest) {
    const active = !record.verified && Date.parse(lease.expiresAt) > now;
    return { status: 200, body: { progress: projectFabricPlacement(record, now), ...(active ? { assignment: lease } : {}) } };
  }
  if (record.verified || record.cancelled || Date.parse(lease.expiresAt) <= now || event.sequence !== attempt.sequence + 1) return { status: 412 };

  const emptyApp = event.state === 'cleaned_up' && lease.subject.kind === 'app_environment';
  if (event.state === 'no_writes' && attempt.started || event.state === 'cleaned_up' && !observed ||
      emptyApp && (!attempt.started || record.predecessor || lease.mode !== 'reconcile' || event.observedDigest !== lease.servicePlanDigest) ||
      event.state === 'backend_ready' && (!record.workspace || !attempt.started || !observed || event.observedDigest !== record.review.servicePlanDigest) ||
      event.state === 'verified' && (!attempt.started || !observed || event.observedDigest !== record.review.servicePlanDigest) ||
      event.state === 'started' && (attempt.started || lease.mode !== 'execute' || !eligible(record, binding, now)) ||
      event.state === 'running' && (!attempt.started || lease.mode !== 'execute')) return { status: 409 };
  attempt.sequence = event.sequence;
  attempt.lastEventDigest = digest;
  if (emptyApp) {
    record.cancelled = true;
    record.released = true;
    lease.expiresAt = stamp(now);
  } else if (event.state === 'no_writes' || event.state === 'cleaned_up') advance(record, now);
  else if (event.state === 'uncertain') lease.expiresAt = stamp(now);
  else if (event.state === 'verified') {
    record.verified = true;
    const predecessor = record.predecessor && placements[record.predecessor.operationId];
    if (predecessor?.verified) predecessor.released = true;
    if (record.predecessor?.remove) record.released = true;
  } else {
    if (event.state === 'started') attempt.started = true;
    if (event.state === 'backend_ready') attempt.backendReady = true;
    lease.expiresAt = stamp(now + leaseLifetime);
    return { status: 200, body: { progress: projectFabricPlacement(record, now), assignment: lease } };
  }
  return { status: 200, body: { progress: projectFabricPlacement(record, now) } };
}
