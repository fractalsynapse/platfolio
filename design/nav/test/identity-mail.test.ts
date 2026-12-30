import test from 'node:test';
import assert from 'node:assert/strict';
import {deliverVerification,readVerification} from '../../fixtures/runtime/identity-mail.ts';

test('a verification email stays in the issuing session and expires when used',async()=>{
  const box={};
  const inbox='/fixtures/mail';
  const open=()=>readVerification(box,inbox+'/verify','/preview/local');
  assert.equal(open()?.status,410);
  deliverVerification(box);
  assert.equal(readVerification({},inbox,'')?.status,410);
  assert.match(await readVerification(box,inbox,'/preview/local')!.text(),/href="\/preview\/local\/fixtures\/mail\/verify"/);
  const result=open();
  assert.equal(result?.status,303);
  assert.equal(result?.headers.get('location'),'/preview/local/identity/action-result?step=verified');
  assert.equal(open()?.status,410);
});
