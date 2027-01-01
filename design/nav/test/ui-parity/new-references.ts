import { componentCell } from './components.ts';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

// Produce a candidate only. Require two independent captures, no missing
// variants or UI differences and no replacement of any approved cell.
export function appendNewReferences(prior:string|((id:string)=>string),out:string,screens:string[],reason:string) {
  const read=(file:string)=>JSON.parse(readFileSync(file,'utf8'));
  const reference=read('design/ui-approved.json');
  const components=read('design/ui-components.json');
  for(const id of screens) {
    const captures:ReturnType<typeof read>[]=[typeof prior==='string'?prior:prior(id),out].map(dir=>read(join(dir,'screens',id+'.json')));
    for(const width of [1440,768,360]) for(const theme of ['light','dark']) {
      const key=id+'/'+width+'/'+theme;
      assert.ok(!reference.cells[key] && !(key in components.cells),key);
      const cells=captures.map(row=>{
        assert.equal(row.id,id);
        assert.deepEqual(row.errors,[],key);
        const entries=row.results.filter((c:{state:string;width:number;theme:string})=>c.width===width && c.theme===theme && c.state==='entry');
        assert.equal(entries.length,1,key);
        const [cell]=entries;
        assert.equal(cell.changed,0,key);
        assert.deepEqual(cell.counts,{},key);
        assert.deepEqual(cell.audit.web.problems,[],key);
        assert.deepEqual(cell.audit.design.problems,[],key);
        return cell.audit;
      });
      assert.deepEqual(cells[0],cells[1],key);
      const {pixels,semantics}=cells[1];
      reference.cells[key]={pixels,semantics};
      const next=componentCell(cells[1]);
      let index=components.profiles.findIndex((p:string[])=>isDeepStrictEqual(p,next));
      if(index<0)index=components.profiles.push(next)-1;
      components.cells[key]=index;
    }
  }
  reference.presentationRevisions.push({
    revision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
    reason,
    screens,
  });
  for(const [name,data] of [['ui-approved',reference],['ui-components',components]] as const)
    writeFileSync(join(out,name+'.json'),JSON.stringify(data,null,2)+'\n');
  console.log('Verified',screens.length*6,'new references');
}
