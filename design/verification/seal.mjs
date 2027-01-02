// Offline proposal authoring. Never used by the acceptance endpoint or gate.
import {loadCell} from './layers.ts';
import {readFileSync,writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {componentCell} from '../nav/test/ui-parity/components.ts';
import {digest} from '../viewer/server/signature.ts';
import {proposal,hash} from '../viewer/server/changes.ts';
import {inventory} from './inventory.mjs';
import {read,root} from './ledger.mjs';
const {data,inventory:inv,index,dir}=proposal('.');
const prior=inventory(root+'/ten');
const historical=JSON.parse(readFileSync('design/verification/original.json')).ten;
assert.equal(hash(prior),historical.inventory);
assert.equal(hash(read('ledger')),data.ledger);
assert.deepEqual(prior.candidate,inv.matrix);
const {screens}=read('ten/readiness'),components={},errors={},layers={};
for(const [id,s] of Object.entries(screens)){
  for(const e of s.actions)errors[id+'/'+hash(e.action)]=e.errors;
  for(const r of read('ten/screens/'+id).results.filter(r=>r.audit && r.state==='entry')){
    const k=id+'/'+r.width+'/'+r.theme,a=r.audit;
    assert.equal(hash([a.web.controls,a.web.regions,a.design.controls,a.design.regions]),inv.profiles[k]);
    layers[k]=hash(loadCell(root+'/ten.render',k,inv.matrix[k]).fingerprints);
    components[k]=componentCell(a);
  }
}
const base=JSON.parse(readFileSync('design/ui-approved.json'));
assert.deepEqual(base.cells,read('green/candidate'));
const payload=gzipSync(JSON.stringify({components,actions:prior.actions,errors,layers}),{level:9});
const seal={proposal:data.id,artwork:hash(index),proof:digest(payload),visual:hash(base),
  components:hash(JSON.parse(readFileSync('design/ui-components.json'))),historical};
writeFileSync(dir+'/proof.json.gz',payload);
writeFileSync(dir+'/seal.json',JSON.stringify(seal,null,2)+'\n');
console.log('Sealed',Object.keys(components).length,'presentations and',Object.keys(prior.actions).length,'actions');
