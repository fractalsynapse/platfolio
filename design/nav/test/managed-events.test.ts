import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {observeService} from '../../fixtures/managed/events.ts';
import {startManaged} from '../../fixtures/managed/install.ts';

function setup(source:string) {
  const w=world('managed','http://127.0.0.1');
  startManaged(w,'managed-app-'+source);
  return w;
}

test('another storage provider cannot grant or discard the pending Archives request',()=>{
  const w=setup('storage-wait');
  const pending=w.services.bindings.find(b=>b.serviceId==='archives')!;
  const before=structuredClone(pending);
  assert.equal(pending.state,'requested');
  assert.ok(observeService(w,'alternative-connected'));
  assert.deepEqual(w.services.bindings.find(b=>b.serviceId==='archives'),before);
  assert.equal(w.services.bindings.find(b=>b.serviceId==='treedx')?.state,'ready');
  assert.equal(w.services.catalog.find(s=>s.id==='archives')?.publicationState,'retired');
  assert.ok(!observeService(w,'alternative-connected'));
});

test('service observations refuse the wrong grant state, deployment or role',()=>{
  const w=setup('install');
  assert.ok(!observeService(w,'grant-restored'));
  assert.ok(!observeService(setup('ready'),'storage-withdrawn'));
  w.teams.find(t=>t.id==='product-engineering')!.role='member';
  assert.ok(!observeService(w,'archives-published'));
  assert.equal(w.services.bindings.find(b=>b.serviceId==='treedx')?.state,'ready');
});

test('a failed replacement credential is reported only on the approved verification poll',async()=>{
  const {approve,expectCredentialFailure,tick,transition}=await import('../../fixtures/operations/lifecycle.ts');
  const change=setup('rotation-review').change!;
  assert.ok(!expectCredentialFailure(setup('resize-review').change));
  assert.ok(expectCredentialFailure(change));
  assert.ok(!expectCredentialFailure(change));
  assert.equal(change.operation,undefined);
  approve(change);
  transition(change,'queued');
  const state=()=>change.operation?.state;
  for(const step of ['applying','verifying','failed']) {
    tick(change,change.plan.id);
    assert.equal(state(),step);
  }
  assert.ok(!expectCredentialFailure(change));
  assert.equal(change.failCredentialCheck,undefined);
  tick(change,change.plan.id);
  assert.equal(state(),'failed');
});

test('renaming the live identity service preserves its deployment and consumer bindings',()=>{
  const w=setup('dependencies');
  const id='product-engineering-team-keycloak';
  const deployment=structuredClone(w.deployments.environments.get(id));
  const bindings=structuredClone(w.services.bindings);
  const label=w.appRecords.settings.get(id+'/production')!.config.nonsecretValues.find(v=>v.name==='UI_BRAND')!;
  label.value='Custom label';
  assert.equal(observeService(w,'identity-renamed'),false);
  assert.equal(label.value,'Custom label');
  label.value='Team Keycloak';
  assert.ok(observeService(w,'identity-renamed'));
  assert.equal(label.value,'Shared Identity Smoke');
  assert.equal(w.apps.find(app=>app.id===id)?.displayName,label.value);
  assert.deepEqual(w.deployments.environments.get(id),deployment);
  assert.deepEqual(w.services.bindings,bindings);
  assert.equal(observeService(w,'identity-renamed'),false);
});
