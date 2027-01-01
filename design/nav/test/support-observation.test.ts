import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {observeWorker,workerEvents,type WorkerEvent} from '../../fixtures/operations/triage.ts';
import type {Scenario} from '../../fixtures/scenarios/index.ts';

test('Only the private support owner sees scoped worker events, without executing or publishing',()=>{
  for (const key of Object.keys(workerEvents) as WorkerEvent[]) {
    const [from,to]=workerEvents[key];
    const start=()=>world(('triage-'+from) as Scenario,'http://127.0.0.1:4330');
    const w=start();
    const desk=structuredClone(w.triage.queue);
    const config=structuredClone(w.triage.agent.config);
    const drafts=structuredClone(w.support.drafts);
    const member=start();
    member.teams.find(t=>t.id==='fractalsynapse')!.role='member';
    assert.equal(observeWorker(member,key),undefined);
    const changed=start();
    changed.triage.agent.config.revision=2;
    assert.equal(observeWorker(changed,key),undefined);
    assert.ok(observeWorker(w,key));
    assert.equal(observeWorker(w,key),undefined);
    assert.deepEqual(w.triage.agent,world(('triage-'+to) as Scenario,w.installation.origin).triage.agent);
    assert.deepEqual(w.triage.agent.config,{...config,enabled:key!=='disabled'});
    assert.deepEqual(w.triage.queue,desk);
    assert.deepEqual(w.support.drafts,drafts);
    assert.equal(w.writes.size,0);
    assert.equal(w.triage.authorizationPending,false);
    if (key==='approved-read') assert.deepEqual(w.triage.agent.tools,['readSupportIntake']);
    if (key==='declined-read') assert.deepEqual(w.triage.agent.tools,[]);
  }
});

test('Private notes require the original team, report, attachment and owner',async()=>{
  const {dispatch}=await import('../../fixtures/operations/product.ts');
  const w=world('triage-text','http://127.0.0.1:4330');
  const report=w.triage.queue[0]!.report;
  const url=w.installation.origin+'/api/v2/teams/fractalsynapse/support/projects/platfolio/reports/'+report.id+'/attachments/note';
  const get=(address:string)=>dispatch(w,new Request(address));
  const file=await get(url);
  assert.equal(file.status,200);
  assert.equal(file.headers.get('Cache-Control'),'no-store');
  assert.equal(file.headers.get('Content-Type'),'application/octet-stream');
  assert.equal(await file.text(),'Redacted DNS report · preview.studio.example');
  for (const [key,change] of [['fractalsynapse','other'],['platfolio','other'],[report.id,w.triage.queue[1]!.report.id],['note','other']] as const)
    assert.equal((await get(url.replace(key,change))).status,404);
  w.teams.find(t=>t.id==='fractalsynapse')!.role='member';
  assert.equal((await get(url)).status,404);
});
