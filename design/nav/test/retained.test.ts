import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {refreshStoppedSummary,recoveryOperation} from '../../fixtures/operations/recovery.ts';
import {approve,transition} from '../../fixtures/operations/lifecycle.ts';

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
