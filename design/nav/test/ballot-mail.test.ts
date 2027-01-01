import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {guideNotice,recognition,merger,savedLink,ownerLink,ownerLedger,ballotMail,ballotMessage,type BallotMail} from '../../fixtures/runtime/ballot-mail.ts';

const base='http://127.0.0.1:4421';
test('Harbor Studio proposal links require matching owner, team ledger and historical context',async()=>{
  for (const event of Object.keys(ballotMail) as BallotMail[]) {
    const source=world(ownerLink(event)?'hub':merger(event)?'priorities-before-merge':
      savedLink(event)?'priorities-ballot-saved':'priorities-compare',base);
    const target=world(ballotMail[event].scenario,base);
    const mail=()=>ballotMessage(source,target,event,base);
    assert.equal(ballotMessage(world("priorities-northstar",base),target,event,base).status,409);
    assert.equal(mail().status,200,event);
    assert.ok((await mail().text()).includes('href="'+base+ballotMail[event].path+'"'));
    const visitor=recognition(event)||guideNotice(event);
    const owner=ownerLedger(event).team;
    if (visitor) {
      assert.equal(target.teams.some(t=>t.id===owner),false);
      assert.equal(target.priorities.allocations.size,0);
    }
    const team=(visitor?source:target).teams.find(t=>t.id===owner)!;
    assert.equal(team.role,'owner',event);
    team.role='member';
    assert.equal(mail().status,409,event);
    team.role='owner';
    assert.equal(mail().status,200,event);
    const guide='guided-custom-domains';
    target.priorities.allocations.set(guide,(target.priorities.allocations.get(guide)??0)+1);
    assert.equal(mail().status,409,event);
    assert.equal(source.writes.size,0);
    assert.equal(target.writes.size,0);
  }
});
