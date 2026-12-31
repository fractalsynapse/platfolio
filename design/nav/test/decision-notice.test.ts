import assert from 'node:assert/strict';
import test from 'node:test';
import {catalog} from '../../viewer/catalog/index.ts';
import {world} from '../../fixtures/entities/world.ts';
import {decisionMail,decisionReceipt,details,receiveDecision} from '../../fixtures/operations/decision-notice.ts';
import {decisionScenarios} from '../../fixtures/scenarios/decisions.ts';

const origin='http://127.0.0.1:4328';
test('team activity notifications are owner scoped and cannot overwrite or advance decisions',async()=>{
  for (const [id,s] of Object.entries(catalog.screens)) for (const action of s.actions??[]) {
    const key=action.decisionNotice;
    if (!key) continue;
    const w=world(s.scenario!,origin);
    const {event,path,job}=details(key);
    const team=w.teams.find(t=>t.id===(event.world==='hub'?'fractalsynapse':'product-engineering'))!;
    const current=w.change;
    assert.equal(decisionMail(w,key,'').status,409);
    team.role='member';
    assert.equal(receiveDecision(w,key),false);
    team.role='owner';
    assert.equal(receiveDecision(w,key),true,id+' '+key);
    assert.equal(receiveDecision(w,key),false);
    const record=w.incidentPlans.get(event.id)!;
    assert.equal(record.decision,decisionScenarios[key]);
    assert.equal(record.plan.scope.teamId,team.id);
    assert.equal(record.plan.scope.installationId,w.session.installationId);
    assert.equal(record.operation?.state,job?event.phase:undefined);
    const mail=decisionMail(w,key,'/preview/review');
    assert.equal(mail.status,200);
    assert.ok((await mail.text()).includes('href="/preview/review'+path+'"'));
    assert.equal(w.writes.size,0);
    assert.equal(w.change,current);
    team.role='member';
    assert.equal(decisionReceipt(w,key),undefined);
    team.role='owner';
    record.plan.digest+='stale';
    assert.equal(decisionReceipt(w,key),undefined);
  }
});
