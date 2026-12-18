import { strict as assert } from 'node:assert';
import { generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';
import {
  challengeManagedRunner, decideManagedRunner, managedCredentialDigests, managedServerRunners,
  openManagedRollout, prepareManagedInstallers, registerManagedRunner,
} from '../../../integrations/server/src/fleet/managed-server-runners.ts';
import { runnerRawKey, type RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';

const now = Date.parse('2026-12-17T16:00:00Z');
const scope = { installationId: 'test-issuer', installationRole: 'hub', teamId: 'test-team' } as const;
const digest = 'sha256:' + 'a'.repeat(64);
const settings = { name: 'Test fabric', network: 'vpn', privateRanges: ['10.10.10.0/24'] } as const;
const target = (label: string, ip: string): Model['ServerRunnerProfileTarget'] => ({
  targetId: label, scope, fabricId: 'test-fabric', label, hostname: label + '.example.net',
  privateAddress: ip, workspaceDomain: 'staging.' + label + '.example.net', issuer: 'https://hub.example.net', api: 'https://api.example.net',
  package: { integrationReleaseId: 'test-adapter', bundleDigest: digest, descriptorDigest: digest, platform: 'debian-x86_64',
    launcher: 'https://artifacts.example.net/installer.sh', launcherDigest: digest,
    artifact: 'https://artifacts.example.net/runner.deb', artifactDigest: digest, publisherKeyId: 'publisher', protocol: 'server-runner-profile-v1' },
  tls: { mode: 'existing_certificate', certificateSlot: 'cert', keySlot: 'key' }, tlsSource: 'team_default',
  tlsPolicyRevision: 0, tlsOverrideRevision: 0,
});
const cp1 = target('cp1', '10.10.10.101');
const cp2 = target('cp2', '10.10.10.102');
const plan: Model['Plan'] = {
  id: 'plan', digest, scope, action: 'roll_out_server_runners', approval: 'human_step_up', expiresAt: new Date(now + 900_000).toISOString(),
  blockers: [], changes: [], serverRunnerRollout: { fabricId: 'test-fabric', fabricRevision: 1, action: 'enroll', targets: [cp1, cp2], waves: [['cp1'], ['cp2']] },
};
function state() {
  const state = managedServerRunners();
  state.fabrics['test-fabric'] = { id: 'test-fabric', scope, revision: 1, settings: { ...settings, privateRanges: [...settings.privateRanges] }, runnerCount: 0 };
  assert.ok(openManagedRollout(state, 'operation', plan, scope));
  return state;
}

test('preconfigured enrollment is single use and pending approval survives unused download expiry', () => {
  const rows = state();
  const { privateKey: issuer } = generateKeyPairSync('ed25519');
  assert.equal(prepareManagedInstallers(rows, 'operation', plan, { expectedRolloutRevision: 1, targetIds: ['cp2'] }, 'second-wave', issuer, now).status, 409);
  const request = { expectedRolloutRevision: 1, targetIds: ['cp1'] };
  const prepared = prepareManagedInstallers(rows, 'operation', plan, request, 'first-wave', issuer, now);
  assert.ok('body' in prepared);
  const retry = prepareManagedInstallers(rows, 'operation', plan, request, 'first-wave', issuer, now);
  assert.ok('body' in retry);
  assert.deepEqual(retry.body.installers, []);
  const profile = prepared.body.installers[0]!;
  const credential = profile.enrollmentCredential!;
  assert.ok(credential);
  assert.equal(managedCredentialDigests(rows, now).length, 1);
  const { privateKey: key } = generateKeyPairSync('ed25519');
  const host = { hostname: cp1.hostname, workspaceDomain: cp1.workspaceDomain, distribution: 'debian' as const,
    distributionVersion: '12', architecture: 'x86_64' as const, runnerVersion: '0.1.1' };
  const input = { host, privateAddress: cp1.privateAddress, installProfileDigest: profile.profile.installProfileDigest, signingPublicKey: runnerRawKey(key) };
  assert.equal(challengeManagedRunner(rows, credential, { ...input, privateAddress: cp2.privateAddress }, now).status, 401);
  const challenged = challengeManagedRunner(rows, credential, input, now);
  assert.ok('body' in challenged);
  const proof = { challengeId: challenged.body.id, signature: sign(null, Buffer.from(challenged.body.signingBytes, 'base64url'), key).toString('base64url') };
  const registered = registerManagedRunner(rows, credential, proof, 'same-proof', now);
  assert.ok('body' in registered);
  assert.equal(registered.body.state, 'pending_approval');
  assert.deepEqual(registerManagedRunner(rows, credential, proof, 'same-proof', now), registered);
  assert.equal(registerManagedRunner(rows, credential, proof, 'different-proof', now).status, 409);
  assert.equal(managedCredentialDigests(rows, now + 2 * 86400_000).length, 0);
  const pending = rows.rollouts.operation!.targets[0]!;
  assert.equal(decideManagedRunner(rows, 'operation', 'cp1', {
    action: 'approve', expectedDigest: pending.reviewDigest!, keyFingerprint: 'SHA256:' + 'Z'.repeat(43),
  }).status, 412);
  assert.equal(decideManagedRunner(rows, 'operation', 'cp1', {
    action: 'approve', expectedDigest: pending.reviewDigest!, keyFingerprint: registered.body.fingerprint,
  }).status, 200);
  assert.equal(rows.runners[registered.body.runnerId]?.receipt.state, 'checking');
});
