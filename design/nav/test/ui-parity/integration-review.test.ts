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
