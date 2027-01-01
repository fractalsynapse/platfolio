import {isDeepStrictEqual} from 'node:util';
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
const scenarios=['app-purchase','app-deployed'] as const;
const ids=Object.keys(catalog.screens).filter(id=>scenarios.some(k=>catalog.screens[id]?.scenario===k));
assert.equal(ids.length,2);
assert.equal(git('diff','--name-only','3a3d81815','--','apps','packages','integrations','pnpm-lock.yaml',
  'design/ui-approved.json','design/ui-components.json'),'');
assert.equal(read(prior,'run.json').signature,'3240105d7f33b48ea0cb0a92ec27ee939a3a8b29b3d1f2f8f8db9ab8603484d4');
const signature=inputs();
for (const dir of [repeat,out]) assert.deepEqual(read(dir,'selection.json'),{kind:'matrix',ids,signature});
for(const scenario of scenarios) {
  const state=world(scenario,'http://127.0.0.1:4328');
  const release=state.deployments.entries.find(item=>item.id==='field-notes-staging')!;
  assert.equal(release.state,'succeeded');
  assert.equal(release.scope.teamId,'product-engineering');
  assert.equal(release.scope.environment,'staging');
  assert.equal(release.scope.appId,'product-engineering-field-notes');
  if (scenario==='app-purchase') {
    const receipt=state.editions.receipts.find(r=>r.id==='field-021')!;
    assert.equal(receipt.orderId,'PF-1048');
    assert.equal(receipt.teamId,release.scope.teamId);
    assert.equal(receipt.pin.releaseId,'0.2.1');
    assert.equal(receipt.pin.images?.[0]?.repository,'registry.example/field-021');
    assert.deepEqual(release.applied,receipt.pin);
    assert.deepEqual(release.desired,receipt.pin);
  } else assert.equal(release.applied?.sourceCommit,'381f7ac');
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
    const profile=componentCell(after);
    const expected=structuredClone(before);
    if (catalog.screens[id]?.scenario==='app-purchase') {
      // The acquisition link and the release update form appear only for a purchased pin.
      for (const side of ['design','web'] as const) {
        const controls=expected[side].controls;
        assert.equal(controls['content/a enabled'],8);
        assert.equal(controls['content/button enabled'],1);
        assert.equal(controls['content/select enabled required'],undefined);
        controls['content/a enabled']=9;
        controls['content/button enabled']=2;
        controls['content/select enabled required']=1;
      }
    }
    assert.deepEqual(profile,componentCell(expected),key);
    if (after.pixels===before.pixels && after.semantics===before.semantics) continue;
    assert.equal(catalog.screens[id]?.scenario,'app-purchase','Compose must be unchanged');
    assert.notEqual(after.semantics,before.semantics,key);
    let n=components.profiles.findIndex((p:string[])=>isDeepStrictEqual(p,profile));
    if (n===-1) n=components.profiles.push(profile)-1;
    audit[key]={before:reference.cells[key],priorProfile:components.cells[key],after:{pixels:after.pixels,semantics:after.semantics},profile:n};
    components.cells[key]=n;
    reference.cells[key]={pixels:after.pixels,semantics:after.semantics};
  }
}
const screens=ids.filter(id=>Object.keys(audit).some(k=>k.startsWith(id+'/')));
assert.equal(Object.keys(audit).length,6);
assert.equal(screens.length,1);
reference.presentationRevisions.push({revision:git('rev-parse','HEAD'),screens,
  reason:'Apply PF-1048 receipt field-021 and its 0.2.1 release and web image instead of the unrelated Compose commit 381f7ac.',audit});
writeFileSync(join(out,'ui-approved.json'),JSON.stringify(reference,null,2)+'\n',{flag:'wx'});
writeFileSync(join(out,'ui-components.json'),JSON.stringify(components,null,2)+'\n',{flag:'wx'});
console.log('Verified',ids.length*6,'paired references. Changed',Object.keys(audit).length,'cells.',screens);
