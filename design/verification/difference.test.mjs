import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {pixelDelta,classify,nodesChanged} from './difference.mjs';

test('A footer approval cannot explain a title, action or destination change',()=>{
  const left={nodes:{'@content/h1':{text:'Original'},'@footer/a':{controls:'href=/docs'}}};
  const right={nodes:{'@content/h1':{text:'Replaced'},'@footer/a':{controls:'href=/bad'},'@footer/small':{text:'© 2027'}}};
  const diff=classify('copyright',nodesChanged(left,right));
  assert.equal(diff.unexpected.length,2);
  assert.deepEqual(diff.direct.map(x=>x.path),['@footer/small']);
});
test('no antialiasing tolerance and no cropping a height change',async()=>{
  const image=(height,red)=>sharp({create:{width:2,height,channels:4,background:{r:red,g:50,b:50,alpha:1}}}).png().toBuffer();
  const before=await image(2,10);
  assert.equal((await pixelDelta(before,before)).count,0);
  assert.equal((await pixelDelta(before,await image(2,11))).count,4);
  assert.deepEqual((await pixelDelta(before,await image(3,10))).bounds,[0,2,2,3]);
});

import {containment,exact} from './containment.mjs';
test('a footer cannot overlap main or change an unrelated link',()=>{
  const prior={tree:{nodes:{'@footer':{box:'0,100,300,50'},'@page':{box:'0,0,300,100'}}}};
  const now=structuredClone(prior);
  now.tree.nodes['@footer'].box='0,80,300,50';
  const changes={direct:[{path:'@footer/nav:1',before:{controls:'href=/docs'},after:{controls:'href=/wrong'}}]};
  assert.deepEqual(containment('zone',prior,now,changes),['footer overlaps main','changed footer content @footer/nav:1']);
});
test('changing or omitting a cell cannot hide behind the component attribution',()=>{
  const evidence={'screen/360/dark':{pixels:'old',semantics:'approved'}};
  assert.throws(()=>exact(evidence,{}));
  assert.deepEqual(exact(evidence,{'screen/360/dark':{pixels:'new',semantics:'approved'}}),['screen/360/dark']);
});

import {representatives} from './groups.mjs';
test('each distinct class gets one stable witness with the largest visible delta',()=>{
 const rows=[{variant:'wide',key:'c',pixels:2},{variant:'compact',key:'a',pixels:0},{variant:'wide',key:'b',pixels:2}];
 assert.deepEqual(representatives(rows),representatives([...rows].reverse()));
 assert.deepEqual(representatives(rows).map(r=>[r.key,r.count]),[['a',1],['b',2]]);
});

import {compareActions} from './actions.mjs';
test('an action cannot disappear, regress or recover on a different identity',()=>{
 const a={x:{outcome:'confirmed'},y:{outcome:'blocked'}};
 assert.throws(()=>compareActions(a,{x:a.x}));
 assert.throws(()=>compareActions(a,{x:a.x,z:a.y}));
 const {coverage}=compareActions(a,{x:a.y,y:a.x});
 assert.equal(coverage.regressed,1);
 assert.equal(coverage.recovered,1);
});
