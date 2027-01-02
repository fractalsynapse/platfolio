import {startProvider} from '../../fixtures/operations/providers.ts';
import {startLaunch} from '../../fixtures/operations/launch.ts';
import {isDeepStrictEqual} from 'node:util';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {inputs} from './ui-parity/evidence.ts';
import {componentCell} from './ui-parity/components.ts';
import {catalog} from '../../viewer/catalog/index.ts';

import {world} from '../../fixtures/entities/world.ts';

const [prior,repeat,out]=process.argv.slice(2);
assert.ok(prior && repeat && out);
assert.equal(new Set([prior,repeat,out].map(dir=>realpathSync(dir))).size,3);
const read=(...files:string[])=>JSON.parse(readFileSync(join(...files),'utf8'));
const git=(...args:string[])=>execFileSync('git',args,{encoding:'utf8'}).trim();
const suffixes='9e48c0c8 66cfad72 17367e22 35bfe053 5a4bf3a1 e27f4275 4b20de95 23f490df 952fa5d4 528079d5 d3b10720 d9ef96d4 82e4c4d6'.split(' ');
const ids=Object.keys(catalog.screens).filter(id=>suffixes.includes(id.slice(-8)));
assert.equal(ids.length,suffixes.length);
assert.equal(git('diff','--name-only','a19749579','--','apps','packages','integrations','pnpm-lock.yaml',
  'design/ui-approved.json','design/ui-components.json'),'');
assert.equal(read(prior,'run.json').signature,'5614aa0e2a500628dc33f3d4af77bde720f75c13e2b0311ef1df0a7ad3f2f70a');
const signature=inputs();
for (const dir of [repeat,out]) assert.deepEqual(read(dir,'selection.json'),{kind:'matrix',ids,signature});
for (const id of ids) {
  const scenario=catalog.screens[id]!.scenario!;
  const state=world(scenario as Parameters<typeof world>[0],'http://127.0.0.1:4328');
  startProvider(state);
  if (scenario.startsWith("launch-")) startLaunch(state);
  if (scenario.includes('studio-hub-sign-in')) {
    assert.ok(state.owner);
    assert.equal(state.installation.id,'studio');
    assert.equal(state.account.federation.enabled,scenario.includes('disable-studio')||scenario.endsWith('registering'));
  } else if (scenario.startsWith('provider-server-')) {
    assert.equal(state.change?.plan.scope.appId,'product-engineering-starter-worker');
    assert.equal(state.change?.plan.scope.environment,'staging');
    assert.equal(catalog.screens[id]!.url,'/dashboard/teams/product-engineering/apps/starter-worker/environments/staging/configuration?grant=server');
  } else {
    assert.equal(state.installation.id,'hub');
    const site=state.spokes.find(r=>r.id==='studio-sandbox')!;
    if (scenario.startsWith('domains-workspace-')) {
      assert.equal(site.site,scenario.endsWith('-verified')?'https://studio.example.test':'https://sandbox.studio.example');
      assert.equal(state.domains.items.some(d=>d.identityVerified===true),scenario.endsWith('-verified'));
    } else {
      assert.ok(['launch-removing','launch-retired'].includes(scenario));
      assert.equal(site.evidence?.[0]?.link?.href,state.installation.origin+'/dashboard/operations/remove-studio-sandbox');
      assert.equal(site.site,scenario==='launch-retired'?undefined:'https://sandbox.studio.example');
    }
  }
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
      if (id.endsWith('952fa5d4')) {
        // The hostname journey starts with a prefilled design form. Its entire
        // paired entry must be unchanged, and cannot supply new reference data.
        const original=read(prior,'screens',id+'.json').results.find((e:{label:string})=>e.label===cell.label);
        assert.deepEqual(cell,original,key);
        return cell.audit;
      }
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
    if (catalog.screens[id]!.scenario!.includes('studio-hub-sign-in')) {
      for (const side of ['design','web'] as const) {
        const controls=expected[side].controls;
        assert.equal(controls['header/a enabled'],id.startsWith('dashboard-changes')?25:18);
        controls['header/a enabled']=id.startsWith('dashboard-changes')?29:19;
      }
    }
    assert.deepEqual(profile,componentCell(expected),key);
    if (catalog.screens[id]!.scenario!.startsWith('domains-workspace-')) assert.deepEqual(after,before,key);
    if (after.pixels===before.pixels && after.semantics===before.semantics) continue;
    let n=components.profiles.findIndex((p:string[])=>isDeepStrictEqual(p,profile));
    if (n===-1) n=components.profiles.push(profile)-1;
    audit[key]={before:reference.cells[key],priorProfile:components.cells[key],after:{pixels:after.pixels,semantics:after.semantics},profile:n};
    components.cells[key]=n;
    reference.cells[key]={pixels:after.pixels,semantics:after.semantics};
  }
}
const screens=ids.filter(id=>Object.keys(audit).some(k=>k.startsWith(id+'/')));
assert.equal(screens.length,8);
assert.equal(Object.keys(audit).length,48);
reference.presentationRevisions.push({revision:git('rev-parse','HEAD'),screens,
  reason:'Keep Starter Worker server authorization, Studio owner context, Sandbox address verification and workspace removal evidence in their indexed scopes.',audit});
writeFileSync(join(out,'ui-approved.json'),JSON.stringify(reference,null,2)+'\n',{flag:'wx'});
writeFileSync(join(out,'ui-components.json'),JSON.stringify(components,null,2)+'\n',{flag:'wx'});
console.log('Verified',ids.length*6,'paired references. Changed',Object.keys(audit).length,'cells.',screens);
