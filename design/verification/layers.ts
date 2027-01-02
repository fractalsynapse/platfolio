import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {join} from 'node:path';
import {digest} from '../viewer/server/signature.ts';
import {hash} from '../nav/test/ui-parity/layers.ts';

export function loadCell(dir:string,key:string,reference:{pixels:string;semantics:string}) {
  const path=join(dir,'layers',key.replaceAll('/','-')+'-entry');
  const data=JSON.parse(gunzipSync(readFileSync(path+'.json.gz')).toString('utf8'));
  const {tree,components,tokens,fingerprints:f}=data;
  const png=readFileSync(path+'.png');
  assert.equal(digest(png),reference.pixels,key);
  assert.equal(hash(tree),reference.semantics,key);
  assert.equal(f.pixels,reference.pixels,key);
  assert.equal(f.semantics,reference.semantics,key);
  assert.equal(hash(tokens),f.tokens,key);
  assert.deepEqual(components.map(hash),f.components,key);
  const regions:Record<string,string[]>={};
  for(const [name,node] of Object.entries(tree.nodes)){
    (regions[name.split('/')[0]||'document']??=[]).push(hash([name,node]));
  }
  assert.deepEqual(Object.fromEntries(Object.entries(regions).map(([k,v])=>[k,hash(v)])),f.regions,key);
  return {...data,png};
}
if(process.argv[1]?.endsWith('/layers.ts')){
  for(const name of process.argv.slice(2)){
    const path='test-results/288/evidence/'+name;
    const cells:Record<string,{pixels:string;semantics:string}>=JSON.parse(readFileSync(path+'/candidate.json','utf8'));
    const inventory:Record<string,string>={};
    for(const [key,row] of Object.entries(cells)){
      const data=loadCell(path+'.render',key,row);
      inventory[key]=hash(data.fingerprints);
    }
    console.log(name,Object.keys(inventory).length,hash(inventory));
  }
}
