import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {captureLayers,hash} from './layers.ts';
import {digest} from '../../../viewer/server/signature.ts';
import type {Page} from '@playwright/test';
import {loadCell} from '../../../verification/layers.ts';

test('archived components, regions and pixels are independently reproducible and bound to the semantic sample',async()=>{
  const root=mkdtempSync(join(tmpdir(),'layers-'));
  try{
    const page={evaluate:async()=>({tokens:{'--surface':'white'},components:[{id:'footer',region:'footer'}]})} as unknown as Page;
    const tree={nodes:{'@footer':{text:'Source'}},width:360,theme:'light'} as unknown as Parameters<typeof captureLayers>[1];
    const image=Buffer.from('image');
    const key='home/360/light', label='home-360-light-entry';
    const expected={pixels:digest(image),semantics:hash(tree)};
    const fingerprint=await captureLayers(page,tree,image,root,label);
    const data=loadCell(root,key,expected);
    assert.equal(hash(data.fingerprints),fingerprint);
    assert.ok(data.fingerprints.regions['@footer']);
    assert.throws(()=>loadCell(root,key,{...expected,semantics:hash({})}));
    writeFileSync(join(root,'layers',label+'.png'),'tampered');
    assert.throws(()=>loadCell(root,key,expected));
    assert.throws(()=>loadCell(root,'home/768/light',expected));
  }finally{rmSync(root,{recursive:true,force:true});}
});
