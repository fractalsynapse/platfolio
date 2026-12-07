import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ServiceBindingSuccessorCommandSchema } from '../../../packages/contracts/src/customer-hosting-commands.ts';
import { createServiceBindingSigningKey, ServiceBindingPeerIntentSchema, verifyServiceBindingPeer } from '../../../packages/contracts/src/service-binding-peer.ts';
import { createServiceRelayKey, sealServiceBindingCredential } from '../../../packages/contracts/src/service-relay-crypto.ts';
import { customerBindingScope, customerBindingTransport } from '../../../scripts/customer-binding-transport.ts';
import type { customerOpenBao } from '../../../scripts/customer-openbao.ts';
import { customerServiceBindingSuccessor } from '../../../scripts/customer-service-binding-successor.ts';

test('the private successor worker reconciles placement without changing the active sign-in or revealing credentials', async () => {
  const command = ServiceBindingSuccessorCommandSchema.parse({ mode: 'stage', planId: randomUUID(), deploymentId: randomUUID(),
    installationId: 'local-spoke', requestId: randomUUID(), approvalId: randomUUID(), providerApiOrigin: 'https://next-provider.fixture.test',
    previous: { approvalId: randomUUID(), requestId: randomUUID(), providerApiOrigin: 'https://old-provider.fixture.test' },
    environment: 'staging', callback: 'https://starter.fixture.test/auth/callback', operationKey: 'original-approved-placement-key',
    controlPlaneIssuer: 'https://accounts.fixture.test/realms/control', target: { id: randomUUID(), name: 'starter-web', teamId: 'team',
      provider: 'railway', workspaceId: 'workspace', projectId: 'project', planHash: 'reviewed-plan',
      image: 'registry.fixture.test/starter-web@sha256:' + 'a'.repeat(64) },
  });
  function oidc(issuer: string, clientId: string, secret: string) {
    return { OIDC_ISSUER: issuer, OIDC_CLIENT_ID: clientId, OIDC_CLIENT_SECRET: secret, OIDC_REDIRECT_URI: command.callback,
      OIDC_JWKS_URI: issuer + '/protocol/openid-connect/certs' };
  }
  const original = oidc('https://identity-old.fixture.test/realms/apps', 'original-client', 'private-original-fixture-credential');
  const candidate = oidc('https://identity-next.fixture.test/realms/apps', 'successor-client', 'private-candidate-fixture-credential');
  type Identity = ReturnType<typeof customerOpenBao>['identity'];
  const key = (kind: string, id: string, environment: string) => JSON.stringify([kind, id, environment]);
  const entries = new Map<string, { version: number; grant: unknown }>();
  const vault = {
    async read<T>(kind: Parameters<Identity['read']>[0], id: string, environment: string) {
      const saved = entries.get(key(kind, id, environment));
      return { version: saved?.version ?? 0, grant: structuredClone(saved?.grant) as T | undefined };
    },
    async write(kind, id, environment, grant, version) {
      const slot = key(kind, id, environment);
      assert.equal(entries.get(slot)?.version ?? 0, version);
      entries.set(slot, { version: version + 1, grant: structuredClone(grant) });
    },
  } satisfies Pick<Identity, 'read' | 'write'>;
  const relay = await createServiceRelayKey();
  const signing = createServiceBindingSigningKey();
  let time = Date.now();
  let challenge: { readKey: string; challenge: string; expiresAt: string } | undefined;
  let hostedDeployment = 'original-hosted-deployment';
  let verdict = 'pending';
  let replyLost = true;
  let placements = 0;
  let peerWrites = 0;
  const network = customerBindingTransport({ async serviceRelayIdentity() { return { installationId: command.installationId, credential: 'test', keys: relay }; },
    async serviceBindingSigningKey() { return signing; } }, async (input, options) => {
    const url = new URL(String(input));
    const headers = new Headers(options?.headers);
    if (url.origin === command.providerApiOrigin) {
      assert.equal(url.pathname, '/api/v2/bridge/service-bindings/' + command.requestId + '/reconcile');
      assert.equal(headers.get('Idempotency-Key'), command.operationKey);
      const intent = ServiceBindingPeerIntentSchema.parse(JSON.parse(String(options?.body)));
      assert.equal(intent.action, 'place');
      assert.ok(verifyServiceBindingPeer({ origin: url.origin, requestId: command.requestId, operationKey: command.operationKey, intent },
        headers.get('Authorization')!.slice(7), signing.publicKey));
      assert.ok([...entries.keys()].some((id) => id.includes('successor-')), 'Journal precedes provider registration');
      peerWrites++;
      const credentialEnvelope = await sealServiceBindingCredential(relay.public, { requestId: command.requestId, approvalId: command.approvalId,
        callback: command.callback, configuration: candidate });
      return Response.json({ state: 'placed', clientId: candidate.OIDC_CLIENT_ID, credentialEnvelope });
    }
    if (url.href === candidate.OIDC_ISSUER + '/.well-known/openid-configuration') {
      const protocol = candidate.OIDC_ISSUER + '/protocol/openid-connect';
      return Response.json({ issuer: candidate.OIDC_ISSUER, jwks_uri: candidate.OIDC_JWKS_URI, token_endpoint: protocol + '/token', authorization_endpoint: protocol + '/auth' });
    }
    assert.equal(url.origin, new URL(command.callback).origin);
    if (url.pathname === '/login') {
      const params = new URLSearchParams({ client_id: original.OIDC_CLIENT_ID, redirect_uri: command.callback, code_challenge_method: 'S256',
        code_challenge: 'a'.repeat(43), state: 'test-application-state', scope: 'openid', response_type: 'code' });
      return Response.redirect(original.OIDC_ISSUER + '/protocol/openid-connect/auth?' + params, 302);
    }
    assert.equal(url.pathname, '/api/identity-transition');
    assert.equal(headers.get('Authorization'), 'Bearer ' + challenge?.readKey);
    return Response.json({ challenge: challenge?.challenge, verdict, observedAt: new Date(time).toISOString() });
  });
  const worker = () => customerServiceBindingSuccessor('team', vault, async (target, environment, callback, action) => {
    assert.deepEqual(target, command.target);
    assert.equal(environment, command.environment);
    assert.equal(callback, command.callback);
    if (action.mode === 'place') {
      assert.equal(action.expectedDeploymentId, hostedDeployment);
      assert.deepEqual(Object.keys(action.variables).sort(), ['OIDC_SUCCESSOR_CHECK', 'OIDC_SUCCESSOR_CLIENT']);
      const client = JSON.parse(action.variables.OIDC_SUCCESSOR_CLIENT);
      assert.equal(client.issuer, candidate.OIDC_ISSUER);
      assert.equal(client.secret, candidate.OIDC_CLIENT_SECRET);
      assert.equal(client.callback, command.callback);
      challenge = JSON.parse(action.variables.OIDC_SUCCESSOR_CHECK);
      hostedDeployment = 'candidate-deployment-' + ++placements;
      if (replyLost) { replyLost = false; throw new Error('Lost hosting response after placement'); }
    }
    return hostedDeployment;
  }, network, () => time);
  assert.equal((await worker()(command)).status, 409);
  assert.equal(peerWrites, 0);
  await vault.write('state', command.previous.requestId, command.environment, { state: 'placed', clientId: original.OIDC_CLIENT_ID,
    scope: customerBindingScope({ ...command, ...command.previous }) }, 0);
  await vault.write('clients', command.previous.requestId, command.environment, original, 0);
  assert.equal((await worker()(command)).status, 503);
  assert.deepEqual({ placements, peerWrites }, { placements: 1, peerWrites: 1 });
  const pending = await worker()({ ...command, mode: 'observe' });
  assert.deepEqual(pending, { status: 200, body: { state: 'pending', observedAt: new Date(time).toISOString(), expiresAt: challenge!.expiresAt } });
  assert.ok('body' in pending);
  assert.deepEqual(await worker()(command), pending);
  verdict = 'role_mismatch';
  assert.deepEqual(await worker()({ ...command, mode: 'observe' }), { ...pending, body: { ...pending.body, state: 'role_mismatch' } });
  verdict = 'verified';
  const verified = await worker()({ ...command, mode: 'observe' });
  assert.deepEqual(verified, { ...pending, body: { ...pending.body, state: 'verified' } });
  assert.ok(!JSON.stringify(verified).includes(candidate.OIDC_CLIENT_SECRET));
  assert.ok(!JSON.stringify(verified).includes(challenge!.readKey));
  assert.deepEqual((await vault.read('clients', command.previous.requestId, command.environment)).grant, original);
  assert.equal((await worker()({ ...command, deploymentId: randomUUID() })).status, 409);
  assert.equal((await worker()({ ...command, planId: randomUUID() })).status, 409);
  assert.deepEqual({ placements, peerWrites }, { placements: 1, peerWrites: 1 });
  const savedDeployment = hostedDeployment;
  hostedDeployment = 'unreviewed-hosting-redeploy';
  assert.equal((await worker()({ ...command, mode: 'observe' })).status, 409);
  hostedDeployment = savedDeployment;
  time = Date.parse(challenge!.expiresAt);
  assert.deepEqual(await worker()({ ...command, mode: 'observe' }), { status: 200, body: { state: 'expired', expiresAt: challenge!.expiresAt } });
  const oldChallenge = challenge!.challenge;
  verdict = 'pending';
  const renewed = await worker()({ ...command, planId: randomUUID() });
  assert.equal(renewed.status, 200);
  assert.notEqual(challenge?.challenge, oldChallenge);
  assert.deepEqual({ placements, peerWrites }, { placements: 2, peerWrites: 2 });
});
