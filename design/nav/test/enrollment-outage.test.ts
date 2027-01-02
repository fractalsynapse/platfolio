import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {failNextEnrollment,setupOperation} from '../../fixtures/operations/setup.ts';

test('an enrollment failure preserves completed setup steps and requires a new request', () => {
  const origin='http://127.0.0.1:4328';
  for (const scenario of ['hub','setup-ready','setup-retry','setup-connected'] as const)
    assert.equal(failNextEnrollment(world(scenario,origin)),false);
  const w=world('setup-services',origin);
  const owner=w.owner!;
  const before=structuredClone(owner.setup);
  assert.ok(failNextEnrollment(w));
  assert.ok(!failNextEnrollment(w));
  const request=(teamId:string)=>setupOperation(w,'enrollMarketplace',{teamId},{hubTeamId:'fractalsynapse'});
  request('wrong-team');
  assert.equal(owner.jobs.size,0);
  assert.deepEqual(owner.setup,before);
  request('product-engineering');
  assert.deepEqual(owner.setup,{...before,marketplace:'failed'});
  assert.equal(owner.jobs.get('enroll-marketplace-1')?.state,'failed');
  assert.equal(owner.jobs.get('enroll-marketplace-1')?.evidence[0]?.result,'failed');
  assert.ok(!failNextEnrollment(w));
  request('product-engineering');
  assert.equal(owner.jobs.get('enroll-marketplace-2')?.state,'succeeded');
  assert.equal(owner.jobs.get('enroll-marketplace-1')?.state,'failed');
  assert.deepEqual(owner.setup,{...before,marketplace:'connected',currentStep:'ready',required:false});
});
