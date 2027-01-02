import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {harborMail,harborMessage,harborNotice} from '../../fixtures/runtime/harbor-mail.ts';

const origin='http://127.0.0.1:4328';
for (const event of Object.keys(harborMail)) {
  if (!harborNotice(event)) throw Error(event);
  test(event+' requires the exact archived order and owner',()=>{
    const source=world('commerce-buyer-orders',origin);
    const target=world(harborMail[event].scenario,origin);
    const read=()=>harborMessage(source,target,event,origin).status;
    assert.equal(read(),200);
    const owner=target.teams.find(t=>t.id==='harbor-studio')!;
    owner.role='member';
    assert.equal(read(),409);
    owner.role='owner';
    if (event==='harbor-quote') target.commerce.orders.get('pf-1042')!.offerId='field-notes-021';
    else target.commerce.orders.clear();
    assert.equal(read(),409);
  });
}
