import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../../fixtures/entities/world.ts';
import {fleetMail,fleetMessage} from '../../../fixtures/runtime/fleet-mail.ts';

test('server history validates the owner and exact runner binding without changing the current fleet',()=>{
  const origin='http://127.0.0.1:4328';
  for(const key of Object.keys(fleetMail) as (keyof typeof fleetMail)[]) {
    const hub=world('hub',origin);
    const target=world(fleetMail[key].scenario,origin);
    const original=structuredClone(hub.fleet);
    const send=()=>fleetMessage(hub,target,key,origin).status;
    assert.equal(send(),200);
    assert.deepEqual(hub.fleet,original);
    const owner=hub.teams.find(t=>t.id==='fractalsynapse')!;
    owner.role='member';
    assert.equal(send(),409);
    owner.role='owner';
    target.fleet.runners[0]!.bindingRevision++;
    assert.equal(send(),409);
  }
});
