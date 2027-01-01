// One-time approved change of subject. Retain the superseded deployment and
// require independent direct captures to agree with the actual form submission.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {parse} from 'yaml';
import {catalog} from '../../../viewer/catalog/index.ts';
import {componentCell} from './components.ts';
import {inputs} from './evidence.ts';

const [original,prior,journey,out]=process.argv.slice(2);
assert.ok(original && prior && journey && out);
assert.equal(new Set([original,prior,journey,out].map(dir=>realpathSync(dir))).size,4);
const revision='a4e55374d6f05488f7b610f1f3c151db15f73cd8';
const git=(...args:string[])=>execFileSync('git',args,{encoding:'utf8',maxBuffer:16*1024*1024}).trim();
const paths=['apps','packages','integrations','design/nav/src','pnpm-lock.yaml','design/ui-approved.json','design/ui-components.json'];
assert.equal(git('diff','--name-only',revision,'--',...paths),'');
assert.equal(git('ls-files','--others','--exclude-standard','--',...paths),'');
const read=(...parts:string[])=>JSON.parse(readFileSync(join(...parts),'utf8'));
const before=parse(git('show',revision+':design/index.yaml')).screens;
const id='managed-app-starter-review';
const start='managed-app-starter-configure';
const current=catalog.screens[id]!;
assert.equal(before[id].url,'/dashboard/changes/managed-starter');
assert.equal(current.page,'app-new');
assert.equal(current.url,'/dashboard/teams/product-engineering/apps/new?draft=product-engineering-starter-web');
assert.deepEqual(current.references,before[id].references);
assert.deepEqual(read(prior,'selection.json'),{kind:'matrix',ids:[id],signature:'cc18225e7ce16b66840bda7810d5560bfbbd64d5378522c0564f24029b73a84b'});
assert.deepEqual(read(out,'selection.json'),{kind:'matrix',ids:[id],signature:inputs()});
assert.deepEqual(read(journey,'selection.json'),{kind:'actions',ids:[start,id],signature:'4e6ce7f74faa4fb6a4b31b1bbbf21b22b744d121bc172c661d85eb64c1e8b5d3'});
const migrations=read(journey,'migrations.json');
assert.deepEqual(migrations.map((m:{id:string})=>m.id),[start,id]);
for(const m of migrations) {
  assert.deepEqual(m.previous.action,before[m.id].actions![0]);
  assert.deepEqual(m.replacement.action,catalog.screens[m.id]!.actions![0]);
  assert.deepEqual(m.replacement.errors,[]);
  assert.equal(m.replacement.result.differences,0);
}
assert.equal(migrations[1].confirmed,true);
const submit=migrations[0].replacement;
for(const side of ['web','design']) {
  const response=submit.result[side];
  assert.equal(response.heading,'App and target');
  assert.equal(response.path,current.url);
  assert.deepEqual(response.methods,['POST','GET']);
  assert.deepEqual(response.requests,[303,200]);
  assert.deepEqual(submit.contracts[side].filter((t:string)=>!t.startsWith('GET ')),['POST prepareApp 202 displayName,slug,source ']);
}
const reference=read('design/ui-approved.json');
const components=read('design/ui-components.json');
const cells:Record<string,unknown>={};
const rows=[original,prior,out].map(dir=>read(dir,'screens',id+'.json'));
for(const width of [1440,768,360]) for(const theme of ['light','dark']) {
  const key=id+'/'+width+'/'+theme;
  const [old,first,next]=rows.map(row=>{
    assert.equal(row.id,id);
    assert.deepEqual(row.errors,[]);
    const entries=row.results.filter((c:{state:string;width:number;theme:string})=>
      c.width===width && c.theme===theme && c.state==='entry');
    assert.equal(entries.length,1,key);
    const [cell]=entries;
    assert.equal(cell.changed,0,key);
    assert.deepEqual(cell.counts,{},key);
    for(const side of ['web','design']) assert.deepEqual(cell.audit[side].problems,[],key);
    return cell.audit;
  });
  const profile=components.profiles[components.cells[key]];
  assert.deepEqual(reference.cells[key],{pixels:old.pixels,semantics:old.semantics},key);
  assert.deepEqual(profile,componentCell(old),key);
  cells[key]={...reference.cells[key],profile};
  assert.deepEqual(first,next,key);
  assert.notEqual(next.pixels,old.pixels,key);
  assert.notEqual(next.semantics,old.semantics,key);
  if(width===1440 && theme==='light')
    assert.deepEqual(submit.result.destinationAudit.hashes,[next.semantics,next.semantics]);
  reference.cells[key]={pixels:next.pixels,semantics:next.semantics};
  const nextProfile=componentCell(next);
  let index=components.profiles.findIndex((p:string[])=>isDeepStrictEqual(p,nextProfile));
  if(index<0) index=components.profiles.push(nextProfile)-1;
  components.cells[key]=index;
}
const reason='Use the submitted Starter Web repository import review for Staging and Production. Preserve the unrelated Research Library deployment in design/reference/starter-deployment-history.json.';
reference.presentationRevisions.push({revision,reason,screens:[id]});
const history={revision,reason,id,screen:before[id],cells,actions:migrations.map(
  (m:typeof migrations[number])=>({id:m.id,previous:m.previous.action,replacement:m.replacement.action}))};
for(const [name,data] of [['ui-approved',reference],['ui-components',components],['starter-deployment-history',history]] as const)
  writeFileSync(join(out,name+'.json'),JSON.stringify(data,null,2)+'\n');
