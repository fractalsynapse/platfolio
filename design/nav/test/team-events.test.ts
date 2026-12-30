import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {observeTeam} from '../../fixtures/operations/team-events.ts';

const hub=()=>world('hub','http://127.0.0.1');

test('Railway requires an active grant to the exact workspace and cannot consume runner capacity',()=>{
  const w=hub();
  const railway=w.access.byTeam.get('fractalsynapse')!.find(c=>c.id==='railway')!;
  const scope=railway.usedBy![0]!;
  scope.spokeId='other';
  assert.equal(observeTeam(w,'sandbox-railway'),false);
  scope.spokeId='studio-sandbox';
  railway.status='expired';
  assert.equal(observeTeam(w,'sandbox-railway'),false);
  railway.status='verified';
  assert.equal(observeTeam(w,'sandbox-railway'),true);
  assert.equal(observeTeam(w,'sandbox-runner'),false);
  assert.equal(w.fleet.runners[0]!.workspaceCount,0);
});

test('runner recovery binds a healthy host to the exact approved fleet revision once',()=>{
  const w=hub();
  const runner=w.fleet.runners[0]!;
  const row=w.fleet.inventory.servers[0]!;
  row.bindingRevision++;
  assert.equal(observeTeam(w,'sandbox-runner'),false);
  row.bindingRevision--;
  runner.state='offline';
  assert.equal(observeTeam(w,'sandbox-runner'),false);
  runner.state='ready';
  assert.equal(runner.workspaceCount,0);
  assert.equal(observeTeam(w,'sandbox-runner'),true);
  assert.equal(observeTeam(w,'sandbox-runner'),false);
  assert.equal(observeTeam(w,'sandbox-railway'),false);
  assert.equal(runner.workspaceCount,1);
});
