import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { InstallationCheckpointObserver } from '../../../packages/contracts/src/installation-provider.ts';
import type { InstallationDeploymentProvider } from '../../../packages/contracts/src/installation-deployment.ts';
import { retainedRailwayUpdateConnection } from '../src/railway-workspace-update.ts';

const scope = { teamId: 'team-fixture', workspaceId: 'a5b1757e-3ea1-4e20-8233-b629ef22b52f',
  projectId: 'b1651b21-01ef-4740-a3c1-cfce73bdff12', spokeId: 'c088866f-d4ba-4033-bbba-69a476d09416' };
const owner = { teamId: scope.teamId, personId: 'owner-fixture' };
const target = { id: scope.spokeId, workspaceId: scope.workspaceId, projectId: scope.projectId,
  name: 'fixture-spoke', requested: ['production'] as const };
const observer = {} as InstallationCheckpointObserver;

test('the retained workspace connection reuses its credential for the original spoke update only', async () => {
  const calls: string[] = [];
  let workspaceId = target.workspaceId;
  const provider: InstallationDeploymentProvider = { id: 'railway', contract: 'fixture',
    async bindWorkspace(token, id) {
      assert.equal(token, 'fixture-workspace-token');
      assert.equal(id, target.workspaceId);
      calls.push('verify connection');
      return { expires: Date.now() + 60_000, workspaces: [{ id: workspaceId, name: 'fixture-workspace' }],
        async launch() { assert.fail('update cannot launch a workspace'); },
        async maintain(current, action, seen, beforeWrite) {
          assert.deepEqual(current, target);
          assert.deepEqual(action, { action: 'update', environment: 'production' });
          assert.equal(seen, observer);
          await beforeWrite();
          calls.push('apply reviewed update');
        } };
    } };
  const env = { PLATFOLIO_RAILWAY_SPOKE_UPDATE_SCOPE: JSON.stringify(scope),
    PLATFOLIO_RAILWAY_SPOKE_UPDATE_TOKEN: 'fixture-workspace-token' };
  assert.equal(retainedRailwayUpdateConnection({ ...env, PLATFOLIO_RAILWAY_SPOKE_UPDATE_SCOPE: '' }, provider), undefined);
  const connect = retainedRailwayUpdateConnection(env, provider)!;
  for (const field of ['id', 'workspaceId', 'projectId'] as const) assert.equal(connect(owner, { ...target, [field]: 'foreign-fixture' }), undefined);
  assert.equal(connect({ ...owner, teamId: 'foreign-team' }, target), undefined);
  const { maintain } = connect(owner, target)!;
  const beforeWrite = async () => { calls.push('verify approval'); };
  await assert.rejects(maintain(target, { action: 'wipe' }, observer, beforeWrite), /limited to the reviewed spoke update/);
  await assert.rejects(maintain(target, { action: 'update', environment: 'staging' }, observer, beforeWrite), /limited to the reviewed spoke update/);
  assert.deepEqual(calls, []);
  await maintain(target, { action: 'update', environment: 'production' }, observer, beforeWrite);
  assert.deepEqual(calls, ['verify connection', 'verify approval', 'apply reviewed update']);
  workspaceId = 'foreign-workspace';
  await assert.rejects(maintain(target, { action: 'update', environment: 'production' }, observer, beforeWrite), /could not be verified/);
  assert.deepEqual(calls, ['verify connection', 'verify approval', 'apply reviewed update', 'verify connection']);
});
