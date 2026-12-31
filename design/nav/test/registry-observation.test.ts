import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../../fixtures/entities/world.ts';
import {editionOperation} from '../../fixtures/operations/editions.ts';
import {copyId,registryObservation,transfers,type Transfer} from '../../fixtures/operations/registry-observation.ts';

const origin='http://127.0.0.1:4328';
const path={teamId:'product-engineering',receiptId:'field-023'};
function start(w:ReturnType<typeof world>,receiptId=path.receiptId) {
  const response=editionOperation(w,'retainRelease',{...path,receiptId},{registryMode:'active_registry'},new Request(origin,{method:'POST'}));
  assert.equal(response?.status,202);
}

test('registry outcomes require an exact pending receipt and preserve every acquired digest',()=>{
  for (const event of Object.keys(transfers) as Transfer[]) {
    const w=world(transfers[event][0],origin);
    const pins=structuredClone(w.editions.receipts.map(r=>r.pin));
    assert.equal(registryObservation(w,event),false);
    start(w,copyId(event));
    assert.equal(registryObservation(w,event),true);
    assert.equal(registryObservation(w,event),false);
    const copy=w.editions.retained.get(copyId(event))!;
    const failed=event==='private-denied' || event==='origin-down';
    assert.equal(copy.status,failed?'failed':'verified_offline');
    assert.equal(w.change!.operation!.state,failed?'failed':'succeeded');
    assert.deepEqual(w.editions.receipts.map(r=>r.pin),pins);
    assert.equal(copy.pin?.digest,failed?undefined:pins[0]!.digest);
  }
});

test('provider messages cannot cross registries, teams, or operations',()=>{
  const w=world('edition-private',origin);
  start(w);
  assert.equal(registryObservation(w,'origin-down'),false);
  w.change!.operation!.planId='retain-field-021';
  assert.equal(registryObservation(w,'private-denied'),false);
  w.change!.operation!.planId=w.change!.plan.id;
  w.teams.find(t=>t.id===path.teamId)!.role='member';
  assert.equal(registryObservation(w,'private-denied'),false);
  assert.equal(w.editions.retained.get(path.receiptId)!.status,'copying');
});
