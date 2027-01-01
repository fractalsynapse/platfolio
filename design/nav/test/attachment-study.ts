// A submitted image adds one download to the fixture frame. Preserve the prior
// pixels and require unchanged host UI, successful isolated journeys, and
// independent matching display captures before proposing any replacement.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {inputs,withState} from './ui-parity/evidence.ts';
import {assess} from './ui-parity/isolation.ts';
import {componentCell} from './ui-parity/components.ts';
import {catalog} from '../../viewer/catalog/index.ts';

const [prior,raw,out]=process.argv.slice(2);
assert.ok(prior && raw && out);
const git=(...args:string[])=>execFileSync('git',args,{encoding:'utf8'}).trim();
const id='embed-support-platfolio-feedback-pf-1047-team-credits-draft-attachments-201f29e8';
const screen=catalog.screens[id]!;
assert.equal(screen.scenario,'report-attachments');
const read=(...file:string[])=>JSON.parse(readFileSync(join(...file),'utf8'));
assert.equal(git('diff','--name-only','c6002d633','--','apps','packages','integrations','pnpm-lock.yaml',
  'design/nav/src','design/ui-approved.json','design/ui-components.json'),'');
assert.equal(read(prior,'run.json').signature,'c0b8b12193eabe1c755f2573e9a70ede8f10d72b1384f452f8c33a25a2404a7f');
const selection=read(out,'selection.json');
assert.equal(selection.signature,inputs());
assert.equal(selection.kind,'presentation');
assert.ok(selection.ids.includes(id));
for (const dir of [prior,out]) {
  const proof=assess(screen,withState(dir,id,screen.parity!.journey));
  assert.equal(proof.disposition,'fixture',proof.explanation);
}
const reference=read('design/ui-approved.json');
const profiles=read('design/ui-components.json');
const audit:Record<string,unknown>={};
const hash=(data:Buffer)=>createHash('sha256').update(data).digest('hex');
assert.equal(hash(readFileSync('design/fixtures/entities/dns-check.png')),
  '60196295b74f8b0288bd296810d7126c4f1ceb00be7355c868aefd7f3738f37a');
for (const width of [1440,768,360]) for (const theme of ['light','dark']) {
  const key=id+'/'+width+'/'+theme;
  const label=[id,width,theme,'entry'].join('-');
  const sample=(dir:string)=>{
    const row=read(dir,'screens',id+'.json');
    assert.deepEqual(row.errors,[]);
    const cells=row.results.filter((c:{label:string})=>c.label===label);
    assert.equal(cells.length,1);
    const {audit:cell}=cells[0];
    for(const side of ['web','design']) assert.deepEqual(cell[side].problems,[],key);
    assert.equal(cell.pixels,hash(readFileSync(join(dir,'images',label+'-design.png'))));
    assert.deepEqual(profiles.profiles[profiles.cells[key]],componentCell(cell),key);
    return {pixels:cell.pixels,semantics:cell.semantics};
  };
  const before=sample(prior);
  const after=sample(out);
  assert.deepEqual(reference.cells[key],before,key);
  assert.deepEqual(sample(raw),after,key);
  assert.equal(before.semantics,after.semantics,key);
  assert.notEqual(before.pixels,after.pixels,key);
  const host=(dir:string)=>hash(readFileSync(join(dir,'images',label+'-web.png')));
  assert.equal(host(prior),host(out),key);
  audit[key]={before,after,host:host(out)};
  reference.cells[key]=after;
}
reference.presentationRevisions.push({revision:git('rev-parse','HEAD'),screens:[id],
  reason:'Expose the scoped read-only synthetic screenshot alongside the original text evidence on PF-1047.'});
for(const [name,data] of [['ui-approved',reference],['attachment-audit',audit]] as const)
  writeFileSync(join(out,name+'.json'),JSON.stringify(data,null,2)+'\n');
console.log('Verified six changed attachment cells and unchanged host renderings.');
