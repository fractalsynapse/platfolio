import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ServiceBindingSuccessorCommandSchema } from '../../../packages/contracts/src/customer-hosting-commands.ts';
import { createServiceBindingSigningKey, ServiceBindingPeerIntentSchema, verifyServiceBindingPeer } from '../../../packages/contracts/src/service-binding-peer.ts';
import { createServiceRelayKey, sealServiceBindingCredential } from '../../../packages/contracts/src/service-relay-crypto.ts';
import { customerBindingScope, customerBindingTransport } from '../../../packages/deployments/src/hosting/customer-binding-transport.ts';
import type { customerOpenBao } from '../../../packages/deployments/src/hosting/customer-openbao.ts';
import { customerServiceBindingSuccessor } from '../../../packages/deployments/src/hosting/customer-service-binding-successor.ts';

test('the private successor worker verifies, restores, and retires sign-in on the exact reviewed deployment', async () => {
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
    async deleteClient(id, environment) { entries.delete(key('clients', id, environment)); },
  } satisfies Identity;
  const relay = await createServiceRelayKey();
  const signing = createServiceBindingSigningKey();
  let time = Date.now();
  let challenge: { readKey: string; challenge: string; expiresAt: string } | undefined;
  let hostedDeployment = 'original-hosted-deployment';
  let verdict = 'pending';
  let replyLost = true;
  let placements = 0;
  let peerWrites = 0;
  let activeClient = original;
  let policyTag = 'p'.repeat(43);
  let activations = 0;
  let restorations = 0;
  let providerChecks = 0;
  const revocations: string[] = [];
  const network = customerBindingTransport({ async serviceRelayIdentity() { return { installationId: command.installationId, credential: 'test', keys: relay }; },
    async serviceBindingSigningKey() { return signing; } }, async (input, options) => {
    const url = new URL(String(input));
    const headers = new Headers(options?.headers);
    if (url.origin === command.previous.providerApiOrigin) {
      assert.equal(url.pathname, '/api/v2/bridge/service-bindings/' + command.previous.requestId + '/reconcile');
      const intent = ServiceBindingPeerIntentSchema.parse(JSON.parse(String(options?.body)));
      const operationKey = headers.get('Idempotency-Key')!;
      assert.equal(intent.approvalId, command.previous.approvalId);
      assert.ok(verifyServiceBindingPeer({ origin: url.origin, requestId: command.previous.requestId, operationKey, intent },
        headers.get('Authorization')!.slice(7), signing.publicKey));
      if (intent.action === 'check') {
        providerChecks++;
        return Response.json({ state: 'placed', clientId: original.OIDC_CLIENT_ID });
      }
      assert.equal(intent.action, 'revoke');
      revocations.push(operationKey);
      return revocations.length === 1 ? new Response(null, { status: 503 }) : Response.json({ state: 'revoked' });
    }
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
      const params = new URLSearchParams({ client_id: activeClient.OIDC_CLIENT_ID, redirect_uri: command.callback, code_challenge_method: 'S256',
        code_challenge: 'a'.repeat(43), state: 'test-application-state', scope: 'openid', response_type: 'code' });
      return Response.redirect(activeClient.OIDC_ISSUER + '/protocol/openid-connect/auth?' + params, 302);
    }
    assert.equal(url.pathname, '/api/identity-transition');
    assert.equal(headers.get('Authorization'), 'Bearer ' + challenge?.readKey);
    return Response.json({ challenge: challenge?.challenge, verdict, policyTag, observedAt: new Date(time).toISOString() });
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
    if (action.mode === 'activate') {
      assert.equal(action.expectedDeploymentId, hostedDeployment);
      const { OIDC_SUCCESSOR_CLIENT, OIDC_SUCCESSOR_CHECK, ...config } = action.variables;
      assert.equal(OIDC_SUCCESSOR_CLIENT, '{}');
      challenge = JSON.parse(OIDC_SUCCESSOR_CHECK);
      if (config.OIDC_CLIENT_ID === original.OIDC_CLIENT_ID) {
        assert.deepEqual(config, original);
        hostedDeployment = 'restored-deployment-' + ++restorations;
        activeClient = original;
        verdict = 'pending';
        throw new Error('Lost restoration response after the provider restored sign-in');
      }
      assert.deepEqual(config, candidate);
      hostedDeployment = 'active-successor-deployment-' + ++activations;
      activeClient = candidate;
      verdict = 'pending';
      throw new Error('Lost activation response after the provider switched the app');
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
  const preparationPlanId = randomUUID();
  const renewed = await worker()({ ...command, planId: preparationPlanId });
  assert.equal(renewed.status, 200);
  assert.notEqual(challenge?.challenge, oldChallenge);
  assert.deepEqual({ placements, peerWrites }, { placements: 2, peerWrites: 2 });
  const switchPlan = { ...command, mode: 'activate' as const, planId: randomUUID(), preparationPlanId };
  const retirePlan = { ...switchPlan, mode: 'retire' as const };
  assert.equal((await worker()(retirePlan)).status, 409);
  assert.equal((await worker()(switchPlan)).status, 409, 'The prepared candidate still needs an account and role proof');
  verdict = 'verified';
  assert.equal((await worker()({ ...switchPlan, preparationPlanId: randomUUID() })).status, 409);
  assert.equal((await worker()(switchPlan)).status, 503);
  const livePending = await worker()(switchPlan);
  assert.ok('body' in livePending && livePending.body.state === 'pending');
  assert.equal(activations, 1);
  assert.deepEqual(activeClient, candidate);
  assert.equal((await worker()({ ...switchPlan, planId: randomUUID() })).status, 409);
  verdict = 'role_mismatch';
  const refused = await worker()(retirePlan);
  assert.ok('body' in refused && refused.body.state === 'role_mismatch');
  assert.deepEqual(revocations, []);
  assert.deepEqual((await vault.read('clients', command.previous.requestId, command.environment)).grant, original);
  const restorePlan = { ...switchPlan, mode: 'restore' as const };
  assert.equal((await worker()({ ...restorePlan, planId: randomUUID() })).status, 409);
  const activeDeployment = hostedDeployment;
  hostedDeployment = 'unreviewed-hosting-redeploy';
  assert.equal((await worker()(restorePlan)).status, 409);
  hostedDeployment = activeDeployment;
  assert.equal((await worker()(restorePlan)).status, 503);
  assert.equal(restorations, 1);
  const restored = await worker()(restorePlan);
  assert.deepEqual(restored, { status: 200, body: { state: 'restored',
    observedAt: new Date(time).toISOString(), expiresAt: challenge!.expiresAt, deploymentId: hostedDeployment } });
  assert.deepEqual(await worker()(restorePlan), restored);
  const restoredDeployment = hostedDeployment;
  hostedDeployment = 'unreviewed-after-restore';
  assert.equal((await worker()(restorePlan)).status, 409);
  hostedDeployment = restoredDeployment;
  assert.equal(restorations, 1);
  assert.ok(providerChecks >= 2);
  assert.deepEqual(revocations, []);
  assert.deepEqual(activeClient, original);
  assert.deepEqual((await vault.read('clients', command.requestId, command.environment)).grant, candidate);
  assert.equal((await worker()(retirePlan)).status, 409);
  assert.equal((await worker()({ ...command, mode: 'observe', planId: preparationPlanId })).status, 409);
  const freshPreparation = randomUUID();
  assert.equal((await worker()({ ...command, planId: freshPreparation })).status, 200);
  const freshSwitch = { ...switchPlan, planId: randomUUID(), preparationPlanId: freshPreparation };
  const freshRetirement = { ...freshSwitch, mode: 'retire' as const };
  verdict = 'verified';
  assert.equal((await worker()(freshSwitch)).status, 503);
  assert.ok('body' in await worker()(freshSwitch));
  assert.deepEqual(activeClient, candidate);
  verdict = 'verified';
  policyTag = 'q'.repeat(43);
  const drift = await worker()(freshRetirement);
  assert.ok('body' in drift && drift.body.state === 'account_mismatch');
  assert.deepEqual(revocations, []);
  policyTag = 'p'.repeat(43);
  assert.equal((await worker()(freshRetirement)).status, 503, 'Lost provider response must leave a resumable revocation');
  assert.deepEqual((await vault.read('clients', command.previous.requestId, command.environment)).grant, original);
  const tooLate = await worker()({ ...freshSwitch, mode: 'restore' });
  assert.ok('body' in tooLate && tooLate.body.state === 'irreversible');
  time = Date.parse(challenge!.expiresAt) + 1;
  const retired = await worker()(freshRetirement);
  assert.ok('body' in retired && retired.body.state === 'retired');
  assert.equal(retired.body.deploymentId, hostedDeployment);
  assert.deepEqual(await worker()(freshRetirement), retired);
  assert.equal(revocations.length, 2);
  assert.equal(revocations[0], revocations[1]);
  assert.equal((await vault.read('clients', command.previous.requestId, command.environment)).grant, undefined);
  assert.deepEqual((await vault.read('clients', command.requestId, command.environment)).grant, candidate);
  assert.deepEqual(activeClient, candidate);
});
