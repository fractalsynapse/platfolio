import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {refreshStoppedSummary,recoveryOperation} from '../../fixtures/operations/recovery.ts';
import {approve,transition,observeResume} from '../../fixtures/operations/lifecycle.ts';

test('stop and resume preserve the deployed Workbench staging release and volume', () => {
  const origin='http://127.0.0.1:4328';
  const w=world('recovery',origin);
  const path={teamId:'product-engineering',appId:'product-engineering-workbench',environment:'staging'};
  let current=w.deployments.environments.get(path.appId)!.find(e=>e.name==='staging')!;
  const pin=structuredClone(current.applied!);
  assert.equal(pin.releaseId,'0.3.9');
  for (const action of ['stop_keep_data','resume']) {
    recoveryOperation(w,'planEnvironmentChange',path,{action,expectedAppliedDigest:pin.digest},current);
    const change=w.change!;
    assert.equal(change.plan.action,action);
    assert.deepEqual(change.plan.expected,pin);
    assert.deepEqual(change.plan.proposed,pin);
    assert.ok(!change.approval && !change.operation);
    approve(change);
    const result=transition(change,'succeeded');
    assert.deepEqual(result.before,pin);
    assert.deepEqual(result.observed,pin);
    assert.ok(result.evidence.some(e=>e.link?.rel==='retained-volume' && e.reference==='PostgreSQL · workbench-staging'));
    current=change.environment;
    assert.equal(current.state,action==='resume'?'healthy':'stopped');
    assert.deepEqual(current.applied,pin);
  }
  assert.equal(refreshStoppedSummary(w),false);
  const stopped=world('stop-verified',origin);
  const receipt=structuredClone(stopped.change!.operation);
  assert.ok(refreshStoppedSummary(stopped));
  assert.equal(refreshStoppedSummary(stopped),false);
  assert.deepEqual(stopped.change!.operation,receipt);
  assert.deepEqual(stopped.change!.environment.applied,pin);
});

test('identity failure blocks an unapproved resume without changing the pin or volume',()=>{
  const w=world('resume-workloads','http://localhost');
  const c=w.change!;
  const before=structuredClone(c.plan);
  assert.equal(observeResume(w,'sign-in-failed'),false);
  assert.ok(observeResume(w,'identity-down'));
  assert.equal(observeResume(w,'identity-down'),false);
  assert.deepEqual({...c.plan,blockers:[]},before);
  assert.equal(c.plan.blockers.length,1);
  assert.equal(c.environment.state,'stopped');
  assert.ok(!c.operation && !c.approval);
});

test('application sign-in may fail only during verification of the approved original pin',()=>{
  const w=world('resume-verifying','http://localhost');
  const c=w.change!;
  const pin=structuredClone(c.plan.expected);
  const approval=structuredClone(c.approval);
  const operation=c.operation!.id;
  assert.equal(observeResume(w,'identity-down'),false);
  assert.ok(observeResume(w,'sign-in-failed'));
  assert.equal(observeResume(w,'sign-in-failed'),false);
  assert.deepEqual(c.environment.applied,pin);
  assert.deepEqual(c.approval,approval);
  assert.equal(c.operation!.id,operation);
  assert.equal(c.operation!.state,'failed');
  assert.equal(c.operation!.retryable,true);
  const stale=world('resume-verifying','http://localhost');
  stale.change!.approval!.digest+='changed';
  assert.equal(observeResume(stale,'sign-in-failed'),false);
});
