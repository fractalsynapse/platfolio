import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {observeDependency,validVisit} from '../../fixtures/runtime/dependency-events.ts';

const origin='http://127.0.0.1:4328';

test('a pending request stays pending when the confirmation expires',()=>{
  const w=world('service-requested',origin);
  const request=structuredClone(w.services.requests);
  assert.ok(observeDependency(w,'pending'));
  assert.equal(observeDependency(w,'pending'),false);
  assert.deepEqual(w.services.requests,request);
  assert.equal(w.services.bindings[0]!.state,'requested');
  assert.equal(observeDependency(world('service-approved',origin),'pending'),false);
});

test('offering a successor preserves the active contract and needs a verified scoped binding',()=>{
  const w=world('service-recheck',origin);
  const original=structuredClone(w.services.bindings[0]);
  assert.ok(observeDependency(w,'successor'));
  assert.deepEqual(w.services.bindings[0],original);
  assert.equal(w.services.bindings[1]!.state,'approved');
  assert.equal(w.services.bindings[1]!.serviceId,'successor');
  assert.equal(observeDependency(w,'successor'),false);
  const wrong=world('service-recheck',origin);
  wrong.services.bindings[0]!.consumer.environment='production';
  assert.equal(observeDependency(wrong,'successor'),false);
  const missing=world('service-bound',origin);
  missing.services.bindings[0]!.evidence=[];
  assert.equal(validVisit(missing,'verified'),false);
});

test('the saved sign-in probe advances its own observation once',()=>{
  const w=world('service-connected',origin);
  const row=w.services.bindings[0]!;
  const before=row.evidence![0]!.observedAt;
  assert.ok(observeDependency(w,'recheck'));
  assert.notEqual(row.evidence![0]!.observedAt,before);
  assert.equal(observeDependency(w,'recheck'),false);
  assert.equal(row.serviceId,'identity');
});
