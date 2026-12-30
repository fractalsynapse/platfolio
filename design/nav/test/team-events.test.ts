import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {observeTeam} from '../../fixtures/operations/team-events.ts';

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
