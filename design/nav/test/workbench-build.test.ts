import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {startApps} from '../../fixtures/operations/apps.ts';
import {observeBuild,buildEvidence} from '../../fixtures/operations/workbench-build.ts';

test('Workbench requires the original release, repository and renewed GitHub grant before CI completion',()=>{
  const initial=()=>{
    const w=world('app-expired','http://127.0.0.1:4328');
    startApps(w);
    return w;
  };
  const w=initial();
  assert.ok(buildEvidence(w,'expired'));
  assert.equal(observeBuild(w,'built'),false);
  assert.ok(observeBuild(w,'authorized'));
  assert.ok(buildEvidence(w,'authorized'));
  assert.equal(observeBuild(w,'authorized'),false);
  assert.ok(observeBuild(w,'built'));
  assert.ok(buildEvidence(w,'built'));
  assert.equal(observeBuild(w,'built'),false);
  const wrong=initial();
  wrong.access.byTeam.get('product-engineering')!.find(r=>r.id==='github')!.allowedResources=['fractalsynapse/platfolio-starter-web'];
  assert.equal(observeBuild(wrong,'authorized'),false);
  const stale=initial();
  stale.deployments.entries.find(row=>row.id==='example-build')!.desired!.digest='sha256:'+'3'.repeat(64);
  assert.equal(observeBuild(stale,'authorized'),false);
});
