import assert from 'node:assert/strict';
import test from 'node:test';
import {world} from '../../../fixtures/entities/world.ts';
import {receiveReview} from '../../../fixtures/operations/editions.ts';

test('a review observation cannot publish another release or repeat a completed event',()=>{
  const origin='http://127.0.0.1:4328';
  const hub=world('edition-review-official',origin);
  const official=hub.editions.submissions.find(s=>s.id==='official')!;
  const pending=hub.editions.submissions.find(s=>s.id==='pending')!;
  const digest=official.bundleDigest;
  assert.equal(official.releaseId,undefined);
  official.bundleDigest=pending.bundleDigest;
  assert.equal(receiveReview(hub,'official-published'),false);
  official.bundleDigest=digest;
  assert.equal(receiveReview(hub,'history-synced'),false);
  assert.equal(receiveReview(hub,'official-published'),true);
  assert.equal(official.releaseId,'integration-official');
  assert.equal(pending.status,'in_review');
  assert.equal(receiveReview(hub,'official-published'),false);

  const queue=world('edition-review-queue',origin);
  const records=structuredClone(queue.editions.submissions);
  assert.equal(receiveReview(queue,'official-published'),false);
  assert.equal(receiveReview(queue,'history-synced'),true);
  assert.equal(receiveReview(queue,'history-synced'),false);
  assert.deepEqual(queue.editions.submissions,records);
});

import {reviewerMessage} from '../../../fixtures/runtime/reviewer-mail.ts';
test('review notices require a distinct pending submission and an authorized hub session',()=>{
  const origin='http://127.0.0.1:4328';
  const source=world('hub',origin);
  for (const key of ['review-queue','review-official'] as const) {
    const target=world(key==='review-queue'?'edition-review-queue':'edition-review-official',origin);
    assert.equal(reviewerMessage(source,target,key,origin).status,200);
    assert.equal(reviewerMessage(world('spoke',origin),target,key,origin).status,409);
    assert.equal(reviewerMessage(source,target,key==='review-queue'?'review-official':'review-queue',origin).status,409);
    target.editions.submissions.find(s=>s.id===(key==='review-queue'?'pending':'official'))!.bundleDigest+='changed';
    assert.equal(reviewerMessage(source,target,key,origin).status,409);
    assert.equal(target.writes.size,0);
  }
});

test('a changed artifact invalidates only the exact pending review',()=>{
  const w=world('edition-review-decision','http://127.0.0.1:4328');
  const pending=w.editions.submissions.find(s=>s.id==='pending')!;
  const original=pending.bundleDigest;
  pending.bundleDigest+='different';
  assert.equal(receiveReview(w,'release-changed'),false);
  pending.bundleDigest=original;
  const records=structuredClone(w.editions.submissions);
  assert.equal(receiveReview(w,'release-changed'),true);
  assert.equal(w.editions.invalidatedDigest,original);
  assert.equal(receiveReview(w,'release-changed'),false);
  assert.deepEqual(w.editions.submissions,records);
  assert.equal(w.writes.size,0);
});

test('marketplace pairing review requires matching pending owner records and leaves both unchanged',()=>{
  const origin='http://127.0.0.1:4328';
  const source=world('hub',origin);
  const target=world('admin-pairing',origin);
  const before=structuredClone(target.admin.pairing);
  const deliver=()=>reviewerMessage(source,target,'pairing',origin).status;
  assert.equal(deliver(),200);
  assert.deepEqual(source.admin.pairing,before);
  assert.deepEqual(target.admin.pairing,before);
  for (const w of [source,target]) {
    w.admin.pairing.state='approved';
    assert.equal(deliver(),409);
    w.admin.pairing.state='pending';
    w.admin.pairing.reviewDigest='sha256:'+'0'.repeat(64);
    assert.equal(deliver(),409);
    w.admin.pairing.reviewDigest=before.reviewDigest;
    const team=w.teams.find(t=>t.id==='fractalsynapse')!;
    team.role='member';
    assert.equal(deliver(),409);
    team.role='owner';
  }
});
