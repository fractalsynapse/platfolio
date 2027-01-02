import assert from 'node:assert/strict';
import test from 'node:test';
import {world,timestamp} from '../../../fixtures/entities/world.ts';
import {journal} from '../../../fixtures/entities/deployments.ts';

test('PF-1048 deploys only its purchased release and image while Compose keeps the source pin',()=>{
  const origin='http://127.0.0.1:4328';
  const w=world('app-purchase',origin);
  const receipt=w.editions.receipts.find(r=>r.id==='field-021')!;
  const entry=w.deployments.entries.find(d=>d.id==='field-notes-staging')!;
  assert.equal(receipt.orderId,'PF-1048');
  assert.equal(receipt.pin.releaseId,'0.2.1');
  assert.equal(receipt.pin.images![0]!.repository,'registry.example/field-021');
  assert.deepEqual(entry.applied,receipt.pin);
  assert.notEqual(entry.applied,receipt.pin);
  assert.deepEqual(w.deployments.environments.get('product-engineering-field-notes')!.find(e=>e.name==='staging')!.applied,receipt.pin);
  for(const invalid of [{orderId:'PF-1059'},{teamId:'other'},{pin:{...receipt.pin,images:[]}}])
    assert.throws(()=>journal(w.installation,w.apps,timestamp,'app-purchase',{...receipt,...invalid}),/PF-1048/);
  assert.equal(world('app-deployed',origin).deployments.entries.find(d=>d.id==='field-notes-staging')!.applied?.sourceCommit,'381f7ac');
});
