import assert from 'node:assert/strict';
import test from 'node:test';
import {world} from '../../../fixtures/entities/world.ts';
import {loseGrant} from '../../../fixtures/operations/connections.ts';

test('a provider loss preserves the original Workbench scope and cannot replay or cross installations',()=>{
  const origin='http://127.0.0.1:4328';
  for (const event of ['github','offline']) {
    const w=world('access-spoke',origin);
    const team='product-engineering';
    const row=w.access.byTeam.get(team)!.find(r=>r.id===(event==='github'?'github':'marketplace'))!;
    const saved=structuredClone(row);
    assert.ok(loseGrant(w,event));
    assert.deepEqual(row,{...saved,status:event==='github'?'expired':'revoked',evidence:{...saved.evidence,result:'failed'}});
    assert.ok(!loseGrant(w,event));
    assert.ok(!loseGrant(world('access-hub',origin),event));
    const other=world('access-spoke',origin);
    other.session.installationId='hub';
    assert.ok(!loseGrant(other,event));
  }
});

test('the build blocker requires the failed 0.4.0 attempt and retained 0.3.9 deployment',()=>{
  const origin='http://127.0.0.1:4328';
  const w=world('spoke',origin);
  const build=w.deployments.entries.find(d=>d.id==='example-build')!;
  const deployment=structuredClone(build);
  assert.ok(loseGrant(w,'build'));
  assert.deepEqual(build,deployment);
  for (const field of ['applied','desired'] as const) {
    const other=world('spoke',origin);
    other.deployments.entries.find(d=>d.id==='example-build')![field]!.releaseId='0.3.0';
    assert.ok(!loseGrant(other,'build'));
  }
});
