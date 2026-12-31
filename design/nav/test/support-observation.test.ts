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
