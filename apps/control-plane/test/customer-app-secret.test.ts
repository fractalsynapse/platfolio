import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { encryptAppSecret } from '@platfolio/workspaces/recovery-crypto';
import { customerDeploymentCommands } from '../../../packages/deployments/src/hosting/customer-deployment-commands.ts';
import { customerOpenBao } from '../../../packages/deployments/src/hosting/customer-openbao.ts';

test('the spoke worker accepts the secret envelope only for its bound request', async () => {
  const target = { id: randomUUID(), name: 'starter-web', teamId: 'team-fixture', workspaceId: 'fixture', provider: 'railway' as const };
  const name = 'SESSION_KEY';
  const value = 'fixture\nmultiline';
  const stored = new Map<string, { data: { services: string[]; value: string }; metadata: { version: number } }>();
  let vaultWritable = false;
  const bao = customerOpenBao('http://127.0.0.1:8200', 'fixture', tmpdir(), async (input, options) => {
    const path = new URL(String(input)).pathname;
    if (path === '/v1/auth/approle/login') return Response.json({ auth: { client_token: 'fixture-worker' } });
    assert.match(path, /^\/v1\/customer-launch\/data\/app-secrets\/[0-9a-f]{64}$/);
    assert.equal(new Headers(options?.headers).get('x-vault-token'), 'fixture-worker');
    const previous = stored.get(path);
    if (!options?.body) return previous ? Response.json({ data: previous }) : new Response(null, { status: 404 });
    if (!vaultWritable) return new Response(null, { status: 403 });
    const { options: { cas }, data } = JSON.parse(String(options.body));
    assert.equal(cas, previous?.metadata.version ?? 0);
    stored.set(path, { data, metadata: { version: cas + 1 } });
    return Response.json({});
  });
  const address = { teamId: target.teamId, appId: target.id, environment: 'production' as const, name, requestKey: randomUUID() };
  const envelope = await encryptAppSecret(bao.publicKey, address, value);
  const body = { target, environment: address.environment, requestKey: address.requestKey, planHash: 'a'.repeat(64),
    secret: { services: ['web'], name }, envelope };
  let writes = 0;
  let scoped = true;
  const run = customerDeploymentCommands(target.teamId, {
    async appDomains() { assert.fail('Secret placement does not manage domains'); },
    async appSecretConfiguration(input, secrets, received) {
      assert.deepEqual(input.target, target);
      assert.deepEqual(secrets, [body.secret]);
      if (received === undefined) return scoped ? [{ name, status: 'missing' }] : undefined;
      assert.equal(await bao.appSecrets.read(address, 'web'), value);
      assert.equal(received, value);
      writes++;
      return [{ name, status: 'set' }];
    },
    async observeSettled() { assert.fail('Secret placement does not request a deployment observation'); },
  }, () => undefined, bao);
  const place = (input = body) => run({ action: 'hosting-secret-place', body: input });
  assert.equal((await place({ ...body, target: { ...target, teamId: 'other-fixture' } })).status, 404);
  assert.equal((await place({ ...body, target: { ...target, id: randomUUID() } })).status, 422);
  assert.equal((await place({ ...body, requestKey: randomUUID() })).status, 422);
  assert.equal((await place({ ...body, secret: { ...body.secret, name: 'OTHER_KEY' } })).status, 422);
  scoped = false;
  assert.equal((await place()).status, 404);
  scoped = true;
  assert.equal((await place()).status, 503);
  assert.equal(stored.size, 0);
  assert.equal(writes, 0);
  vaultWritable = true;
  assert.deepEqual(await place(), { status: 200, body: [{ name, status: 'set' }] });
  assert.equal(writes, 1);
  assert.equal(await bao.appSecrets.read(address, 'worker'), undefined);
  assert.equal(await bao.appSecrets.read({ ...address, environment: 'staging' }, 'web'), undefined);
  assert.equal(await bao.appSecrets.read({ ...address, appId: randomUUID() }, 'web'), undefined);

  const draft = { ...address, appId: randomUUID(), requestKey: randomUUID() };
  const draftTarget = { id: draft.appId, name: 'new-starter-web', teamId: draft.teamId, provider: 'railway' as const };
  const draftEnvelope = await encryptAppSecret(bao.publicKey, draft, value);
  const draftBody = { target: draftTarget, environment: draft.environment, requestKey: draft.requestKey,
    secret: body.secret, envelope: draftEnvelope };
  const presence = () => run({ action: 'hosting-draft-secret-presence',
    body: { target: draftTarget, environment: draft.environment, secrets: [body.secret] } });
  assert.deepEqual(await presence(), { status: 200, body: [{ name, status: 'missing' }] });
  assert.equal((await run({ action: 'hosting-draft-secret-save', body: { ...draftBody, environment: 'staging' } })).status, 422);
  assert.deepEqual(await run({ action: 'hosting-draft-secret-save', body: draftBody }),
    { status: 200, body: [{ name, status: 'set' }] });
  assert.deepEqual(await presence(), { status: 200, body: [{ name, status: 'set' }] });
  assert.equal(await bao.appSecrets.read(draft, 'web'), value);
  assert.equal(writes, 1, 'draft operations never place secrets in Railway');
});
