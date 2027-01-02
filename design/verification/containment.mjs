import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';

// Secondary invariants for isolated builds. These are in addition to exact
// matching against each complete, signed-off source step of the proposal.
export function containment(change,previous,current,delta) {
  const problems=[];
  function check(value,message) { if(!value) problems.push(message); }
  const footer=current.tree.nodes['@footer'];
  if(footer?.box){
    const [,top]=footer.box.split(',').map(Number);
    const main=current.tree.nodes['@page']?.box;
    if(main){
      const [,y,,height]=main.split(',').map(Number);
      check(y+height<=top,'footer overlaps main');
    }
  }
  if(change==='copyright'||change==='zone'){
    const copyright='@footer/div:1/span:1/small:1';
    if(change==='copyright'){
      check(!previous.tree.nodes[copyright] && current.tree.nodes[copyright]?.text==='© 2027','missing copyright');
      check(isDeepStrictEqual(previous.states,current.states),'copyright changed control inventory');
    }
    for(const row of delta.direct){
      const {before,after,path}=row;
      if(!path.startsWith('@footer'))continue;
      if(change==='zone'&&path.startsWith('@footer/div:1/label:1')){
        const expected={'@footer/div:1/label:1':'Time zone','@footer/div:1/label:1/select:1':'',
          '@footer/div:1/label:1/select:1/option:1':'Automatic (UTC)'};
        check(!before && after && expected[path]===after.text,'unexpected time zone control '+path);
      }else if(change==='copyright'&&path===copyright)continue;
      else check(before&&after&&before.text===after.text&&before.controls===after.controls,'changed footer content '+path);
    }
  }
  if(['width','divider','breadcrumbs'].includes(change)){
    check(isDeepStrictEqual(previous.states,current.states),'layout changed controls');
    check(previous.tree.aria===current.tree.aria,'layout changed accessible content');
  }
  return problems;
}

export function exact(expected,current){
  assert.deepEqual(Object.keys(current).sort(),Object.keys(expected).sort(),'incomplete cell inventory');
  return Object.keys(current).filter(k=>!isDeepStrictEqual(expected[k],current[k]));
}
