import test from 'node:test';
import assert from 'node:assert/strict';
import {behavior,behavioralReference,type Sample} from './behavior.ts';
import {catalog} from '../../../viewer/catalog/index.ts';
import {uniqueState} from './transitions.ts';
const source=()=>({
  title:'Invitation',
  aria:'- main: Open Tools\n- contentinfo:\n  - text: Old notice',
  css:['outline'],
  nodes:{
    '@header':{structure:'header visible',box:'0,0,1440,60',style:''},
    '@page/button:1':{structure:'button visible',text:'Accept',controls:'action=/teams/open',style:''},
    '@footer/span:1':{structure:'span visible',text:'Old notice',style:''},
    '@footer/a:1':{structure:'a visible',text:'Source',controls:'href=/source',style:''}
  }
} as unknown as Sample);
test('behavior is independent of footer copy and position, but preserves all controls and scope',()=>{
 const a=source(),b=source();
 b.nodes['@footer/span:1']!.text='Updated';
 b.aria=b.aria.replace('Old notice','Updated');
 b.nodes['@page/button:1']!.box='3,4,7,8';
 assert.equal(behavior(a),behavior(b));
 for(const [key,value] of [['@page/button:1','disabled'],['@page/button:1','action=/teams/other'],['@footer/a:1','href=/other']] as const){
  const c=source();
  c.nodes[key]!.controls=value;
  assert.notEqual(behavior(a),behavior(c));
 }
 delete b.nodes['@page/button:1'];
 assert.notEqual(behavior(a),behavior(b));
});
test('preserve focus, scroll position, accessible field evidence and duplicate rejection',()=>{
 const a=source(),b=source(),c=source(),d=source();
 b.nodes['@page/button:1']!.style='1px solid red';
 c.nodes['@header']!.box='0,-300,1440,60';
 d.aria+='\n- textbox "Name": Example';
 assert.equal(new Set([a,b,c,d].map(behavior)).size,4);
 const pin={semantics:behavior(a)};
 assert(!uniqueState('one',['one','two'],{'one/1440/light':pin,'two/1440/light':pin},pin.semantics));
 const screens=catalog.screens;
 assert.equal(Object.keys(behavioralReference(screens)).length,Object.keys(screens).length);
 assert.throws(()=>behavioralReference({...screens,unknown:{page:'unknown'}}));
});
