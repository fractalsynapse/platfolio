import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {catalog} from '../viewer/catalog/index.ts';
import {behavior,fingerprint} from '../nav/test/ui-parity/behavior.ts';
import {loadCell} from './layers.ts';
import {root,read} from './ledger.mjs';
const proposal=JSON.parse(readFileSync('design/reviews/changes/proposal.json'));
const data=read('ledger');
assert.equal(fingerprint(data),proposal.ledger);
const cells={};
const approved=read('green/candidate'),proposed=read('ten/candidate');
const collisions=[];
const before=new Map(),after=new Map();
for(const [id,s] of Object.entries(catalog.screens)){
  const key=id+'/1440/light';
  const old=loadCell(root+'/green.render',key,approved[key]);
  const next=loadCell(root+'/ten.render',key,proposed[key]);
  if(data.cells[key]){
    assert.deepEqual(approved[key],data.cells[key].previous);
    assert.deepEqual(proposed[key],data.cells[key].current);
  }else assert.deepEqual(approved[key],proposed[key]);
  const pin={page:s.page,scenario:s.scenario??'',url:s.url??'',original:behavior(old.tree),semantics:behavior(next.tree)};
  for(const [map,name,digest] of [[before,'green',pin.original],[after,'ten',pin.semantics]]){
    const group=pin.url+'#'+digest;
    const prior=map.get(group);
    if(prior && approved[prior].semantics!==approved[key].semantics)
      collisions.push([name,key,prior]);
    map.set(group,key);
  }
  cells[key]=pin;
}
console.log('Preserved identities',Object.keys(cells).length,'collisions',collisions.length,collisions.slice(0,6));
assert.equal(collisions.length,0);
const document={version:1,revision:proposal.candidate,ledger:proposal.ledger,cells};
const output='design/verification/behavior.json';
if(!existsSync(output))writeFileSync(output,JSON.stringify(document,null,2)+'\n',{flag:'wx'});
assert.deepEqual(JSON.parse(readFileSync(output)),document);
