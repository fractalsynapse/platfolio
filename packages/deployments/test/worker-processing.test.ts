import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import { MemoryStore } from '../../contracts/src/memory-store.ts';
import { workerProcessing, workerProcessingEvidence } from '../src/worker-processing.ts';

test('a report grant can only update its current deployed service and never refresh a replay', async () => {
  const now = Date.parse('2026-12-07T14:00:00Z');
  const stamp = (offset: number) => new Date(now + offset).toISOString();
  const deployment: AppDeploymentRecord = {
    id: randomUUID(), appId: randomUUID(), teamId: 'worker-team', actorId: 'owner', environment: 'staging',
    action: 'deploy', state: 'succeeded', createdAt: stamp(-30_000), updatedAt: stamp(-20_000),
    revision: 2, attempts: 1, observed: [{ service: 'queue', digest: 'sha256:' + 'a'.repeat(64), deploymentId: 'provider-fixture' }],
  };
  let applied = deployment;
  let fenced = false;
  const store = Object.assign(new MemoryStore(), {
    readAppDeployment: async (id: string) => id === deployment.id ? deployment : undefined,
    latestAppDeployment: async () => applied,
    hasAppRemovalFence: async () => fenced,
  });
  const key = 'test-installation-execution-secret';
  const reports = workerProcessing(store, 'spoke-one', deployment.teamId, key, () => now);
  const credential = reports.issue(deployment.id, 'queue');
  const otherSpoke = workerProcessing(store, 'spoke-two', deployment.teamId, key, () => now);
  assert.equal(otherSpoke.authenticate(credential), undefined);
  assert.equal(reports.authenticate(credential.slice(0, -5) + 'AAAAA'), undefined);
  assert.equal(reports.authenticate(key), undefined);
  const assignment = reports.authenticate(credential);
  assert.deepEqual(assignment, [deployment.id, 'queue']);
  const send = (observedAt: string, completedJobs: number) => reports.record(assignment!, { ready: true, observedAt, completedJobs });
  const recent = stamp(-1000);
  assert.equal(await send(stamp(6000), 0), 422);
  assert.equal(await send(stamp(-31_000), 0), 422);
  assert.equal(await reports.record([deployment.id, 'unrelated'], { ready: true, observedAt: recent, completedJobs: 0 }), 404);
  assert.equal(await send(recent, 0), 200);
  assert.equal(await send(recent, 0), 200);
  assert.equal(await send(recent, 1), 409);
  assert.equal(await send(stamp(-2000), 1), 409);
  assert.equal(await send(stamp(0), 3), 200);
  const [current] = await workerProcessingEvidence(store, deployment, now);
  assert.deepEqual(current, { service: 'queue', freshness: 'current', report: { observedAt: stamp(0), ready: true, completedJobs: 3 } });
  assert.equal((await workerProcessingEvidence(store, deployment, now + 180_001))[0]?.freshness, 'stale');
  fenced = true;
  assert.equal(await send(stamp(1000), 4), 404);
  fenced = false;
  applied = { ...deployment, id: randomUUID(), workerReportAssignments: { queue: deployment.id } };
  assert.equal(await send(stamp(1000), 4), 200);
  assert.equal((await workerProcessingEvidence(store, applied, now))[0]?.report.completedJobs, 4);
  applied = { ...deployment, id: randomUUID() };
  assert.equal(await send(stamp(1000), 4), 404);
  assert.deepEqual(await workerProcessingEvidence(store, applied, now), []);
});
