import {receiveDecision,decisionReceipt} from '../../fixtures/operations/decision-notice.ts';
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

test('the protected PF-1048 delivery creates one scoped inventory without deploying or copying',async()=>{
  const buyer=world('private-marketplace',origin);
  const apps=structuredClone(buyer.apps);
  assert.equal(receiptNotice(buyer,'issued','').status,409);
  assert.ok(receiveReceipt(buyer,'issued'));
  assert.equal(receiveReceipt(buyer,'issued'),false);
  assert.equal(receiveReceipt(buyer,'upstream'),false);
  assert.deepEqual(buyer.apps,apps);
  assert.deepEqual(buyer.editions.receipts.map(item=>item.id),['field-021','identity-130','workbench-040']);
  assert.ok(buyer.editions.receipts.every(item=>item.teamId==='product-engineering' &&
    buyer.editions.retained.get(item.id)?.status==='upstream_only'));
  const message=receiptNotice(buyer,'issued','/local');
  assert.equal(message.status,200);
  assert.ok((await message.text()).includes('href="/local'+receiptEvents.issued.path+'"'));
  assert.equal(receiveReceipt(world('hub',origin),'issued'),false);
});

test('the purchase observation binds staging to its verified receipt and preserves the acquired copy',()=>{
  const w=world('edition-retained',origin);
  const original=structuredClone(w.editions.retained);
  assert.equal(receiptNotice(w,'applied','/local').status,409);
  assert.ok(receiveReceipt(w,'applied'));
  assert.ok(!receiveReceipt(w,'applied'));
  assert.deepEqual(w.editions.retained,original);
  assert.equal(receiptNotice(w,'applied','/local').status,200);
  const entry=w.deployments.entries.find(d=>d.id==='field-notes-staging')!;
  assert.deepEqual(entry.applied,w.editions.receipts.find(r=>r.id==='field-021')!.pin);
  entry.applied!.images![0]!.digest='sha256:'+'0'.repeat(64);
  assert.equal(receiptNotice(w,'applied','/local').status,409);
  const other=world('edition-retained',origin);
  other.editions.retained.get('field-021')!.pin!.images![0]!.digest='sha256:'+'0'.repeat(64);
  assert.ok(!receiveReceipt(other,'applied'));
});

test('staging review requires both retained PF-1048 images and never authorizes the change',()=>{
  const key='review-stage-field-notes-022-ready-to-apply';
  for(const id of ['field-021','field-022']){
    const w=world('edition-pins',origin);
    const prior=structuredClone(w.editions.retained);
    assert.ok(receiveDecision(w,key));
    assert.ok(decisionReceipt(w,key));
    assert.deepEqual(w.editions.retained,prior);
    const review=w.incidentPlans.get('stage-field-notes-022')!;
    assert.equal(review.approval,undefined);
    assert.equal(review.operation,undefined);
    w.editions.retained.delete(id);
    assert.equal(decisionReceipt(w,key),undefined);
    const stale=world('edition-pins',origin);
    stale.editions.retained.get(id)!.pin!.images![0]!.digest='sha256:'+'0'.repeat(64);
    assert.equal(receiveDecision(stale,key),false);
    assert.equal(stale.incidentPlans.size,0);
  }
  assert.equal(receiveDecision(world('edition-retained',origin),key),false);
});

test('a private sign-in notification preserves the retained purchase and requires the original buyer',async()=>{
  const w=world('edition-retained',origin);
  const previous=structuredClone(w.editions.receipts);
  assert.equal(receiptNotice(w,'login','').status,409);
  assert.equal(receiveReceipt(w,'login'),true);
  assert.equal(receiveReceipt(w,'login'),false);
  assert.match(await receiptNotice(w,'login','').text(),/field-021"/);
  assert.match(await receiptNotice(w,'login','/preview').text(),/field-021[?]authenticate=1"/);
  assert.deepEqual(w.editions.receipts,previous);
  w.session.installationId='hub';
  assert.equal(receiptNotice(w,'login','').status,409);
  const changed=world('edition-retained',origin);
  changed.editions.receipts[0]!.orderId='PF-1059';
  assert.equal(receiveReceipt(changed,'login'),false);
});
