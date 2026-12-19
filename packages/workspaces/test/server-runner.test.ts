import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import test from 'node:test';
import { serverConfig } from '../../../integrations/server/src/runner/config.ts';
import { runnerLedger, runnerHeartbeat } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import { cancelRunnerJob, claimRunnerJob, queueRunnerJob, reportRunnerJob, revokeRunner, runnerJobState } from '../../../integrations/server/src/fleet/server-runner-jobs.ts';
import { readRunnerProof, runnerRawKey, verifyRunnerProof, writeRunnerProof, type RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';

const digest = 'sha256:' + 'a'.repeat(64);
const scope = { hubId: 'hub-fixture', teamId: 'team-fixture' };
const runnerId = randomUUID();
const reviewed: Model['ServerSpokePlanDetails'] = {
  action: 'launch', bindingRevision: 1, integrationDigest: digest,
  origins: { site: 'https://spoke.example.test', api: 'https://api.example.test', identity: 'https://auth.example.test', registry: 'https://registry.example.test' },
  installer: { packageReleaseId: 'first-fixture', artifact: 'https://example.test/installer.json', installerDigest: digest,
    pin: { kind: 'release', digest, releaseId: 'first-fixture', recipeDigest: digest }, profileDigest: digest },
  placement: { provider: 'server', runnerId, placementId: randomUUID(), firstSignIn: 'local_owner_setup' },
};
const host: Model['ServerRunnerHost'] = { hostname: 'lab', distribution: 'debian', distributionVersion: '13',
  architecture: 'x86_64', runnerVersion: '0.1.0', workspaceDomain: 'example.test' };
const checks = { compose: 'passed', service: 'passed', ingress: 'passed', registry: 'passed', storage: 'passed' } as const;
const active = { digest, revision: 'fixture-activation' };

test('Server ingress requires a specific private listen address', () => {
  const listenAddress = serverConfig.shape.listenAddress;
  for (const address of ['10.1.2.3', '172.31.1.1', '192.168.1.1', '127.0.0.1', 'fd01::5', '::1']) {
    assert.equal(listenAddress.safeParse(address).success, true, address);
  }
  for (const address of ['0.0.0.0', '::', '172.32.1.1', '198.51.100.10', '2001:db8::1', 'example.test']) {
    assert.equal(listenAddress.safeParse(address).success, false, address);
  }
});

test('a lost lease on a started job authorizes only readback, and a revoked identity cannot restart it', () => {
  const ledger = runnerLedger(undefined);
  const runner: Model['ServerRunner'] = { id: runnerId, scope, keyFingerprint: 'SHA256:' + 'a'.repeat(43), bindingRevision: 1,
    host, canLaunch: false, workspaceCount: 0, approvedAt: new Date(0).toISOString(), state: 'checking' };
  const row = { key: 'fixture', runner, registration: { runnerId, scope, keyFingerprint: runner.keyFingerprint,
    submittedAt: runner.approvedAt, state: 'approved' as const, host, preflight: checks, reviewDigest: digest } };
  ledger.runners[runnerId] = row;
  assert.equal(runnerHeartbeat(ledger, row, { expectedBindingRevision: 1, host, preflight: checks }, 'heartbeat-key', 1).status, 200);
  const intent = { id: 'job-fixture', operationId: 'job-fixture', scope, runnerId, spokeId: 'spoke-fixture',
    planDigest: digest, approvalId: 'approval-fixture', reviewed };
  const work = queueRunnerJob(ledger, intent, active.revision, 2);
  assert.ok(work);
  const claim = claimRunnerJob(ledger, runner, active, 'claim-first', 3);
  assert.equal(claim.status, 200);
  assert.equal(reportRunnerJob(ledger, runner, intent.id, { phase: 'started', sequence: 1, leaseRevision: 1 },
    { ...active, revision: 'disabled-and-enabled-again' }, 'start-stale', 4).status, 409);
  assert.equal(reportRunnerJob(ledger, runner, intent.id, { phase: 'started', sequence: 1, leaseRevision: 1 },
    active, 'start-current', 4).status, 200);
  assert.equal(cancelRunnerJob(work, 4), false);
  assert.equal(runnerJobState(work, 120_005), 'uncertain');
  runnerHeartbeat(ledger, row, { expectedBindingRevision: 1, host, preflight: checks }, 'heartbeat-later', 120_006);
  const reconcile = claimRunnerJob(ledger, runner, undefined, 'reconcile', 120_007);
  assert.equal(reconcile.status, 200);
  assert.equal('body' in reconcile && reconcile.body.lease.mode, 'reconcile');
  assert.equal(reportRunnerJob(ledger, runner, intent.id, { phase: 'started', sequence: 1, leaseRevision: 2 },
    active, 'no-reconcile-writes', 120_008).status, 403);
  revokeRunner(ledger, runner, 120_009);
  assert.equal(runner.state, 'revoked');
  assert.equal(work.state, 'uncertain');
  assert.equal(claimRunnerJob(ledger, runner, active, 'claim-revoked', 120_010).status, 403);
});

test('runner proof binds the signing identity, exact request and selected hub', () => {
  const key = generateKeyPairSync('ed25519');
  const otherKey = generateKeyPairSync('ed25519');
  const now = Date.now();
  const api = 'https://hub.example.test';
  const request = { method: 'POST' as const, path: '/api/v2/bridge/server-runners/claims', body: '', requestKey: randomUUID() };
  const signed = writeRunnerProof(request, scope, runnerId, api, key.privateKey, now);
  const proof = readRunnerProof(signed, request, scope.hubId, api, now);
  assert.ok(proof);
  assert.equal(verifyRunnerProof(proof, runnerRawKey(key.publicKey)), true);
  assert.equal(verifyRunnerProof(proof, runnerRawKey(otherKey.publicKey)), false);
  assert.equal(readRunnerProof(signed, request, 'another-hub', api, now), undefined);
  assert.equal(readRunnerProof(signed, { ...request, body: '{}' }, scope.hubId, api, now), undefined);
  assert.equal(readRunnerProof(signed, request, scope.hubId, api, now + 61000), undefined);
});
