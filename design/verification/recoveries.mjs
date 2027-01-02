// Join the two repair checkpoints by the original complete action identity.
// Neither checkpoint supplies a verdict for a subsequent browser run.
import {readFileSync,writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {hash} from '../viewer/server/changes.ts';
import {contract} from '../viewer/server/promotion.ts';
const first=JSON.parse(readFileSync('test-results/288/behavior-first/behavior.json'));
const final=JSON.parse(readFileSync('test-results/288/complete7/behavior.json'));
const {actions}=contract('.').proof;
const repairs={};
const lookup=new Map(first.rows.map(row=>[row.id,row]));
for(const {id,before,after,status} of final.rows){
  assert.deepEqual(actions[id],before);
  const stage=lookup.get(id);
  assert.deepEqual(stage.before,before);
  assert.equal(after.outcome,'confirmed');
  if(status==='retained')continue;
  assert.equal(status,'recovered');
  const err=stage.after.errors[0]??'';
  const [revision,reason]=stage.status==='recovered'?['fc3a4c229','Presentation-dependent recognition replaced with the behavioral contract']:
    stage.after.label==='Sign in to the private workspace'?['a79200fd9','Issuer browser used the workstation date for compact dashboard timestamps']:
    ['c4df7b33e',err.includes('DNS evidence')?'Live DNS refresh left server-rendered time labels unlocalized':
      err.includes('invoice')?'Invoice history expected a date without the localized time':
      err.includes('PF-1059')?'Coverage expected the abbreviated UTC term':
      err.includes('Container registry')||stage.after.label==='Open registry'?'Registry expected the old key expiration label':
      'Connection inspection expected unlocalized observation times'];
  repairs[id]={revision,reason,first:stage.after.evidence,final:after.evidence};
}
assert.equal(Object.keys(repairs).length,1142);
console.log('Repair inventory',hash(repairs));
writeFileSync('design/verification/recoveries.json.gz',gzipSync(JSON.stringify(repairs)));
