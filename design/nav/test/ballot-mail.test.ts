import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {ownerLink,ownerLedger,ballotMail,ballotMessage,type BallotMail} from '../../fixtures/runtime/ballot-mail.ts';

const base='http://127.0.0.1:4421';
test('Harbor Studio proposal links require matching owner, team ledger and historical context',async()=>{
  for (const event of Object.keys(ballotMail) as BallotMail[]) {
    const source=world(ownerLink(event)?'hub':'priorities-compare',base);
    const target=world(ballotMail[event].scenario,base);
    const mail=()=>ballotMessage(source,target,event,base);
    assert.equal(ballotMessage(world("priorities-northstar",base),target,event,base).status,409);
    assert.equal(mail().status,200);
    assert.ok((await mail().text()).includes('href="'+base+ballotMail[event].path+'"'));
    target.teams.find(t=>t.id===ownerLedger(event).team)!.role='member';
    assert.equal(mail().status,409);
    target.teams.find(t=>t.id===ownerLedger(event).team)!.role='owner';
    target.priorities.allocations.set('guided-custom-domains',7);
    assert.equal(mail().status,409);
    assert.equal(source.writes.size,0);
    assert.equal(target.writes.size,0);
  }
});
