import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {inputs} from './evidence.ts';
import {appendNewReferences} from './new-references.ts';
import {catalog} from '../../../viewer/catalog/index.ts';

const [journey,prior,out]=process.argv.slice(2);
assert.ok(journey && prior && out);
assert.equal(new Set([journey,prior,out].map(d=>realpathSync(d))).size,3);
const read=(...file:string[])=>JSON.parse(readFileSync(join(...file),'utf8'));
assert.equal(execFileSync('git',['diff','--name-only','bb2eb257e','--','apps','packages','integrations',
  'pnpm-lock.yaml','design/nav/src','design/ui-approved.json','design/ui-components.json'],{encoding:'utf8'}),'');
const signature=inputs();
type Renewal = {
  action:{destination:string;quantityReview:number}; errors:string[]; contracts:Record<'web'|'design',string[]>;
  result:Record<'web'|'design',{methods:string[];requests:number[];path:string}> &
    {differences:number;destinationAudit:{hashes:string[]}};
};
const ids=['fractal-credit-review-50','fractal-credit-review-100','harbor-credit-review-50'];
for(const dir of [prior,out]) assert.deepEqual(read(dir,'selection.json'),{kind:'matrix',ids,signature});
assert.equal(read(journey,'selection.json').signature,signature);
for(const [index,id] of ids.entries()){
  const origins=Object.entries(catalog.screens).filter(([,s])=>s.actions?.some(a=>a.destination===id));
  assert.equal(origins.length,[3,2,4][index]);
  const team=index===2?'harbor-studio':'fractalsynapse';
  const [back]=read(journey,'actions',id+'.json');
  assert.deepEqual(back.errors,[]);
  assert.equal(back.action.quantityReturn,true);
  assert.equal(back.result.passed,true);
  assert.equal(back.result.differences,0);
  assert.deepEqual(back.result.destinationAudit.matches,[back.action.destination]);
  assert.ok(origins.some(([source])=>source===back.action.destination));
  for(const [source] of origins){
    assert.ok(source.startsWith('dashboard-teams-'+team+'-development-'));
    const rows:Renewal[]=read(journey,'actions',source+'.json');
    const edges=rows.filter(e=>e.action.destination===id);
    assert.equal(edges.length,1);
    const edge=edges[0]!;
    assert.ok(edge.result?.destinationAudit && edge.contracts);
    assert.deepEqual(edge.errors,[]);
    assert.equal(edge.action.quantityReview,index===1?100:50);
    assert.equal(edge.result.differences,0);
    for(const side of ['web','design'] as const) {
      const trip=edge.result[side];
      assert.ok('methods' in trip);
      assert.deepEqual(trip.requests,[303,200]);
      assert.deepEqual(trip.methods,['POST','GET']);
      assert.equal(trip.path,'/dashboard/changes/change-development-capacity');
      assert.deepEqual(edge.contracts[side].filter((op:string)=>!op.startsWith('GET ') || /^GET (getPlan|getOperation) /.test(op)),
        ['POST planSubscription 201 action,effectiveAt,expectedPrice,expectedRevision,offerId,offerRevision,paidCreditQuantity ','GET getPlan 200  ','GET getOperation 404  ']);
      assert.deepEqual(back.result[side].requests,[200]);
      assert.equal(back.result[side].path,'/dashboard/teams/'+team+'/development');
      assert.ok(back.contracts[side].every((op:string)=>op.startsWith('GET ')));
    }
    for(const dir of [prior,out]){
      const hash:string=read(dir,'screens',id+'.json').results.find((c:{label:string})=>c.label===id+'-1440-light-entry').audit.semantics;
      assert.deepEqual(edge.result.destinationAudit.hashes,[hash,hash]);
    }
  }
}
appendNewReferences(prior,out,ids,'Nine renewal forms retain the active team and proposed quantity. Returning to Priority credits leaves billing unchanged.');
