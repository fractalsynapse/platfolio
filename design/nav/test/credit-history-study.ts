import {assess} from './ui-parity/isolation.ts';
import {withState} from './ui-parity/evidence.ts';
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
const suffixes='7c75083f 607aefe0 99b60b5c d9057dd0 2a5ba83f 5567cdde 0379ff85 59f90c66'.split(' ');
const ids=Object.keys(catalog.screens).filter(id=>suffixes.includes(id.slice(-8)));
assert.equal(ids.length,suffixes.length);
assert.equal(git('diff','--name-only','72fb1f32f','--','apps','packages','integrations','pnpm-lock.yaml',
  'design/ui-approved.json','design/ui-components.json'),'');
assert.equal(read(prior,'run.json').signature,'5614aa0e2a500628dc33f3d4af77bde720f75c13e2b0311ef1df0a7ad3f2f70a');
const signature=inputs();
for (const dir of [repeat,out]) assert.deepEqual(read(dir,'selection.json'),{kind:'presentation',ids,signature});
for (const id of ids) {
  const screen=catalog.screens[id]!;
  const scenario=screen.scenario!;
  const state=world(scenario as Parameters<typeof world>[0],'http://127.0.0.1:4328');
  const credit=state.reports.get('pf-1047')!.priorityCredits!;
  const one=scenario==='report-personal',used=scenario==='report-used';
  assert.equal(credit.activeCredits,one?1:3);
  assert.equal(credit.state,one?'reserved':used?'support_used':'converted');
  assert.equal(credit.periodId,'december-2026');
  assert.equal(state.commerce.teamId,'fractalsynapse');
  assert.equal(state.messages.get('pf-1047')!.length,one?1:2);
  const b=state.commerce.budget;
  assert.deepEqual([b.usable,b.reserved,b.supportUsed,b.allocated],one?[149,1,0,0]:used?[147,0,3,0]:[147,0,0,3]);
  assert.equal(screen.parity?.exception,'chat-registration');
  for (const dir of [prior,repeat,out]) {
    const assessment=assess(screen,withState(dir,id,screen.parity.journey));
    assert.equal(assessment.verdict,'isolated-fixture',id+' '+assessment.explanation);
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
      for(const side of ['web','design']) assert.deepEqual(cell.audit[side].problems,[],key);
      return cell.audit;
    };
    const before=capture(prior);
    const after=capture(out);
    assert.deepEqual(reference.cells[key],{pixels:before.pixels,semantics:before.semantics},key);
    assert.deepEqual(components.profiles[components.cells[key]],componentCell(before),key);
    assert.deepEqual(capture(repeat),after,key);
    const profile=componentCell(after);
    assert.deepEqual(profile,componentCell(before),key);
    assert.equal(after.semantics,before.semantics,key);
    if (id.endsWith('5567cdde')) assert.deepEqual(after,before,key);
    if (after.pixels===before.pixels && after.semantics===before.semantics) continue;
    const n=components.cells[key];
    audit[key]={before:reference.cells[key],priorProfile:components.cells[key],after:{pixels:after.pixels,semantics:after.semantics},profile:n};
    reference.cells[key]={pixels:after.pixels,semantics:after.semantics};
  }
}
const screens=ids.filter(id=>Object.keys(audit).some(k=>k.startsWith(id+'/')));
assert.equal(screens.length,7);
assert.equal(Object.keys(audit).length,42);
reference.presentationRevisions.push({revision:git('rev-parse','HEAD'),screens,
  reason:'PF-1047 December ledger. Show the substantive response before support use and retain three active credits through conversion, merge and delivery. The single team reservation is a control.',audit});
writeFileSync(join(out,'ui-approved.json'),JSON.stringify(reference,null,2)+'\n',{flag:'wx'});
console.log('Verified',ids.length*6,'paired references. Changed',Object.keys(audit).length,'cells.',screens);
