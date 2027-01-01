import assert from 'node:assert/strict';
import test from 'node:test';
import {world} from '../../fixtures/entities/world.ts';
import {creditOperation,linkFunding} from '../../fixtures/operations/credits.ts';
import {feedback} from '../src/server/feedback.ts';

const site='http://127.0.0.1:4330';
const origin='http://127.0.0.1:4331';
for(const credits of [1,2,3]) test('PF-1047 requires explicit approval for '+credits+' credits',async()=>{
  const dock=world('report-allocate',site);
  const hub=world('report-review',origin);
  linkFunding(dock,hub);
  const request=new Request(site,{method:'POST',body:JSON.stringify({action:'priority',id:'pf-1047',payload:{credits}})});
  const response=await feedback(request,dock);
  assert.equal((await response.json()).href,origin+'/priority-credits/feedback/review-dns');
  const key={intentId:'review-dns'};
  const review=creditOperation(hub,'getFeedbackCreditReview',key,{}).data as {credits:number;teams:{reviewDigest:string}[]};
  assert.equal(review.credits,credits);
  const {reviewDigest}=review.teams[0]!;
  const submit=(teamId:string)=>creditOperation(hub,'approveFeedbackCredit',key,{teamId,reviewDigest});
  assert.equal(submit('product-engineering').status,403);
  assert.equal(dock.reports.get('pf-1047')?.priorityCredits,undefined);
  assert.equal(hub.commerce.budget.usable,150);
  assert.equal(submit('fractalsynapse').status,200);
  assert.equal(submit('fractalsynapse').status,409);
  assert.equal(dock.reports.get('pf-1047')?.priorityCredits?.activeCredits,credits);
  assert.equal(hub.commerce.budget.usable,150-credits);
  assert.equal(hub.commerce.budget.reserved,credits);
  assert.equal(dock.commerce.budget.reserved,0);
});

for (const event of ['expire','release','reverse'] as const) test('Only the confirmed team may '+event+' PF-1047 once',async()=>{
  const {settleReport,paidReview}=await import('../../fixtures/operations/report-settlement.ts');
  const dock=world('report-clarification',site);
  const hub=world(event==='reverse'?'report-review-paid':'report-review',origin);
  linkFunding(dock,hub);
  assert.equal(paidReview(hub),event==='reverse');
  const request=new Request(site,{method:'POST',body:JSON.stringify({action:'priority',id:'pf-1047',payload:{credits:3}})});
  assert.equal((await feedback(request,dock)).status,200);
  assert.equal(settleReport(dock,hub,event),undefined);
  const key={intentId:'review-dns'};
  const review=creditOperation(hub,'getFeedbackCreditReview',key,{}).data as {teams:{reviewDigest:string}[]};
  assert.equal(creditOperation(hub,'approveFeedbackCredit',key,{
    teamId:'fractalsynapse',reviewDigest:review.teams[0]!.reviewDigest,
  }).status,200);
  const original=structuredClone(hub.commerce.budget);
  assert.equal(settleReport(world('report-clarification',site),hub,event),undefined);
  assert.deepEqual(hub.commerce.budget,original);
  if (event!=='reverse') assert.equal(settleReport(dock,hub,'reverse'),undefined);
  assert.equal(settleReport(dock,hub,event),'fractalsynapse/december-2026/'+
    (event==='reverse'?'0/0/100/0/3':event==='expire'?'147/3/0/0/2':'150/0/0/0/3'));
  assert.equal(settleReport(dock,hub,event),undefined);
  assert.equal(settleReport(dock,hub,event==='release'?'expire':'release'),undefined);
  const allocation=dock.reports.get('pf-1047')!.priorityCredits!;
  assert.equal(allocation.activeCredits,0);
  assert.equal(allocation.state,event==='reverse'?'funding_reversed':event==='release'?'released':'expired');
  if (event==='reverse') {
    assert.equal(allocation.revision,2);
    assert.equal(hub.commerce.budget.paidCredits,0);
    assert.equal(hub.priorities.allocations.get('dns-alert'),100);
  }
  if (event==='expire') {
    assert.deepEqual(hub.commerce.budget,original);
    assert.equal(allocation.observedAt,original.endsAt);
  }
  assert.equal(dock.commerce.budget.reserved,0);
});
