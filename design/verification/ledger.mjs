import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {hash} from '../nav/test/ui-parity/layers.ts';
export const root='test-results/288/evidence';
export const read=file=>JSON.parse(readFileSync(root+'/'+file+'.json','utf8'));
export function detail(step){
  assert.match(step.file,/^[a-z0-9_.-]+$/i);
  const delta=JSON.parse(gunzipSync(readFileSync(root+'/deltas/'+step.file+'.gz')));
  assert.equal(hash(delta),step.hash,step.file);
  assert.equal(delta.change,step.change);
  assert(!delta.unexpected.length);
  return delta;
}
export function ledger(){
  const previous=read('green/candidate'), current=read('ten/candidate');
  const [first,second]=['first','second'].map(read);
  const pending=read('original').cells;
  const ids=Object.keys(previous).sort();
  for(const run of [first,second]){
    assert.deepEqual(run.exceptions,[]);
    assert.deepEqual(Object.keys(run.cells).sort(),ids);
  }
  const cells={};
  for(const key of ids){
    const steps=[...first.cells[key],...second.cells[key]];
    if(!steps.length){assert(!pending[key],key);assert.deepEqual(previous[key],current[key]);continue}
    assert(pending[key],key);
    let prior;
    for(const step of steps){
      const delta=detail(step);
      if(prior)assert.equal(delta.before,prior,key);
      prior=delta.after;
    }
    cells[key]={steps,previous:previous[key],current:current[key]};
  }
  assert.deepEqual(Object.keys(cells),Object.keys(pending).sort());
  return {sources:{...first.sources,...second.sources},cells};
}
if(process.argv[1]?.endsWith('/ledger.mjs')){
  const data=ledger();
  console.log('Exact attribution',Object.keys(data.cells).length,hash(data));
  writeFileSync(root+'/ledger.json',JSON.stringify(data));
}
