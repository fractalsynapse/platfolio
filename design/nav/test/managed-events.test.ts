import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {observeService} from '../../fixtures/managed/events.ts';
import {startManaged} from '../../fixtures/managed/install.ts';

function setup(source:string) {
  const w=world('managed','http://127.0.0.1');
  startManaged(w,'managed-app-'+source);
  return w;
}

test('another storage provider cannot grant or discard the pending Archives request',()=>{
  const w=setup('storage-wait');
  const pending=w.services.bindings.find(b=>b.serviceId==='archives')!;
  const before=structuredClone(pending);
  assert.equal(pending.state,'requested');
  assert.ok(observeService(w,'alternative-connected'));
  assert.deepEqual(w.services.bindings.find(b=>b.serviceId==='archives'),before);
  assert.equal(w.services.bindings.find(b=>b.serviceId==='treedx')?.state,'ready');
  assert.equal(w.services.catalog.find(s=>s.id==='archives')?.publicationState,'retired');
  assert.ok(!observeService(w,'alternative-connected'));
});

test('service observations refuse the wrong grant state, deployment or role',()=>{
  const w=setup('install');
  assert.ok(!observeService(w,'grant-restored'));
  assert.ok(!observeService(setup('ready'),'storage-withdrawn'));
  w.teams.find(t=>t.id==='product-engineering')!.role='member';
  assert.ok(!observeService(w,'archives-published'));
  assert.equal(w.services.bindings.find(b=>b.serviceId==='treedx')?.state,'ready');
});
