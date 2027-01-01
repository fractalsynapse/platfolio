import assert from 'node:assert/strict';
import test from 'node:test';
import { world } from '../../../fixtures/entities/world.ts';
import { catalogEvent,visibleIntegration } from '../../../fixtures/operations/store.ts';

test('public catalog availability events preserve release identity and stay in the originating session',()=>{
  const origin='http://127.0.0.1:4328';
  const all=world('store-public-all-catalog',origin);
  const hub=world('store-public-all-hub',origin);
  const privateWorld=world('store-public-all-private',origin);
  const results=(w:typeof hub)=>w.integrations.map(i=>i.id).filter(id=>visibleIntegration(w,id));
  const initial=results(all);
  assert.deepEqual(results(hub),['railway','github']);
  assert.deepEqual(results(privateWorld),['cloudflare','codex','server','northline']);
  assert.equal(catalogEvent(all,'private-selection'),true);
  assert.deepEqual(results(all),results(privateWorld));
  assert.equal(catalogEvent(all,'hub-selection'),false);
  assert.equal(catalogEvent(privateWorld,'private'),true);
  assert.deepEqual(results(privateWorld),initial);
  assert.equal(catalogEvent(hub,'private'),false);
  for (const w of [hub,all,privateWorld]) assert.deepEqual(w.store.releases.get('github'),
    world('store-public-github-official',origin).store.releases.get('github'));
});
