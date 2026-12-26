import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { customerOpenBao } from '../../../packages/deployments/src/hosting/customer-openbao.ts';
import { customerAppAccessAuthority } from '../../../packages/deployments/src/hosting/customer-app-access-authority.ts';
import { customerBindingScope } from '../../../packages/deployments/src/hosting/customer-binding-transport.ts';
import { AppAccessGrantIntentSchema, AppAccessReadSchema, appAccessAuthoritySignature, appAccessProofHeader,
  verifyAppAccessAuthoritySignature } from '../../../packages/contracts/src/app-access-authority.ts';
import { AppAccessWorkerCommandSchema, ProvisionedAppAccessWorkerSchema } from '../../../packages/contracts/src/customer-hosting-commands.ts';

test('read app access proves the pinned binding, authenticated app response and same running deployment', async () => {
  const binding = { issuer: 'https://identity.fixture.test/realms/shared-apps', clientId: 'test-client',
    callback: 'https://web.fixture.test/auth/callback' };
  const command = AppAccessWorkerCommandSchema.parse({ installationId: 'fixture-spoke', requestId: 'request-a', approvalId: 'approval-a',
    providerApiOrigin: 'https://workspace-api.fixture.test', operationKey: 'fixture-request-app-access',
    environment: 'staging', controlPlaneIssuer: 'https://operators.fixture.test/realms/platfolio', callback: binding.callback,
    target: { id: 'app', name: 'starter-web', teamId: 'team', provider: 'railway', projectId: 'project', workspaceId: 'workspace',
      image: 'registry.fixture.test/starter-web@sha256:' + '1'.repeat(64), planHash: 'fixture-plan' } });
  const secret = 'fixture-secret-for-app-access-only';
  const grant = { OIDC_CLIENT_SECRET: secret, OIDC_CLIENT_ID: binding.clientId, OIDC_ISSUER: binding.issuer,
    OIDC_JWKS_URI: binding.issuer + '/protocol/openid-connect/certs', OIDC_REDIRECT_URI: binding.callback };
  let placement = 'placed';
  const vault: Pick<ReturnType<typeof customerOpenBao>['identity'], 'read'> = {
    async read<T>(kind: string, id: string, environment: string) {
      assert.equal(id, command.requestId);
      assert.equal(environment, command.environment);
      const value = kind === 'clients' ? grant : { scope: customerBindingScope(command), state: placement, clientId: binding.clientId };
      return { grant: value as T, version: 1 };
    },
  };
  let reads = 0;
  let requestCount = 0;
  const time = Date.now();
  const policy = { mode: 'closed', roles: ['member'], enrollment: 'unverified' };
  const grantIntent = { action: 'invite', address: 'user@fixture.test', role: 'member', idempotencyKey: randomUUID() } as const;
  const invitation = { grant: { id: randomUUID(), address: grantIntent.address, role: grantIntent.role,
    status: 'pending', delivery: 'unknown', expiresAt: new Date(time + 60_000).toISOString() } };
  const revocation = { action: 'revoke_grant', id: invitation.grant.id, revision: randomUUID(), operationId: randomUUID(),
    approvedUntil: new Date(time + 60_000).toISOString() } as const;
  const revoked = { grant: { ...invitation.grant, status: 'revoked' }, revocationId: revocation.operationId, revision: randomUUID() };
  const enrollment = { action: 'change_enrollment', mode: 'public', defaultRole: 'member', revision: randomUUID(), operationId: randomUUID(),
    approvedUntil: revocation.approvedUntil } as const;
  const publicPolicy = { policy: { mode: 'public', roles: ['member'], enrollment: 'verified', defaultRole: 'member' },
    revision: randomUUID(), operationId: enrollment.operationId, admission: 'verified_email_scoped_role' };
  const oidc = binding.issuer + '/protocol/openid-connect';
  let discoveredIssuer = binding.issuer;
  let prompts = ['login'];
  let response: 'valid' | 'tampered' | 'old' | 'unsupported' | 'drift' | 'unexpected-field' = 'valid';
  let priorSignature: string | undefined;
  const read = customerAppAccessAuthority('team', { identity: vault }, async (target, environment, callback) => {
    assert.deepEqual(target, command.target);
    assert.equal(environment, 'staging');
    assert.equal(callback, binding.callback);
    reads++;
    return response === 'drift' ? 'deployment-' + reads : 'reviewed-pin-deployment';
  }, async (input, options) => {
    if (String(input) === binding.issuer + '/.well-known/openid-configuration') {
      assert.equal(options?.redirect, 'error');
      assert.equal(new Headers(options?.headers).get('Authorization'), null);
      return Response.json({ issuer: discoveredIssuer, jwks_uri: grant.OIDC_JWKS_URI, token_endpoint: oidc + '/token',
        authorization_endpoint: oidc + '/auth', authorization_response_iss_parameter_supported: true, prompt_values_supported: prompts,
        scopes_supported: ['openid', 'email'], code_challenge_methods_supported: ['S256'] });
    }
    requestCount++;
    assert.equal(String(input), 'https://web.fixture.test/api/platfolio/app-access');
    assert.equal(options?.method, 'POST');
    assert.equal(options?.redirect, 'error');
    const request = String(options?.body);
    const parsed = JSON.parse(request);
    const { nonce, expiresAt, ...action } = parsed;
    const challenge = AppAccessReadSchema.parse({ action: 'read', nonce, expiresAt });
    if (action.action !== 'read') assert.deepEqual(AppAccessGrantIntentSchema.parse(action),
      action.action === 'invite' ? grantIntent : action.action === 'revoke_grant' ? revocation : enrollment);
    const header = new Headers(options?.headers);
    assert.equal(header.get('Authorization'), null);
    assert.ok(verifyAppAccessAuthoritySignature(secret, binding, challenge, 'request', request, header.get(appAccessProofHeader), time));
    if (response === 'unsupported') return new Response(null, { status: 404 });
    const result = action.action === 'read' ? policy : action.action === 'invite' ? invitation : action.action === 'revoke_grant' ? revoked : publicPolicy;
    const body = JSON.stringify(response === 'unexpected-field' ? { ...result, credential: secret } : result);
    const signed = appAccessAuthoritySignature(secret, binding, challenge, 'response', body);
    const signature = response === 'old' ? priorSignature! : signed;
    priorSignature = signed;
    return new Response(response === 'tampered' ? body.replace('member', 'owner') : body,
      { headers: { 'content-type': 'application/json', [appAccessProofHeader]: signature } });
  }, () => time);
  assert.deepEqual(await read(command), { status: 200, body: { state: 'observed', issuer: binding.issuer, policy } });
  assert.equal(reads, 2);
  for (const item of ['tampered', 'old', 'drift'] as const) {
    response = item;
    assert.equal((await read(command)).status, 503);
  }
  response = 'unsupported';
  assert.deepEqual(await read(command), { status: 200, body: { state: 'unsupported', issuer: binding.issuer } });
  assert.equal((await read({ ...command, approvalId: 'another-approval' })).status, 409);
  placement = 'revoked';
  assert.equal((await read(command)).status, 409);
  assert.equal(requestCount, 5);
  assert.equal((await read(command, grantIntent)).status, 409);
  placement = 'placed';
  response = 'valid';
  assert.deepEqual(await read(command, grantIntent), { status: 200, body: invitation });
  response = 'unexpected-field';
  assert.equal((await read(command, grantIntent)).status, 503);
  response = 'valid';
  const before = requestCount;
  assert.equal((await read(command, revocation)).status, 409);
  assert.equal((await read(command, revocation, 'changed-hosting-deployment')).status, 409);
  assert.equal(requestCount, before);
  assert.deepEqual(await read(command, revocation, 'reviewed-pin-deployment'), {
    status: 200, body: { ...revoked, hostingDeploymentId: 'reviewed-pin-deployment' },
  });
  const beforeEnrollment = requestCount;
  const enrollmentBlocked = { status: 200, body: { error: 'unsupported' } };
  assert.deepEqual(await read(command, enrollment, 'reviewed-pin-deployment'), enrollmentBlocked);
  prompts = ['login', 'create'];
  discoveredIssuer = 'https://unrelated.fixture.test/realms/shared-apps';
  assert.deepEqual(await read(command, enrollment, 'reviewed-pin-deployment'), enrollmentBlocked);
  assert.equal((await read(command, enrollment, 'different-deployment')).status, 409);
  assert.equal(requestCount, beforeEnrollment);
  discoveredIssuer = binding.issuer;
  assert.deepEqual(await read(command, enrollment, 'reviewed-pin-deployment'), { status: 200, body: {
    ...publicPolicy, hostingDeploymentId: 'reviewed-pin-deployment', issuerSupportsRegistration: true, clientId: binding.clientId, callback: binding.callback,
  } });
});

test('app access uses the provisioned app credential on the exact active OIDC consumer', async () => {
  const binding = { issuer: 'https://identity.fixture.test/realms/shared-apps', clientId: 'public-pkce',
    callback: 'https://web.fixture.test/auth/callback' };
  const command = ProvisionedAppAccessWorkerSchema.parse({
    controlPlaneIssuer: 'https://operators.fixture.test/realms/platfolio', callback: binding.callback,
    environment: 'production', dependencyId: 'sign-in', requiredInputs: ['OIDC_ISSUER', 'APP_ACCESS_KEY'],
    hostingDeploymentId: 'verified-deployment',
    target: { id: 'app', name: 'sample-app', teamId: 'team', provider: 'railway', projectId: 'project', workspaceId: 'workspace',
      image: 'registry.fixture.test/app@sha256:' + '3'.repeat(64), planHash: 'fixture-plan', service: 'site' },
  });
  const key = 'x'.repeat(43);
  let active = command.hostingDeploymentId;
  let requests = 0;
  const policy = { mode: 'invite_only', roles: ['administrator'], enrollment: 'verified', administratorRole: 'administrator' };
  const read = customerAppAccessAuthority('team', {
    identity: { async read() { throw new Error('Unexpected legacy binding lookup'); } },
    dependency(capability, address) {
      assert.equal(capability, 'oidc@1');
      assert.deepEqual(address, { appId: 'app', environment: 'production', id: 'sign-in' });
      return {
        async read() { return { version: 1, grant: { verified: true, access: { key, ...binding } } }; },
        async write() { throw new Error('Unexpected credential write'); },
        async authority() { throw new Error('Unexpected identity manager lookup'); },
      };
    },
  }, async (target, environment, callback, requiredInputs) => {
    assert.deepEqual(target, command.target);
    assert.equal(environment, 'production');
    assert.equal(callback, binding.callback);
    assert.deepEqual(requiredInputs, command.requiredInputs);
    return active;
  }, async (url, options) => {
    requests++;
    assert.equal(url, 'https://web.fixture.test/api/platfolio/app-access');
    const body = String(options?.body);
    const proof = AppAccessReadSchema.parse(JSON.parse(body));
    assert.ok(verifyAppAccessAuthoritySignature(key, binding, proof, 'request', body, new Headers(options?.headers).get(appAccessProofHeader)));
    const result = JSON.stringify(policy);
    return new Response(result, { headers: { 'content-type': 'application/json',
      [appAccessProofHeader]: appAccessAuthoritySignature(key, binding, proof, 'response', result) } });
  });
  assert.deepEqual(await read(command), { status: 200, body: { state: 'observed', issuer: binding.issuer, policy } });
  policy.administratorRole = 'unlisted-role';
  assert.equal((await read(command)).status, 503);
  assert.equal((await read({ ...command, callback: 'https://other.fixture.test/auth/callback' })).status, 409);
  active = 'replacement-deployment';
  assert.equal((await read(command)).status, 409);
  assert.equal(requests, 2);
});
