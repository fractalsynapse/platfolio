import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {observeTeam,reissueInvitation} from '../../fixtures/operations/team-events.ts';

test('a successor keeps the roster owned and the former owner cannot repeat the transfer',()=>{
  const w=world('hub','http://127.0.0.1');
  const roster=w.members.get('fractalsynapse')!;
  const other=structuredClone(w.members.get('design-studio'));
  assert.ok(observeTeam(w,'ownership-transferred'));
  assert.equal(w.teams.find(t=>t.id==='fractalsynapse')?.role,'member');
  assert.deepEqual(roster.filter(m=>m.role==='owner').map(m=>m.id),['sam']);
  assert.deepEqual(w.members.get('design-studio'),other);
  assert.ok(!observeTeam(w,'ownership-transferred'));
});

test('a replacement invitation does not restore membership or consume the unrelated invitation',()=>{
  const w=world('member','http://127.0.0.1');
  const other=structuredClone(w.invitations[0]);
  assert.ok(observeTeam(w,'invited-again'));
  assert.ok(!w.teams.some(t=>t.id==='fractalsynapse'));
  assert.deepEqual(w.members.get('fractalsynapse')!.map(m=>m.id),['sam']);
  assert.deepEqual(w.invitations[1],other);
  assert.equal(w.invitations[0]?.status,'pending');
  assert.ok(!observeTeam(w,'invited-again'));
});

test('expiry requires a matching verified invitee and affects one invitation only',()=>{
  const w=world('invited','http://127.0.0.1');
  const other=structuredClone(w.invitations[1]);
  assert.ok(!observeTeam(world('hub','http://127.0.0.1'),'invite-expired'));
  assert.ok(observeTeam(w,'invite-expired'));
  assert.equal(w.invitations[0]?.status,'expired');
  assert.deepEqual(w.invitations[1],other);
  assert.ok(!observeTeam(w,'invite-expired'));
});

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

test('first session clears account data without removing the former owner from the team',()=>{
  const w=world('empty','http://127.0.0.1');
  const roster=structuredClone(w.members);
  assert.ok(observeTeam(w,'first-session'));
  assert.equal(w.session.subjectId,'newcomer');
  assert.deepEqual(w.teams,[]);
  assert.deepEqual(w.notifications,[]);
  assert.deepEqual(w.members,roster);
  assert.ok(!observeTeam(w,'first-session'));
  assert.ok(!observeTeam(hub(),'first-session'));
});

test('a withdrawn replacement cannot revoke an unrelated invitation or be consumed twice',()=>{
  const w=world('invited','http://127.0.0.1');
  const other=structuredClone(w.invitations[1]);
  assert.ok(!observeTeam(w,'invite-recalled'));
  assert.ok(reissueInvitation(w));
  assert.equal(w.invitations[0]?.id,'missing');
  assert.ok(!reissueInvitation(w));
  assert.ok(observeTeam(w,'invite-recalled'));
  assert.ok(!observeTeam(w,'invite-recalled'));
  assert.deepEqual(w.invitations,[other]);
});

import {startLaunch} from '../../fixtures/operations/launch.ts';

test('first sign-in after the update preserves the installer and completed operation',()=>{
  const w=world('launch-updated','http://127.0.0.1');
  startLaunch(w);
  const site=w.spokes.find(s=>s.id==='studio-sandbox')!;
  const team=w.teams.find(t=>t.id==='fractalsynapse')!;
  const receipt=structuredClone(w.change!.operation);
  team.role='member';
  assert.equal(observeTeam(w,'sandbox-owner'),false);
  team.role='owner';
  site.packageReleaseId='studio-release';
  assert.equal(observeTeam(w,'sandbox-owner'),false);
  site.packageReleaseId='studio-next';
  assert.equal(observeTeam(w,'sandbox-owner'),true);
  assert.equal(observeTeam(w,'sandbox-owner'),false);
  assert.equal(site.evidence?.[0]?.reference,'first-sign-in-password-retired');
  assert.equal(site.packageReleaseId,'studio-next');
  assert.deepEqual(w.change!.operation,receipt);
});
