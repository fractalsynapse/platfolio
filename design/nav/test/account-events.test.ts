import assert from 'node:assert/strict';
import test from 'node:test';
import {world} from '../../fixtures/entities/world.ts';
import {observeAccount,addressMail} from '../../fixtures/operations/account-events.ts';

const origin='http://127.0.0.1:4328';
test('disabling federation or completing a link is scoped to one private account',async()=>{
  const hub=world('hub',origin);
  const disabled=world('spoke',origin);
  const linked=world('spoke',origin);
  assert.ok(!await observeAccount(hub,'hub-disabled'));
  assert.ok(await observeAccount(disabled,'hub-disabled'));
  assert.ok(!await observeAccount(disabled,'link-confirmed'));
  assert.ok(await observeAccount(linked,'link-confirmed'));
  assert.ok(!await observeAccount(linked,'link-confirmed'));
  assert.equal(linked.account.federation.hubAccountLinked,true);
  assert.equal(linked.account.linkPending,false);
  assert.deepEqual(linked.traces.map(t=>t.operation),['createContinuation','beginHubLink','confirmHubLink']);
  assert.equal(disabled.account.federation.enabled,false);
});

test('delivery failure does not change the recovery address or send a reset',async()=>{
  const w=world('spoke',origin);
  const email=w.session.verifiedPrimaryEmail;
  assert.ok(await observeAccount(w,'mail-offline'));
  assert.ok(!await observeAccount(w,'primary-unverified'));
  assert.ok(!w.account.relay && !w.account.resetSent);
  assert.equal(w.session.verifiedPrimaryEmail,email);
});

test('confirm a pending secondary address once without changing the recovery address',async()=>{
  const w=world('hub',origin);
  const inbox='/fixtures/address-mail';
  const confirm=()=>addressMail(w,inbox+'/confirm','/preview/local');
  assert.equal((await confirm()).status,410);
  w.account.pending.add('alerts');
  const mail=await addressMail(w,inbox,'/preview/local');
  assert.match(await mail.text(),/href="\/preview\/local\/fixtures\/address-mail\/confirm"/);
  const result=await confirm();
  assert.equal(result.status,303);
  assert.equal(result.headers.get('location'),'/preview/local/dashboard/account/emails?verified=alerts');
  assert.equal((await confirm()).status,410);
  assert.equal(w.session.verifiedPrimaryEmail,'adrian@studio.example');
  assert.equal(w.account.emails.find(e=>e.id==='alerts')?.verified,true);
});
