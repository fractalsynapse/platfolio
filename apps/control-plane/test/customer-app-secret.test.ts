import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { encryptAppSecret } from '@platfolio/workspaces/recovery-crypto';
import { customerDeploymentCommands } from '../../../scripts/customer-deployment-commands.ts';
import { customerOpenBao } from '../../../scripts/customer-openbao.ts';

test('the spoke worker accepts the secret envelope only for its bound request', async () => {
  const bao = customerOpenBao('http://127.0.0.1:8200', 'fixture', tmpdir(), async () => {
    assert.fail('An app secret handoff does not call the Vault API');
  });
  const target = { id: randomUUID(), name: 'starter-web', teamId: 'team-fixture', workspaceId: 'fixture', provider: 'railway' as const };
  const name = 'SESSION_KEY';
  const value = 'fixture\nmultiline';
  const address = { teamId: target.teamId, appId: target.id, environment: 'production' as const, name, requestKey: randomUUID() };
  const envelope = await encryptAppSecret(bao.publicKey, address, value);
  const body = { target, environment: address.environment, requestKey: address.requestKey, planHash: 'a'.repeat(64),
    secret: { services: ['web'], name }, envelope };
  let writes = 0;
  const run = customerDeploymentCommands(target.teamId, {
    async appDomains() { assert.fail('Secret placement does not manage domains'); },
    async appSecretConfiguration(input, secrets, received) {
      assert.deepEqual(input.target, target);
      assert.deepEqual(secrets, [body.secret]);
      assert.equal(received, value);
      writes++;
      return [{ name, status: 'set' }];
    },
    async observeSettled() { assert.fail('Secret placement does not request a deployment observation'); },
  }, () => undefined, bao.decryptHandoff);
  const place = (input = body) => run({ action: 'hosting-secret-place', body: input });
  assert.equal((await place({ ...body, target: { ...target, teamId: 'other-fixture' } })).status, 404);
  assert.equal((await place({ ...body, target: { ...target, id: randomUUID() } })).status, 422);
  assert.equal((await place({ ...body, requestKey: randomUUID() })).status, 422);
  assert.equal((await place({ ...body, secret: { ...body.secret, name: 'OTHER_KEY' } })).status, 422);
  assert.equal(writes, 0);
  assert.deepEqual(await place(), { status: 200, body: [{ name, status: 'set' }] });
  assert.equal(writes, 1);
});
