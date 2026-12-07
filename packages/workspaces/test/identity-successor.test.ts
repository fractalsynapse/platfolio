import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeIdentitySuccessorCheck, readIdentitySuccessorProof, type IdentitySuccessorTarget } from '../src/identity-successor.ts';

const at = Date.parse('2026-12-01T12:00:00.000Z');
const digest = 'sha256:' + 'a'.repeat(64);
const policyTag = 'p'.repeat(43);
const scope: IdentitySuccessorTarget = { installationId: 'spoke', teamId: 'team', appId: 'app', environment: 'staging', deploymentId: 'deployment',
  imageDigest: digest, callback: 'https://web.fixture.test/auth/callback', active: { requestId: 'original', approvalId: 'approved-original' },
  candidate: { requestId: 'replacement', approvalId: 'approved-replacement' } };

test('successor proof is scoped to the application, deployment, image, and both approved bindings', async () => {
  const check = makeIdentitySuccessorCheck(scope, at);
  assert.notEqual(check.challenge, makeIdentitySuccessorCheck(scope, at).challenge);
  const observedAt = new Date(at + 500).toISOString();
  let reads = 0;
  const request: typeof fetch = async (url, options) => {
    reads++;
    assert.equal(url, 'https://web.fixture.test/api/identity-transition');
    assert.equal(options?.redirect, 'error');
    assert.equal(new Headers(options?.headers).get('authorization'), 'Bearer ' + check.readKey);
    return Response.json({ challenge: check.challenge, verdict: 'verified', observedAt, policyTag });
  };
  for (const changed of [{ teamId: 'other' }, { appId: 'other' }, { environment: 'production' }, { deploymentId: 'new-deployment' },
    { imageDigest: 'sha256:' + 'b'.repeat(64) }, { callback: 'https://other.fixture.test/auth/callback' },
    { active: { ...scope.active, approvalId: 'old' } }, { candidate: { ...scope.candidate, approvalId: 'other' } }]) {
    assert.equal(await readIdentitySuccessorProof({ ...scope, ...changed }, check, request, () => at + 1000), undefined);
  }
  assert.equal(await readIdentitySuccessorProof(scope, check, request, () => Date.parse(check.expiresAt)), undefined);
  assert.equal(reads, 0);
  assert.deepEqual(await readIdentitySuccessorProof(scope, check, request, () => at + 1000), { verdict: 'verified', observedAt, policyTag });
  assert.equal(reads, 1);
});

test('successor proof answers only with the current verdict and never returns app account data', async () => {
  const check = makeIdentitySuccessorCheck(scope, at);
  const result = { challenge: check.challenge, verdict: 'role_mismatch', observedAt: new Date(at + 600).toISOString(), policyTag };
  const read = (response: () => Response) => readIdentitySuccessorProof(scope, check, async () => response(), () => at + 1000);
  assert.deepEqual(await read(() => Response.json(result)), { verdict: 'role_mismatch', observedAt: result.observedAt, policyTag });
  assert.equal(await read(() => Response.json({ ...result, policyTag: 'raw-account' })), undefined);
  assert.equal(await read(() => Response.json({ ...result, account: 'private-app-account' })), undefined);
  assert.equal(await read(() => Response.json({ ...result, challenge: makeIdentitySuccessorCheck(scope, at).challenge })), undefined);
  assert.equal(await read(() => Response.json({ ...result, observedAt: new Date(at - 1).toISOString() })), undefined);
  assert.equal(await read(() => Response.json({ ...result, observedAt: new Date(at + 60_000).toISOString() })), undefined);
  assert.equal(await read(() => Response.json({ ...result, verdict: 'allowed' })), undefined);
  assert.equal(await read(() => Response.redirect('https://other.fixture.test', 302)), undefined);
  assert.equal(await read(() => Response.json({ ...result, payload: 'x'.repeat(2000) })), undefined);
});

test('active verification requires its own challenge and the exact activated client', async () => {
  const staged = makeIdentitySuccessorCheck(scope, at);
  const target = { ...scope, activation: { planId: 'cutover-review', hostedDeploymentId: 'staged-deployment',
    issuer: 'https://identity.fixture.test/realms/apps', clientId: 'reviewed-client' } };
  const active = makeIdentitySuccessorCheck(target, at, staged.policyKey);
  assert.notEqual(active.challenge, staged.challenge);
  const response = async () => Response.json({ challenge: active.challenge, verdict: 'verified', observedAt: active.startedAt, policyTag });
  assert.equal(await readIdentitySuccessorProof(target, staged, response, () => at + 100), undefined);
  assert.equal(await readIdentitySuccessorProof({ ...target, activation: { ...target.activation, planId: 'other' } }, active, response, () => at + 100), undefined);
  assert.equal(await readIdentitySuccessorProof(target, { ...active, activeClient: { ...active.activeClient!, clientId: 'other' } }, response, () => at + 100), undefined);
  assert.equal((await readIdentitySuccessorProof(target, active, response, () => at + 100))?.verdict, 'verified');
});
