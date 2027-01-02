import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../../fixtures/entities/world.ts';
import {adminMail,adminMessage} from '../../../fixtures/runtime/admin-mail.ts';

test('Studio owner notifications reject stale packages, invalid storage and enabled federation',()=>{
  const origin='http://127.0.0.1:4328';
  for (const event of ['checked','local','verified'] as const) {
    const target=world(adminMail[event].scenario,origin);
    const from=world(event==='verified'?'admin-inventory':'admin-private',origin);
    const send=()=>adminMessage(from,target,event,origin).status;
    assert.equal(send(),200,event);
    if (event==='checked') target.admin.updates.installed!.packageDigest='sha256:'+'3'.repeat(64);
    if (event==='verified') target.admin.points[0]!.status='invalid';
    if (event==='local') target.account.federation.enabled=true;
    assert.equal(send(),409,event);
  }
});
