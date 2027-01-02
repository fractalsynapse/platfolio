import assert from 'node:assert/strict';
import test from 'node:test';
import {world} from '../../fixtures/entities/world.ts';
import {archivedSubmission,invalidateCreditReview,linkFunding} from '../../fixtures/operations/credits.ts';

const origin='http://127.0.0.1:4328';

test('PF-1047 submission history exposes only the submitted files on the original report',()=>{
  const state=world('report-dock-list',origin);
  const reports=structuredClone(state.reports);
  state.session.installationId='hub';
  assert.equal(archivedSubmission(state),false);
  assert.deepEqual(state.reports,reports);
  state.session.installationId='studio';
  assert.ok(archivedSubmission(state));
  assert.equal(archivedSubmission(state),false);
  const files=state.reports.get('pf-1047')!.attachments!;
  assert.deepEqual(files.map(f=>f.name),['dns-check.txt','dns-check.png']);
  assert.equal(files[1]!.screenshotRedacted,true);
  for (const file of files) assert.deepEqual(state.attachments.get(file.id)?.metadata,file);
  assert.deepEqual(state.reports.get('pf-1040'),reports.get('pf-1040'));
  assert.deepEqual(state.reports.get('pf-1024'),reports.get('pf-1024'));
  assert.equal(archivedSubmission(world('report-sent',origin)),false);
});

test('a stale PF-1047 credit review never reserves credits or expires another intent',()=>{
  const state=world('report-clarification',origin);
  const hub=world('report-review','http://127.0.0.1:4329');
  const before=structuredClone(hub.commerce.budget);
  linkFunding(state,hub);
  const intent={id:'review-dns',reportId:'pf-1040',credits:3,confirmed:false,stale:false};
  state.intents.set(intent.id,intent);
  assert.equal(invalidateCreditReview(state,hub),false);
  intent.reportId='pf-1047';
  intent.confirmed=true;
  assert.equal(invalidateCreditReview(state,hub),false);
  intent.confirmed=false;
  assert.equal(intent.stale,false);
  assert.equal(invalidateCreditReview(state,hub),true);
  assert.equal(invalidateCreditReview(state,hub),false);
  assert.equal(intent.stale,true);
  assert.deepEqual(hub.commerce.budget,before);
  assert.equal(state.reports.get('pf-1047')!.priorityCredits,undefined);
});
