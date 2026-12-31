import assert from 'node:assert/strict';
import test from 'node:test';
import {world} from '../../fixtures/entities/world.ts';
import {accessNotification} from '../../fixtures/runtime/access-notification.ts';
import {serviceOperation} from '../../fixtures/operations/services.ts';

test('a pending or denied request cannot deliver an access notification',()=>{
  for (const scenario of ['service-review','service-decline'] as const)
    assert.equal(accessNotification(world(scenario,'http://127.0.0.1:4328'),'').status,409);
});

test('Northline approval unlocks only the original Workbench staging binding',async()=>{
  const w=world('service-review','http://127.0.0.1:4328');
  const path={teamId:'northline',appId:'northline-identity',environment:'production',serviceId:'identity',requestId:'workbench'};
  serviceOperation(w,'decideBindingRequest',path,{decision:'approve'},new URLSearchParams());
  const message=accessNotification(w,'/preview/session/screen');
  assert.equal(message.status,200);
  assert.match(await message.text(),/href="\/preview\/session\/screen\/dashboard\/teams\/product-engineering\/apps\/workbench\/environments\/staging\/dependencies\?binding=access"/);
  w.services.bindings[0]!.consumer.environment='production';
  assert.equal(accessNotification(w,'').status,409);
});
