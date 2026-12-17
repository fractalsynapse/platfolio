import assert from 'node:assert/strict';
import test from 'node:test';
import {
  claimFabricPlacement, listFabricPlacementOffers, openFabricPlacement, recordFabricPlacement, type ServerFabricPlacements,
} from '../src/server-fabric-placement.ts';
import type { RunnerSchemas as Model } from '../src/server-runner-wire.ts';

const now = Date.parse('2026-12-17T16:00:00Z');
const digest = 'sha256:' + 'a'.repeat(64);
const capacity = (at = now): Model['ServerRunnerObservedCapacity'] => ({
  observedAt: new Date(at).toISOString(), sampleWindowSeconds: 30, cpuCores: 10, cpuUsedMillis: 1000,
  memoryBytes: 64000, memoryUsedBytes: 10000, storageBytes: 512000, storageUsedBytes: 10000, availableStorageBytes: 502000,
  gpus: [{ deviceId: 'gpu-1', model: 'fixture', memoryBytes: 16000, memoryUsedBytes: 0, allocatable: true }],
});
const binding = (id: string, at = now) => ({ id, revision: 1, fabricId: 'fabric', ready: true, capacity: capacity(at) });
const placements = (): ServerFabricPlacements => ({});
const resources = { cpuMillis: 4000, memoryBytes: 16000, storageBytes: 6000, gpu: { count: 1, minMemoryPerDeviceBytes: 8000 } };

function review(id: string) {
  const plan: Model['ServerFabricPlacementPlan'] = {
    fabricId: 'fabric', fabricRevision: 1, subject: { kind: 'workspace', name: id, packageReleaseId: 'fixture-workspace' },
    policy: 'first_eligible', resources, servicePlanDigest: digest, integrationDigest: digest, serviceNames: ['api'],
    candidates: ['cp1', 'cp2', 'cp3'].map(runnerId => ({ runnerId, bindingRevision: 1, state: 'eligible' })),
  };
  return { scope: { installationId: 'test-issuer', installationRole: 'hub' as const, teamId: 'test-team' },
    planDigest: digest, pin: { kind: 'release' as const, id: 'fixture-workspace', digest }, review: plan };
}

function request(offer: Model['ServerFabricOffer'], fresh = capacity()) {
  return { offerId: offer.id, round: offer.round, planDigest: offer.planDigest, bindingRevision: 1, capacity: fresh };
}

test('one eligible claim wins and reservations guard concurrent workloads', () => {
  const state = placements();
  openFabricPlacement(state, 'first', review('first'), now);
  openFabricPlacement(state, 'second', review('second'), now);
  const [first, second] = listFabricPlacementOffers(state, binding('cp1'), now);
  const won = claimFabricPlacement(state, binding('cp1'), request(first!), 'request-first', now);
  assert.equal(won.status, 201);
  assert.deepEqual(claimFabricPlacement(state, binding('cp1'), request(first!), 'request-first', now), won);
  assert.equal(claimFabricPlacement(state, binding('cp2'), request(first!), 'another-claim', now).status, 409);
  assert.equal(claimFabricPlacement(state, binding('cp1'), request(second!), 'another-workload', now).status, 422);
  assert.equal(claimFabricPlacement(state, binding('cp2'), request(second!), 'different-runner', now).status, 201);
});

test('a lost started lease reconciles with the original runner before any new round', () => {
  const state = placements();
  openFabricPlacement(state, 'work', review('work'), now);
  const [offer] = listFabricPlacementOffers(state, binding('cp1'), now);
  const started = claimFabricPlacement(state, binding('cp1'), request(offer!), 'first-claim', now);
  assert.ok('body' in started);
  assert.equal(recordFabricPlacement(state, binding('cp1'), { assignmentId: started.body.id, sequence: 1, state: 'started' }, false, now).status, 200);
  assert.equal(recordFabricPlacement(state, binding('cp1'), { assignmentId: started.body.id, sequence: 2, state: 'no_writes' }, false, now).status, 409);
  const later = now + 121_000;
  assert.deepEqual(listFabricPlacementOffers(state, binding('cp2', later), later), []);
  const [reconcile] = listFabricPlacementOffers(state, binding('cp1', later), later);
  assert.equal(reconcile?.mode, 'reconcile');
  const lease = claimFabricPlacement(state, binding('cp1', later), request(reconcile!, capacity(later)), 'fenced-readback', later);
  assert.ok('body' in lease);
  assert.equal(lease.body.placementId, started.body.placementId);
  const cleanup = { assignmentId: lease.body.id, sequence: 1, state: 'cleaned_up' as const };
  assert.equal(recordFabricPlacement(state, binding('cp1', later), cleanup, false, later).status, 409);
  assert.equal(recordFabricPlacement(state, binding('cp1', later), cleanup, true, later).status, 200);
  assert.deepEqual(listFabricPlacementOffers(state, binding('cp1', later), later), []);
  const [next] = listFabricPlacementOffers(state, binding('cp2', later), later);
  assert.equal(next?.round, 2);
  assert.equal(next?.mode, 'execute');
});

test('stale telemetry and mismatched binding revisions cannot claim deployment', () => {
  const state = placements();
  openFabricPlacement(state, 'work', review('work'), now);
  const [offer] = listFabricPlacementOffers(state, binding('cp1'), now);
  assert.equal(claimFabricPlacement(state, binding('cp1'), request(offer!, capacity(now - 90_000)), 'old-capacity', now).status, 412);
  assert.equal(claimFabricPlacement(state, { ...binding('cp1'), revision: 2 }, request(offer!), 'old-binding', now).status, 412);
});
