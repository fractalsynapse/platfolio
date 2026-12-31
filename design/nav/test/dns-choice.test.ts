import assert from 'node:assert/strict';
import test from 'node:test';
import {world} from '../../fixtures/entities/world.ts';
import {dnsPath,observeZone,submitChoice} from '../../fixtures/operations/dns-choice.ts';

const origin='http://127.0.0.1:4328';
test('Cloudflare requires consent, human review and a distinct delegation observation',()=>{
  const w=world('domains-needed',origin);
  const submit=(value:string)=>submitChoice(w,dnsPath,new URLSearchParams({dns:value}));
  assert.ok(!submit('review'));
  assert.ok(!observeZone(w,'zone-authorized'));
  assert.ok(observeZone(w,'consent-requested'));
  assert.ok(submit('review'));
  assert.equal(w.domains.mode,'authorize');
  assert.ok(!submit('review'));
  assert.ok(observeZone(w,'zone-authorized'));
  assert.ok(!observeZone(w,'zone-authorized'));
  assert.ok(submit('review'));
  assert.equal(w.domains.mode,'provider-review');
  assert.ok(!observeZone(w,'delegation-verified'));
  assert.ok(submit('delegation'));
  assert.ok(!submit('verified'));
  assert.equal(w.domains.items[0]?.dns,'pending');
  assert.ok(observeZone(w,'delegation-verified'));
  assert.ok(submit('verified'));
  assert.equal(w.domains.items[0]?.endpoint,'verified');
  assert.ok(!submit('verified'));
  assert.equal(w.domains.history.length,4);
});

test('reject cross-team writes, provider substitutions, repeated commands and lost ownership',()=>{
  const w=world('domains-delegation',origin);
  const submit=(path:string,body:string)=>submitChoice(w,path,new URLSearchParams(body));
  assert.ok(observeZone(w,'delegation-verified'));
  assert.ok(!submit(dnsPath.replace('product-engineering','design-studio'),'dns=verified'));
  assert.ok(!submit(dnsPath,'dns=verified&provider=Cloudflare'));
  assert.ok(!submit(dnsPath,'dns=manual&dns=verified'));
  w.teams.find(t=>t.slug==='product-engineering')!.role='member';
  assert.ok(!submit(dnsPath,'dns=verified'));
  assert.equal(w.domains.mode,'delegation');
  assert.deepEqual(w.domains.history,[]);
});

test('switching DNS keeps the candidate separate until its own verified delegation',()=>{
  const w=world('domains-switch',origin);
  const submit=(body:string)=>submitChoice(w,dnsPath,new URLSearchParams(body));
  assert.ok(submit('dns=review&provider=Secondary+DNS'));
  assert.equal(w.domains.provider,'Secondary DNS');
  assert.equal(w.domains.mode,'review');
  assert.ok(!observeZone(w,'secondary-delegated'));
  assert.ok(submit('dns=delegation'));
  assert.ok(!observeZone(w,'delegation-verified'));
  assert.ok(!submit('dns=verified'));
  assert.equal(w.domains.items[0]?.dns,'pending');
  assert.ok(observeZone(w,'secondary-delegated'));
  assert.ok(!observeZone(w,'secondary-delegated'));
  assert.ok(submit('dns=verified'));
  assert.equal(w.domains.mode,'changed');
  assert.equal(w.domains.items[0]?.endpoint,'verified');
  assert.deepEqual(w.domains.history,[
    'switch:Cloudflare:local:review:review',
    'review:Secondary DNS:local:delegation:delegation',
    'delegation:Secondary DNS:secondary-delegated:verified:changed',
  ]);
});
