import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {inputs} from './evidence.ts';
import {componentCell} from './components.ts';
import {catalog} from '../../../viewer/catalog/index.ts';

import {world} from '../../../fixtures/entities/world.ts';

const [prior,repeat,out]=process.argv.slice(2);
assert.ok(prior && repeat && out);
assert.equal(new Set([prior,repeat,out].map(dir=>realpathSync(dir))).size,3);
const read=(...files:string[])=>JSON.parse(readFileSync(join(...files),'utf8'));
const git=(...args:string[])=>execFileSync('git',args,{encoding:'utf8'}).trim();
const scenarios=['restore','restore-verified','restore-verifying','restore-waiting'] as const;
const ids=Object.keys(catalog.screens).filter(id=>scenarios.some(k=>catalog.screens[id]?.scenario===k));
assert.equal(ids.length,5);
assert.equal(git('diff','--name-only','ec62c0b2b','--','apps','packages','integrations','pnpm-lock.yaml',
  'design/ui-approved.json','design/ui-components.json'),'');
assert.equal(read(prior,'run.json').signature,'95d868b66c35d13b1833dc93e1014aa6a8ffd3b5999573f56386387f8fa97642');
const signature=inputs();
for (const dir of [repeat,out]) assert.deepEqual(read(dir,'selection.json'),{kind:'matrix',ids,signature});
for (const scenario of scenarios) {
  const state=world(scenario,'http://127.0.0.1:4328');
  const change=state.change!;
  const release=state.deployments.entries.find(item=>item.id==='87f6a3fc-e332-4dd4-a094-128482dcf067')!;
  assert.equal(release.state,'succeeded');
  assert.deepEqual(release.applied,{kind:'release',releaseId:'0.3.9',digest:'sha256:'+'9'.repeat(64),recipeDigest:'sha256:'+'f'.repeat(64)});
  assert.deepEqual(change.plan.scope,release.scope);
  const previous=state.backups.points.find(p=>p.id==='previous')!;
  assert.equal(previous.status,'verified');
  assert.equal(previous.pin?.releaseId,'0.3.8');
  assert.deepEqual(change.plan.expected,release.applied);
  assert.deepEqual(change.plan.proposed,previous.pin);
  assert.deepEqual(change.environment.applied,scenario==='restore-verified'?previous.pin:release.applied);
  if (change.operation) assert.deepEqual(change.operation.before,release.applied);
}
const reference=read('design/ui-approved.json');
const components=read('design/ui-components.json');
const audit:Record<string,unknown>={};
for (const id of ids) {
  for (const width of [1440,768,360]) for(const theme of ['light','dark']) {
    const key=id+'/'+width+'/'+theme;
    const capture=(dir:string):Parameters<typeof componentCell>[0] & {pixels:string;semantics:string}=>{
      const row=read(dir,'screens',id+'.json');
      assert.equal(row.id,id);
      assert.deepEqual(row.errors,[],key);
      const entries=row.results.filter((cell:{label:string})=>cell.label===id+'-'+width+'-'+theme+'-entry');
      assert.equal(entries.length,1,key);
      const [cell]=entries;
      assert.equal(cell.changed,0,key);
      assert.deepEqual(cell.counts,{},key);
      for(const side of ['web','design']) assert.deepEqual(cell.audit[side].problems,[],key);
      return cell.audit;
    };
    const before=capture(prior);
    const after=capture(out);
    assert.deepEqual(reference.cells[key],{pixels:before.pixels,semantics:before.semantics},key);
    assert.deepEqual(components.profiles[components.cells[key]],componentCell(before),key);
    assert.deepEqual(capture(repeat),after,key);
    assert.deepEqual(componentCell(after),componentCell(before),key);
    if (after.pixels===before.pixels && after.semantics===before.semantics) continue;
    assert.notEqual(after.semantics,before.semantics,key);
    audit[key]={before:reference.cells[key],after:{pixels:after.pixels,semantics:after.semantics}};
    reference.cells[key]={pixels:after.pixels,semantics:after.semantics};
  }
}
const screens=ids.filter(id=>Object.keys(audit).some(k=>k.startsWith(id+'/')));
if (screens.length) reference.presentationRevisions.push({revision:git('rev-parse','HEAD'),screens,
  reason:'Review restoring the verified Workbench 0.3.8 checkpoint from the current 0.3.9 deployment. Preserve the applied pin until restoration succeeds.',audit});
writeFileSync(join(out,'ui-approved.json'),JSON.stringify(reference,null,2)+'\n');
console.log('Verified',ids.length*6,'paired references. Changed',Object.keys(audit).length,'cells.',screens);
