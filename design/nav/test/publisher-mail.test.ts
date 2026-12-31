import assert from 'node:assert/strict';
import test from 'node:test';
import {world} from '../../fixtures/entities/world.ts';
import {publisherMail,publisherMessage,publisherPath} from '../../fixtures/runtime/publisher-mail.ts';

test('publisher notifications require independent owner sessions and the exact hub history',async()=>{
  const studio=world('edition-list','http://127.0.0.1:4328');
  const origin='http://127.0.0.1:4329';
  for (const key of ['onboarding','decisions'] as const) {
    const hub=world(publisherMail[key].scenario,origin);
    const message=()=>publisherMessage(studio,hub,key,origin);
    const mail=message();
    assert.equal(mail.status,200);
    assert.ok((await mail.text()).includes(origin+publisherPath));
    assert.equal(publisherMessage(studio,studio,key,origin).status,409);
    assert.equal(publisherMessage(studio,hub,key==='onboarding'?'decisions':'onboarding',origin).status,409);
    const team=hub.teams.find(t=>t.id==='fractalsynapse')!;
    team.role='member';
    assert.equal(message().status,409);
    team.role='owner';
    hub.session.verifiedPrimaryEmail='different@example.test';
    assert.equal(message().status,409);
    hub.session.verifiedPrimaryEmail='adrian@studio.example';
    if (key==='decisions') {
      hub.editions.submissions.pop();
      assert.equal(message().status,409);
    }
  }
  assert.equal(studio.editions.submissions.length,7);
  assert.equal(studio.writes.size,0);
});
