import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../../fixtures/entities/world.ts';
import {sellerHistory,sellerHistoryMessage} from '../../../fixtures/runtime/seller-history.ts';

test('seller statements require the exact payment, offer and owner and preserve the current account',()=>{
  const origin='http://127.0.0.1:4328';
  for (const key of Object.keys(sellerHistory) as (keyof typeof sellerHistory)[]) {
    const hub=world('hub',origin);
    const original=structuredClone(hub.commerce);
    const target=world(sellerHistory[key].scenario,origin);
    const open=()=>sellerHistoryMessage(hub,target,key,origin).status;
    assert.equal(open(),200);
    assert.deepEqual(hub.commerce,original);
    const offer=target.commerce.offers[0];
    if (offer) {
      offer.revision++;
      assert.equal(open(),409);
      offer.revision--;
    }
    if (key==='seller-not-connected') {
      target.commerce.seller.status='ready';
      assert.equal(open(),409);
      target.commerce.seller.status='not_connected';
    } else {
      target.commerce.settlements[1]!.amount.amountMinor=9;
      assert.equal(open(),409);
      target.commerce.settlements[1]!.amount.amountMinor=10;
    }
    hub.teams.find(t=>t.id==='fractalsynapse')!.role='member';
    assert.equal(open(),409);
  }
});
