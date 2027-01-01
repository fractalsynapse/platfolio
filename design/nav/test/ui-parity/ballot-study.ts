// Compare dedicated --ballot-study captures. Never update checked-in evidence here.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {catalog} from '../../../viewer/catalog/index.ts';
import {componentCell} from './components.ts';
import {isDeepStrictEqual} from 'node:util';
const [, ,old,out,priorRun,paired]=process.argv;
assert.ok(old && out && priorRun && paired && old!==out);
const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
const reference=read('design/ui-approved.json');
const components=read('design/ui-components.json');
const screens=Object.keys(catalog.screens).filter(id=>catalog.screens[id]!.url?.includes('?ballot='));
assert.equal(screens.length,14);
const proof=[];
for(const id of screens) {
  const rows:ReturnType<typeof read>[]=[priorRun,paired,old,out].map(root=>read(join(root,'screens',id+'.json')));
  for(const width of [1440,768,360]) for(const theme of ['light','dark']) {
    const key=id+'/'+width+'/'+theme;
    const [a,b,oldPanel,newPanel]=rows.map((row,i)=>{
      assert.deepEqual(row.errors,[],key);
      const entries=row.results.filter((c:{width:number;theme:string;state:string})=>c.width===width&&c.theme===theme&&c.state==='entry');
      assert.equal(entries.length,1,key);
      const [cell]=entries;
      if (i===1) {
        assert.equal(cell.changed,0,key);
        assert.deepEqual(cell.counts,{},key);
      }
      assert.deepEqual(cell.audit.web.problems,[],key);
      assert.deepEqual(cell.audit.design.problems,[],key);
      return cell;
    });
    assert.deepEqual({pixels:a.audit.pixels,semantics:a.audit.semantics},reference.cells[key],key);
    assert.deepEqual(componentCell(a.audit),components.profiles[components.cells[key]],key);
    if(width===1440 && theme==='light') {
      assert.deepEqual(a.audit,oldPanel.audit,key);
      assert.deepEqual(b.audit,newPanel.audit,key);
    }
    assert.equal(oldPanel.forms,1,key);
    assert.equal(newPanel.forms,0,key);
    assert.equal(newPanel.controls,1,key);
    assert.equal(newPanel.href,'/dashboard/teams/harbor-studio/projects/platfolio/priorities',key);
    assert.equal(oldPanel.href,newPanel.href,key);
    assert.ok(oldPanel.outside?.semantics && oldPanel.outside.pixels,key);
    assert.deepEqual(oldPanel.outside,newPanel.outside,key);
    const next=componentCell(b.audit);
    let n=components.profiles.findIndex((p:string[])=>isDeepStrictEqual(p,next));
    if(n<0)n=components.profiles.push(next)-1;
    components.cells[key]=n;
    reference.cells[key]={pixels:b.audit.pixels,semantics:b.audit.semantics};
    proof.push({key,outside:newPanel.outside,href:newPanel.href});
  }
}
reference.presentationRevisions.push({
  revision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
  reason:'Withdraw public vote forms. The only control in the read-only ballot panel links to Team priorities. Removing the panel on both revisions reproduces identical outside pixels and semantics.',
  screens,
});
for(const [file,value] of [['proof',proof],['ui-approved',reference],['ui-components',components]] as const)
  writeFileSync(join(out,file+'.json'),JSON.stringify(value,null,2)+'\n');
console.log(proof.length,'paired ballot references proven');
