import assert from 'node:assert/strict';
import test from 'node:test';
import {world} from '../../../fixtures/entities/world.ts';
import {observeSetting,settingReceipt} from '../../../fixtures/operations/configuration-notice.ts';

test('Studio Web history preserves the current pin and first readiness requires the original verified build',()=>{
  for(const key of ['hosting-built','hosting-running'] as const) {
    const first=key==='hosting-running';
    const w=world(first?'source-built':'app-choose','http://127.0.0.1:4328');
    const env=w.deployments.environments.get('product-engineering-studio-web')![0]!;
    const before=structuredClone(env);
    assert.ok(observeSetting(w,key));
    if (first) {
      assert.equal(before.applied,undefined);
      assert.equal(env.applied?.sourceCommit,'88db17a');
      assert.ok(!observeSetting(world('app-choose','http://127.0.0.1:4328'),key));
    } else {
      assert.equal(before.applied?.sourceCommit,'9c1f4c2');
      assert.deepEqual(env,before);
    }
    assert.ok(settingReceipt(w,key));
    assert.ok(!observeSetting(w,key));
    const row=w.deployments.entries.find(d=>d.id==='build-88db17a')!;
    row.evidence.find(e=>e.source==='registry')!.result='failed';
    assert.equal(settingReceipt(w,key),undefined);
  }
});

test('Studio Web draft evidence requires the matching starter pin and verified repository scope',async()=>{
  const {startApps}=await import('../../../fixtures/operations/apps.ts');
  const w=world('app-choose','http://127.0.0.1:4328');
  startApps(w);
  assert.ok(observeSetting(w,'hosting-staging'));
  const receipt=()=>settingReceipt(w,'hosting-staging');
  assert.match(receipt()!.reference,/^product-engineering-studio-web\/staging · sha256:[0-9a-f]{64}$/);
  const pin=w.editions.receipts.find(r=>r.id==='starter-010')!.pin;
  const commit=pin.sourceCommit!;
  pin.sourceCommit='c'.repeat(40);
  assert.equal(receipt(),undefined);
  pin.sourceCommit=commit;
  assert.ok(receipt());
  w.access.byTeam.get('product-engineering')!.find(c=>c.id==='github')!.status='expired';
  assert.equal(receipt(),undefined);
});

test('organization build readiness requires the approval digest and verified setup workflow',()=>{
  const w=world('job-starter-organization-created','http://127.0.0.1:4328');
  const approval=w.change!.approval!;
  const digest=approval.digest;
  approval.digest='sha256:'+'0'.repeat(64);
  assert.ok(!observeSetting(w,'hosting-prepared'));
  approval.digest=digest;
  assert.ok(observeSetting(w,'hosting-prepared'));
  assert.ok(settingReceipt(w,'hosting-prepared'));
  const workflow=w.change!.operation!.evidence.find(e=>e.reference?.includes('reviewed build workflow'))!;
  workflow.result='failed';
  assert.equal(settingReceipt(w,'hosting-prepared'),undefined);
});

test('Studio Web retry notice requires approval and a verified registry retry in time order',()=>{
  const w=world('job-deploy-studio-web-retried','http://127.0.0.1:4328');
  const key='hosting-recovered';
  const approval=w.change!.approval!;
  delete w.change!.approval;
  assert.ok(!observeSetting(w,key));
  w.change!.approval=approval;
  assert.ok(observeSetting(w,key));
  assert.ok(settingReceipt(w,key));
  const row=w.deployments.entries.find(d=>d.id==='retry-9c1f4c2')!;
  const image=row.evidence.find(e=>e.source==='registry')!;
  image.result='failed';
  assert.equal(settingReceipt(w,key),undefined);
  image.result='verified';
  row.summary!.updatedAt='2026-01-01T00:00:00Z';
  assert.equal(settingReceipt(w,key),undefined);
});
