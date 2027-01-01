import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {digest,inputs} from '../../viewer/server/signature.ts';
import {catalog} from '../../viewer/catalog/index.ts';
import {componentCell} from './ui-parity/components.ts';
import {providerScenarios} from '../../fixtures/scenarios/providers.ts';

// Every phase must be sampled. The decision's return link is also rendered
// on the approved operation and the later application observation.
const [original,full,out]=process.argv.slice(2);
assert.ok(original && full && out);
assert.equal(new Set([original,full,out].map(dir=>realpathSync(dir))).size,3);
const read=(...files:string[])=>JSON.parse(readFileSync(join(...files),'utf8'));
const git=(...args:string[])=>execFileSync('git',args,{encoding:'utf8'}).trim();
const revision=git('rev-parse','d80978281');
assert.equal(git('diff','--name-only',revision,'--','apps','packages','integrations','pnpm-lock.yaml',
  'design/index.yaml','design/fixtures','design/nav/src','design/ui-approved.json','design/ui-components.json'),'');
assert.equal(read(original,'run.json').signature,'5614aa0e2a500628dc33f3d4af77bde720f75c13e2b0311ef1df0a7ad3f2f70a');
assert.equal(read(full,'run.json').signature,'ca62074ce3deb102ccc85f624b2f020cf838dd46ab7c9ad7a9b7212a772fa7ea');
const phases=Object.entries(providerScenarios).filter(([,v])=>v.task==='server');
const ids=Object.keys(catalog.screens).filter(id=>phases.some(([key])=>key===catalog.screens[id]!.scenario));
assert.deepEqual([...new Set(ids.map(id=>catalog.screens[id]!.scenario))].sort(),phases.map(([key])=>key).sort());
assert.equal(ids.length,7);
assert.deepEqual(read(out,'selection.json'),{kind:'matrix',ids,signature:inputs()});
const reference=read('design/ui-approved.json');
const components=read('design/ui-components.json');
const audit:Record<string,unknown>={};
const back='/dashboard/teams/product-engineering/apps/starter-worker/environments/staging/configuration?grant=server';
const old=back.replace('/starter-worker/','/studio-web/');
for (const id of ids) {
  const phase=phases.find(([key])=>key===catalog.screens[id]!.scenario)![1].phase;
  const control=id==='config-apps-with-worker'||id==='config-server'||phase==='authorize'||phase==='needed';
  for (const width of [1440,768,360]) for (const theme of ['light','dark']) {
    const key=id+'/'+width+'/'+theme;
    const label=id+'-'+width+'-'+theme+'-entry';
    const capture=(dir:string)=>{
      const row=read(dir,'screens',id+'.json');
      assert.equal(row.id,id);
      assert.deepEqual(row.errors,[],key);
      const hits=row.results.filter((r:{label:string})=>r.label===label);
      assert.equal(hits.length,1,key);
      const [cell]=hits;
      assert.equal(cell.changed,0,key);
      assert.deepEqual(cell.counts,{},key);
      for (const side of ['web','design']) assert.deepEqual(cell.audit[side].problems,[],key);
      return cell.audit;
    };
    const current=capture(out);
    assert.deepEqual(current,capture(full),key);
    assert.deepEqual(componentCell(current),components.profiles[components.cells[key]],key);
    const tree:string=readFileSync(join(out,'details',label+'.entry.json'),'utf8');
    assert.equal(digest(tree),current.semantics,key);
    assert.ok(!tree.includes(old),key);
    const before=reference.cells[key];
    assert.equal(current.pixels,before.pixels,key);
    if (control) {
      assert.equal(current.semantics,before.semantics,key);
      continue;
    }
    const prior=capture(original);
    assert.deepEqual(before,{pixels:prior.pixels,semantics:prior.semantics},key);
    assert.ok(tree.includes(back),key);
    // No other text, control, hierarchy or style may have changed.
    assert.equal(digest(tree.replaceAll(back,old)),before.semantics,key);
    const after={pixels:current.pixels,semantics:current.semantics};
    audit[key]={before,after,old,back};
    reference.cells[key]=after;
  }
}
assert.equal(Object.keys(audit).length,18);
assert.deepEqual(Object.keys(read(full,'readiness.json').changes).sort(),Object.keys(audit).sort());
const screens=ids.filter(id=>Object.keys(audit).some(k=>k.startsWith(id+'/')));
reference.presentationRevisions.push({revision,screens,audit,
  reason:'Return from Starter Worker server review, deployment and health observation to the same staging configuration.'});
writeFileSync(join(out,'ui-approved.json'),JSON.stringify(reference,null,2)+'\n',{flag:'wx'});
console.log('Verified 42 paired server displays including 18 exact return-link changes.');
