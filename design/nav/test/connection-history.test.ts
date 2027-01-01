import {startLaunch} from '../../fixtures/operations/launch.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {connectionMail,connectionMessage} from '../../fixtures/runtime/connection-mail.ts';

test('Connection history requires an existing hub identity and an independent authorized destination',async()=>{
  const local='http://127.0.0.1:4328';
  for (const {scenario,path} of Object.values(connectionMail)) {
    const hub=world('access-hub',local);
    const destination=world(scenario,local);
    const link=()=>connectionMessage(hub,destination,scenario,local);
    if (scenario==='launch-connect') {
      assert.ok(destination.spokes.some(s=>s.id==='studio-sandbox'));
      assert.equal(link().status,409);
      startLaunch(destination);
      assert.equal(destination.spokes.some(s=>s.id==='studio-sandbox'),false);
    }
    const notice=link();
    assert.equal(notice.status,200,scenario);
    assert.ok((await notice.text()).includes('href="'+local+path+'"'));
    assert.equal(hub.writes.size+destination.writes.size,0);
    assert.equal(connectionMessage(hub,hub,scenario,local).status,409);
    const owner=destination.teams.find(t=>t.id===(destination.installation.role==='hub'?'fractalsynapse':'product-engineering'))!;
    owner.role='member';
    assert.equal(link().status,409,scenario);
    owner.role='owner';
    hub.session.subjectId='other';
    assert.equal(link().status,409,scenario);
  }
});
