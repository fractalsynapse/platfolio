import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {startStoreReview} from '../../fixtures/operations/store.ts';
import {integrationMail,integrationMessage,packageContext,type IntegrationMail} from '../../fixtures/runtime/integration-mail.ts';

test('Saved integration records require both scoped owners and keep the original pins',async()=>{
  const origin='http://127.0.0.1:4328';
  for (const event of Object.keys(integrationMail) as IntegrationMail[]) {
    const {scenario,path}=integrationMail[event];
    const {hub,team}=packageContext(event);
    const source=world(hub?'store-hub-all-installed':'store-spoke-all-defaults',origin);
    const target=world(scenario,origin);
    startStoreReview(target);
    const before=structuredClone(source.store.pins);
    const deliver=()=>integrationMessage(source,target,event,origin);
    const notice=deliver();
    assert.equal(notice.status,200,event);
    assert.ok((await notice.text()).includes('href="'+origin+path+'"'),event);
    assert.deepEqual(source.store.pins,before);
    assert.equal(source.writes.size+target.writes.size,0);
    for (const user of [source,target]) {
      const owner=user.teams.find(t=>t.id===team)!;
      owner.role='member';
      assert.equal(deliver().status,409,event);
      owner.role='owner';
    }
    target.session.installationId=hub?'studio':'hub';
    assert.equal(deliver().status,409,event);
  }
});

test('A different bundle cannot stand in for a saved Railway pin',()=>{
  const source=world('store-hub-all-installed','http://localhost');
  const target=world('store-hub-railway-updated','http://localhost');
  target.store.pins[0]!.bundleDigest=source.store.pins[0]!.bundleDigest;
  assert.equal(integrationMessage(source,target,'hub-railway-updated','').status,409);
});
