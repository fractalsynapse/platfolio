import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../../fixtures/entities/world.ts';
import {startLaunch,recordOwnerReport} from '../../../fixtures/operations/launch.ts';
import {launchMail,launchMessage} from '../../../fixtures/runtime/launch-mail.ts';
import {launchHistoryPair,workspaceProof} from './workspace-plan.ts';

test('launch history preserves the active dashboard and rejects missing grant scope and wrong pins',()=>{
  const origin='http://127.0.0.1:4328';
  for (const key of Object.keys(launchMail) as (keyof typeof launchMail)[]) {
    const source=world('hub',origin);
    const before=structuredClone(source.spokes);
    const w=world(key,origin);
    startLaunch(w);
    const open=()=>launchMessage(source,w,key,origin).status;
    assert.equal(open(),200,key);
    assert.deepEqual(source.spokes,before);
    if (key==='launch-placement' || key==='launch-verified') {
      const pair=[key==='launch-placement'?'dashboard-teams-fractalsynapse-spokes-new-integration-launch-review-71db9876':
        'dashboard-teams-fractalsynapse-spokes-new-integration-launch-verified-9223346d',launchMail[key].destination];
      assert.ok(workspaceProof(w,key==='launch-placement'?'create':'apply'));
      assert.ok(launchHistoryPair(key,pair[1]!,pair));
      assert.ok(!launchHistoryPair(key,pair[0]!,pair));
      assert.ok(!launchHistoryPair(key,pair[1]!,[...pair,'unknown']));
    }
    const owner=source.teams.find(t=>t.id==='fractalsynapse')!;
    owner.role='member';
    assert.equal(open(),409,key);
    owner.role='owner';
    if (w.change) w.change.plan.proposed!.digest='sha256:'+'1'.repeat(64);
    else w.spokes.find(s=>s.id==='studio-sandbox')!.packageReleaseId='studio-next';
    assert.equal(open(),409,key);
  }
});

test('credential retirement requires a current provider and is scoped to one ready workspace',()=>{
  for(const mode of ['pending','runner','railway'] as const) {
    const w=world('launch-ready','http://127.0.0.1:4328');
    startLaunch(w);
    const site=w.spokes.find(s=>s.id==='studio-sandbox')!;
    const rail=w.access.byTeam.get('fractalsynapse')!.find(c=>c.id==='railway')!;
    const node=w.fleet.runners[0]!;
    node.state='offline';
    rail.status='expired';
    assert.equal(recordOwnerReport(w,mode),false);
    node.state='ready';
    rail.status='verified';
    assert.ok(recordOwnerReport(w,mode));
    assert.equal(recordOwnerReport(w,mode),false);
    assert.equal(site.evidence?.[0]?.reference,mode==='pending'?undefined:'first-sign-in-password-retired');
    assert.equal(site.packageReleaseId,'studio-release');
  }
});
