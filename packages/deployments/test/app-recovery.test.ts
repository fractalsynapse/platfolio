import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { appRecoveryPurpose } from '../../contracts/src/app-recovery-handoff.ts';
import type { AppRecoveryWorker } from '../../contracts/src/customer-hosting-commands.ts';
import { AppRecoveryStateSchema, type AppAccessGrantIntent } from '../../contracts/src/app-access-authority.ts';
import { customerAppRecovery } from '../src/hosting/customer-app-recovery.ts';

function fixture() {
  const issuer = 'https://identity.example.test/realms/apps';
  const environment = 'production';
  const deploymentId = randomUUID();
  const hostingDeploymentId = 'fixture-running-deployment';
  const teamId = 'fixture-team';
  const appId = randomUUID();
  const address = 'owner@example.test';
  const subject = randomUUID();
  const grantId = randomUUID();
  let grantRevision = randomUUID();
  let subjectReads = 0;
  let changed = false;
  let lost = false;
  let overbroad = false;
  let sends = 0;
  const binding = {
    target: { id: appId, teamId, name: 'fixture-app', provider: 'railway', workspaceId: 'fixture-workspace',
      projectId: 'fixture-project', image: 'fixture.example.test/app', planHash: 'sha256:' + 'a'.repeat(64) },
    callback: 'https://app.example.test/auth/callback', environment, dependencyId: 'sign-in',
    controlPlaneIssuer: 'https://identity.example.test/realms/control-plane', hostingDeploymentId, requiredInputs: ['OIDC_ISSUER'],
  } satisfies Extract<AppRecoveryWorker, { mode: 'read' }>['binding'];
  const requestKey = randomUUID();
  const state = new Map<string, { grant: object; version: number }>();
  const vault = {
    publicKey: 'fixture-key',
    identity: {
      async read<T>(_kind: string, id: string, scope: string) {
        assert.equal(scope, environment);
        const saved = state.get(id);
        return { grant: saved?.grant as T | undefined, version: saved?.version ?? 0 };
      },
      async write(_kind: string, id: string, scope: string, grant: object, version: number) {
        assert.equal(scope, environment);
        assert.equal(version, state.get(id)?.version ?? 0);
        state.set(id, { grant, version: version + 1 });
      },
    },
    decryptHandoff(purpose: string, envelope: string) {
      assert.equal(purpose, appRecoveryPurpose({ teamId, appId, environment, deploymentId, requestKey }));
      assert.equal(envelope, 'fixture-encrypted-handoff');
      return JSON.stringify({ clientId: 'recover-app-users', clientSecret: 'local-fixture-service-account-secret' });
    },
  };
  const policy = { mode: 'invite_only' as const, roles: ['administrator'], enrollment: 'verified' as const };
  const access = async (_binding: unknown, intent?: AppAccessGrantIntent) => {
    if (!intent) return { status: 200, body: { state: 'observed', issuer, policy } } as const;
    assert.deepEqual(intent, { action: 'inspect_grant', id: grantId });
    subjectReads++;
    return { status: 200, body: { revision: changed && subjectReads > 1 ? randomUUID() : grantRevision,
      hostingDeploymentId, subject, grant: { id: grantId, address, role: 'administrator',
        status: 'active' as const, delivery: 'sent' as const, expiresAt: '2030-01-01T00:00:00.000Z' } } } as const;
  };
  const protocol = issuer + '/protocol/openid-connect';
  const user = new URL('/admin/realms/apps/users/' + subject, issuer).href;
  const request: typeof fetch = async (url, init) => {
    assert.equal(init?.redirect, 'error');
    if (url === issuer + '/.well-known/openid-configuration') return Response.json({
      issuer, token_endpoint: protocol + '/token', authorization_endpoint: protocol + '/auth', jwks_uri: protocol + '/certs',
    });
    if (url === protocol + '/token') {
      assert.equal(init?.method, 'POST');
      assert.equal(String(init.body).includes('grant_type=client_credentials'), true);
      const claims = Buffer.from(JSON.stringify({ iss: issuer, azp: 'recover-app-users', exp: Date.now() / 1000 + 60,
        resource_access: { 'realm-management': { roles: overbroad ? ['manage-users', 'manage-clients'] : ['manage-users'] } },
      })).toString('base64url');
      return Response.json({ access_token: 'e30.' + claims + '.signature' });
    }
    if (url === user) return Response.json({ id: subject, email: address, emailVerified: true, enabled: true });
    assert.equal(url, user + '/execute-actions-email?lifespan=900');
    assert.equal(init?.method, 'PUT');
    assert.deepEqual(JSON.parse(String(init.body)), ['UPDATE_PASSWORD']);
    sends++;
    if (lost) throw new Error('Issuer response lost after dispatch');
    return new Response(null, { status: 204 });
  };
  const recover = customerAppRecovery(vault, access, request);
  const scope = { binding, deploymentId };
  const configure = () => recover({ ...scope, mode: 'configure', requestKey, envelope: 'fixture-encrypted-handoff', revision: 0 });
  const send = () => {
    const input = { ...scope, mode: 'send', issuer, hostingDeploymentId, grantId, grantRevision, revision: 1,
      operationId: randomUUID(), approvedUntil: new Date(Date.now() + 60_000).toISOString(),
      accountDigest: createHash('sha256').update(JSON.stringify([subject, address])).digest('hex') } as const;
    return () => recover(input);
  };
  return { configure, send, disconnect: () => recover({ ...scope, mode: 'disconnect', revision: 1 }),
    read: () => recover({ ...scope, mode: 'read' }), sent: () => sends,
    broaden: () => { overbroad = true; }, changeGrant: () => { grantRevision = randomUUID(); },
    changeAfterLookup: () => { changed = true; }, dropReply: () => { lost = true; } };
}

test('delegated recovery uses the exact verified issuer account and applies an approval once', async () => {
  const f = fixture();
  assert.equal(AppRecoveryStateSchema.parse((await f.read()).body).state, 'unconfigured');
  assert.equal(AppRecoveryStateSchema.parse((await f.configure()).body).revision, 1);
  assert.equal(AppRecoveryStateSchema.parse((await f.configure()).body).revision, 1);
  assert.equal(AppRecoveryStateSchema.parse((await f.read()).body).state, 'ready');
  const send = f.send();
  const sent = { status: 200, body: { outcome: 'sent' } };
  assert.deepEqual(await send(), sent);
  assert.deepEqual(await send(), sent);
  assert.equal(f.sent(), 1);
  const stale = f.send();
  f.changeGrant();
  assert.deepEqual(await stale(), { status: 412 });
  assert.equal(AppRecoveryStateSchema.parse((await f.disconnect()).body).state, 'unconfigured');
  assert.deepEqual(await f.send()(), { status: 412 });
  assert.equal(f.sent(), 1);
});

test('delegated recovery rejects overbroad authority and a grant changed before dispatch', async () => {
  const f = fixture();
  f.broaden();
  assert.deepEqual(await f.configure(), { status: 422 });
  assert.equal(f.sent(), 0);
  const g = fixture();
  await g.configure();
  g.changeAfterLookup();
  assert.deepEqual(await g.send()(), { status: 412 });
  assert.equal(g.sent(), 0);
});

test('delegated recovery never resends after an unconfirmed issuer response', async () => {
  const f = fixture();
  await f.configure();
  f.dropReply();
  const send = f.send();
  const unchanged = { status: 200, body: { outcome: 'unconfirmed' } };
  assert.deepEqual(await send(), unchanged);
  assert.deepEqual(await send(), unchanged);
  assert.equal(f.sent(), 1);
});
