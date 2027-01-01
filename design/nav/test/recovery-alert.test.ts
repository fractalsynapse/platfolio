import assert from 'node:assert/strict';
import test from 'node:test';
import {world} from '../../fixtures/entities/world.ts';
import {receiveRecoveryAlert,recoveryMessage,recoveryAlerts,type RecoveryAlert} from '../../fixtures/operations/rollback-alert.ts';

for(const event of Object.keys(recoveryAlerts) as RecoveryAlert[]) test('scoped recovery notification '+event,async()=>{
  const origin='http://127.0.0.1:5000';
  const w=world(event.startsWith('worker-')?'service-overview':'spoke',origin);
  const existing=w.change;
  const before=structuredClone(w.deployments.environments.get('product-engineering-workbench'));
  const permissions=structuredClone(w.teams);
  assert.equal(recoveryMessage(w,event,'').status,409);
  const owner=w.teams.find(t=>t.id==='product-engineering')!;
  owner.role='member';
  assert.equal(receiveRecoveryAlert(w,event),false);
  owner.role='owner';
  assert.equal(receiveRecoveryAlert(w,event),true);
  assert.equal(receiveRecoveryAlert(w,event),false);
  assert.deepEqual(w.teams,permissions);
  assert.deepEqual(w.deployments.environments.get('product-engineering-workbench'),before);
  const link=recoveryMessage(w,event,'/preview');
  assert.equal(link.status,200);
  assert.ok((await link.text()).includes('href="/preview'+recoveryAlerts[event][1]+'"'));
  assert.equal(w.change,existing);
  if (event.startsWith('worker-')) {
    const record=[...w.incidentPlans.values()][0]!;
    assert.equal(record.plan.scope.appId,'product-engineering-starter-worker');
    assert.equal(record.plan.scope.environment,'staging');
    assert.equal(record.plan.blockers.length,event==='worker-missing'?1:0);
    const done=['worker-verified','worker-checkpoint','worker-recovered'].includes(event);
    assert.equal(record.operation?.state,done?'succeeded':undefined);
    if (!done) assert.equal(record.approval,undefined);
    if (['worker-checkpoint','worker-recovered','worker-restore'].includes(event)) {
      const point=w.services.workerCheckpoint!;
      assert.equal(point.scope.appId,'product-engineering-starter-worker');
      assert.equal(point.pin?.images?.[0]?.service,'worker');
      point.scope.appId='product-engineering-workbench';
      assert.equal(recoveryMessage(w,event,'').status,409);
    }
    return;
  }
  const environment=w.deployments.environments.get('product-engineering-field-notes')!.find(e=>e.name==='production')!;
  assert.equal(environment.state,'degraded');
  assert.equal(environment.applied?.releaseId,'0.2.2');
  const plan=w.incidentPlans.get('rollback-field-notes-021');
  assert.equal(plan?.approval,undefined);
  assert.equal(plan?.operation,undefined);
  if(event==='previous-image') assert.equal(plan,undefined);
  else {
    assert.equal(plan?.plan.proposed?.releaseId,'0.2.1');
    assert.equal(plan?.plan.blockers.length,event==='compatible-schema'?0:1);
  }
});
