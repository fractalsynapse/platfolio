import assert from 'node:assert/strict';
import test from 'node:test';
import {world} from '../../fixtures/entities/world.ts';
import {receiveReceipt,receiptNotice,receiptEvents} from '../../fixtures/operations/editions.ts';

const origin='http://127.0.0.1:4328';

test('a covered receipt notification retains older pinned images and never starts a registry copy',async()=>{
  for(const event of ['upstream','scoped'] as const) {
    const w=world('edition-retained',origin);
    const original=structuredClone(w.editions.receipts);
    const retained=structuredClone(w.editions.retained);
    assert.equal(receiptNotice(w,event,'').status,409);
    assert.ok(receiveReceipt(w,event));
    assert.equal(receiveReceipt(w,event),false);
    assert.deepEqual(w.editions.receipts.slice(1),original);
    for(const [key,item] of retained) assert.deepEqual(w.editions.retained.get(key),item);
    assert.equal(w.editions.retained.get('field-023')!.status,'upstream_only');
    assert.equal(w.editions.receipts[0]!.pin.images![0]!.repository,receiptEvents[event].repository+'/field-023');
    const notice=receiptNotice(w,event,'/local');
    assert.ok((await notice.text()).includes('href="/local'+receiptEvents[event].path+'"'));
    assert.equal(receiptNotice(w,event==='scoped'?'upstream':'scoped','').status,409);
  }
});

test('missing membership, stale coverage and unverified pins cannot release a new acquisition',()=>{
  for(const problem of ['member','expired','pin']) {
    const w=world('edition-retained',origin);
    if(problem==='member') w.teams.find(t=>t.id==='product-engineering')!.role='member';
    if(problem==='expired') w.editions.coverage.get('product-engineering')!.state='expired';
    if(problem==='pin') w.editions.retained.get('field-021')!.status='failed';
    assert.equal(receiveReceipt(w,'upstream'),false);
    assert.equal(w.editions.receipts.length,3);
  }
});
