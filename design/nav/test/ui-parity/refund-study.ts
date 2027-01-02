// Seller refunds used to render private-workspace launch controls. Change
// only these two receipts, retaining the exact evidence for the old cells.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {inputs} from './evidence.ts';
import {componentCell} from './components.ts';
import {catalog} from '../../../viewer/catalog/index.ts';

const [prior,out,mode]=process.argv.slice(2);
const registry=mode==='registry';
assert.ok(!mode || registry);
assert.ok(prior && out && realpathSync(prior)!==realpathSync(out));
const read=(...files:string[])=>JSON.parse(readFileSync(join(...files),'utf8'));
const git=(...args:string[])=>execFileSync('git',args,{encoding:'utf8'}).trim();
const ids=registry?['dashboard-changes-disconnect-studio-oci-studio-cf2072fe',
  'dashboard-operations-disconnect-studio-oci-studio-verified-3501ca3f']:
  Object.keys(catalog.screens).filter(k=>catalog.screens[k]?.url==='/dashboard/operations/refund-pf-1048');
if(!registry)assert.deepEqual(ids,['dashboard-operations-refund-pf-1048-dc0b23ba','dashboard-operations-refund-pf-1048-fee-pending-999d3fcf']);
assert.equal(git('diff','--name-only',registry?'63dac3573':'6303feafd','--','apps','packages','integrations','pnpm-lock.yaml',
  'design/ui-approved.json','design/ui-components.json'),registry?['ChangeReviewView','OperationView'].map(name=>'packages/ui/src/views/pages/'+name+'.astro').join('\n'):'packages/ui/src/views/pages/OperationView.astro');
if(registry) assert.equal(read(prior,'run.json').signature,'c0b8b12193eabe1c755f2573e9a70ede8f10d72b1384f452f8c33a25a2404a7f');
else assert.deepEqual(read(prior,'selection.json'),{kind:'matrix',ids,signature:'822aec1967092e7a026bca51bbb507b52d50b7e3b624a3d3db1b5b2755c6e503'});
assert.deepEqual(read(out,'selection.json'),{kind:'matrix',ids,signature:inputs()});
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
    assert.notEqual(after.pixels,before.pixels,key);
    assert.notEqual(after.semantics,before.semantics,key);
    const profile=componentCell(after);
    let n=components.profiles.findIndex((p:string[])=>isDeepStrictEqual(p,profile));
    if (n===-1) n=components.profiles.push(profile)-1;
    audit[key]={before:reference.cells[key],priorProfile:components.cells[key],after:{pixels:after.pixels,semantics:after.semantics},profile:n};
    components.cells[key]=n;
    reference.cells[key]={pixels:after.pixels,semantics:after.semantics};
  }
}
assert.equal(Object.keys(audit).length,12);
reference.presentationRevisions.push({revision:git('rev-parse','HEAD'),screens:ids,
  reason:registry?'Review upstream registry disconnection and verify revocation without workspace launch actions.':'Display seller refund progress and payment evidence without private workspace launch or Railway controls.'});
for(const [name,data] of [['ui-approved',reference],['ui-components',components],[registry?'registry-audit':'refund-audit',audit]] as const)
  writeFileSync(join(out,name+'.json'),JSON.stringify(data,null,2)+'\n');
console.log('Verified twelve paired changes and their prior approved cells.');
