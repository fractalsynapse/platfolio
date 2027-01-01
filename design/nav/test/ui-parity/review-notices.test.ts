import {tagMessage,refusePull} from '../../../fixtures/runtime/tagged-mail.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import {world} from '../../../fixtures/entities/world.ts';
import {buyerMail,buyerMessage,statementMessage} from '../../../fixtures/runtime/buyer-mail.ts';
import {eligibilityMail,eligibilityMessage} from '../../../fixtures/runtime/eligibility-mail.ts';
import {supportMessage} from '../../../fixtures/runtime/support-mail.ts';

const source='http://127.0.0.1:4101';
const target='http://127.0.0.1:4102';

test('price notices preserve the original orders and reject changed fulfillment or ownership',()=>{
  for (const key of Object.keys(buyerMail) as (keyof typeof buyerMail)[]) {
    const hub=world('commerce-buyer-orders',source);
    const buyer=world(buyerMail[key].scenario,target);
    const original=structuredClone(hub.commerce.orders);
    const open=()=>buyerMessage(hub,buyer,key,target).status;
    assert.equal(open(),200);
    assert.deepEqual(hub.commerce.orders,original);
    const order=buyer.commerce.orders.get('pf-1062')!;
    order.state='processing';
    assert.equal(open(),409);
    order.state='fulfilled';
    assert.equal(open(),200);
    buyer.teams.find(t=>t.id==='harbor-studio')!.role='member';
    assert.equal(open(),409);
  }
});

test('a prior account without voting rights cannot inherit memberships or use another invitation',()=>{
  for (const key of Object.keys(eligibilityMail) as (keyof typeof eligibilityMail)[]) {
    const hub=world('hub',source);
    const prior=world(eligibilityMail[key].scenario,target);
    const open=()=>eligibilityMessage(hub,prior,key,target).status;
    assert.equal(open(),200);
    prior.teams.push(hub.teams[0]!);
    assert.equal(open(),409);
    prior.teams.pop();
    if (key==='funding-invitation') prior.invitations[0]!.address='another@example.test';
    else prior.invitations.push(hub.invitations[0]!);
    assert.equal(open(),409);
  }
});

test('support review mail requires matching proposal and release evidence',()=>{
  for (const key of ['triage-released','triage-overlap'] as const) {
    const hub=world('hub',source);
    const site=world(key,target);
    const open=()=>supportMessage(hub,site,key,target).status;
    assert.equal(open(),200);
    const review=site.triage.reviews[0]!;
    if (key==='triage-released') review.evidence![2]!.link!.href=source+'/marketplace/field-notes/releases/0.2.1';
    else review.publicProposalId='dns-alert';
    assert.equal(open(),409);
  }
});

test('a Harbor Studio owner statement requires the complete fulfilled ledger and a distinct authorized session',()=>{
  const hub=world('hub',source);
  const buyer=world('commerce-buyer-orders',target);
  const open=()=>statementMessage(hub,buyer,target).status;
  assert.equal(open(),200);
  assert.equal(hub.teams.some(t=>t.id==='harbor-studio'),false);
  buyer.commerce.orders.get('pf-1042')!.teamId='fractalsynapse';
  assert.equal(open(),409);
  buyer.commerce.orders.get('pf-1042')!.teamId='harbor-studio';
  buyer.teams.find(t=>t.id==='harbor-studio')!.role='member';
  assert.equal(open(),409);
});

test('TreeDX registry refusal is scoped to the published listing and cannot be injected twice',()=>{
  const from=world('hub',source);
  const publisher=world('edition-hub-tagged',target);
  const open=()=>tagMessage(from,publisher,target).status;
  assert.equal(open(),200);
  assert.equal(refusePull(from),false);
  assert.equal(refusePull(publisher),true);
  assert.equal(open(),409);
  assert.equal(refusePull(publisher),false);
  assert.equal(refusePull(world('edition-hub-tagged-blocked',target)),false);
  const member=world('edition-hub-tagged',target);
  member.teams.find(t=>t.id==='fractalsynapse')!.role='member';
  assert.equal(refusePull(member),false);
});
