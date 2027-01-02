import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from '@playwright/test';
import {digest,inputs} from '../viewer/server/signature.ts';
import {matrix} from './matrix.mjs';
import {componentCell} from '../nav/test/ui-parity/components.ts';
import {hash,witness} from '../viewer/server/changes.ts';
import {atomic,contract,history} from '../viewer/server/promotion.ts';
import {auditActions} from './actions.mjs';
import {loadCell} from './layers.ts';
import {ledger,root} from './ledger.mjs';
import {representatives} from './groups.mjs';

const output='test-results/ui-parity';
const read=name=>JSON.parse(readFileSync(join(output,name+'.json')));
const sum=name=>digest(readFileSync(join(output,name+'.json')));
function examine(c,local){
  let images=0;
  const archive=existsSync(join(root,'review/index.json'));
  for(const group of c.data.groups){
    const reps=representatives(c.inventory.members[group.id]);
    assert.deepEqual(reps,group.representatives);
    if(local&&archive)for(const r of reps){
      witness('.',new URLSearchParams({change:group.id,variant:r.variant}),c);
      images++;
    }
  }
  if(local&&existsSync(join(root,'first.json')))assert.equal(hash(ledger()),c.data.ledger,'Altered change chain');
  return {images,archive};
}
function verify(c,dir,totals){
  const run=read('run'),report=read('report'),candidate=read('candidate'),current=read('readiness');
  assert(!run.interrupted&&run.viewer&&run.signature===inputs(),'Incomplete or stale capture');
  const exceptions=[];
  assert.deepEqual(Object.keys(candidate).sort(),Object.keys(c.inventory.matrix).sort());
  const displays=matrix(run.ids,candidate);
  for(const id of run.ids){
    const screen=read('screens/'+id);
    assert.equal(screen.id,id);
    for(const r of screen.results.filter(r=>r.state==='entry'&&r.audit)){
      const k=id+'/'+r.width+'/'+r.theme,a=r.audit;
      if(displays.visit(id,r.width,r.theme)){
        assert.equal(r.changed,0,k);
        assert.equal(a.layers,hash(loadCell(dir,k,a).fingerprints),k);
        continue;
      }
      const reasons=[];
      if(candidate[k].pixels!==a.pixels||candidate[k].semantics!==a.semantics)reasons.push('capture');
      if(hash(candidate[k])!==hash(c.inventory.matrix[k]))reasons.push('presentation');
      if(hash(componentCell(a))!==hash(c.proof.components[k])||
        hash([a.web.controls,a.web.regions,a.design.controls,a.design.regions])!==c.inventory.profiles[k])reasons.push('components');
      if(a.layers!==c.proof.layers[k]||a.layers!==hash(loadCell(dir,k,candidate[k]).fingerprints))reasons.push('hierarchy');
      if(reasons.length)exceptions.push({key:k,reasons});
    }
  }
  const counts=displays.complete();
  const s=current.summary;
  const problems={actions:totals.actions-totals.confirmed,graphs:totals.workflows-totals.connected,
    missing:s.missing,accessibility:s.accessFindings,responsive:s.layoutFindings,unclassified:s.unclassified,
    visual:report.summary.unresolved,tree:report.tree.issues.length,exceptions:exceptions.length};
  assert.equal(s.passed,totals.confirmed);
  assert.equal(s.workflowsFullyConnected,totals.connected);
  const environment={browser:digest(readFileSync(chromium.executablePath())),platform:process.platform,
    architecture:process.arch,node:process.version,journeys:run.journeys};
  return {problems,exceptions,environment,...counts,proof:{signature:run.signature,revision:report.revisions.head,
    environment:hash(environment),seal:c.seal,behavior:sum('behavior'),report:sum('report')}};
}
async function main(command){
  const c=contract('.'),state=history(c);
  const groups=c.data.groups.map(g=>({id:g.id,title:g.title,combinations:g.combinations,representatives:g.representatives.length,
    pending:g.representatives.filter(r=>!state.approved.has(g.id+'/'+r.variant)).length}));
  const result={proposal:c.data.id,combinations:c.requirements.size,groups,promoted:state.promoted.length,
    pending:c.requirements.size-state.promoted.length,decisions:state.events.length};
  if(command==='changes'||command==='references:check')return result;
  Object.assign(result,examine(c,command!=='behavior'));
  if(command==='representatives'||command==='attribution'){
    assert(result.archive,'Local before and after evidence required');
    return result;
  }
  const {totals}=auditActions(output);
  result.behavior=totals;
  if(command==='behavior'){
    if(totals.confirmed!==totals.actions||totals.connected!==totals.workflows)process.exitCode=1;
    return result;
  }
  assert(['verify','exceptions','references:prepare'].includes(command));
  const {proof,...verification}=verify(c,output,totals);
  Object.assign(result,verification);
  atomic(join(output,'shared-changes.json'),result);
  if(Object.values(result.problems).some(n=>n!==0))process.exitCode=1;
  else if(command!=='exceptions'&&result.archive){
    atomic(join(output,'shared-proof.json'),proof);
    // The only positive decision test uses a disposable viewer process.
    execFileSync('pnpm',['exec','tsx','design/verification/viewer.mjs'],{stdio:['ignore','pipe','inherit']});
    result.isolatedDecision='passed';
  }
  else if(command==='references:prepare')throw Error('Reconstruct local evidence before preparing references');
  return result;
}
try{
  const result=await main(process.argv[2]);
  if(process.argv.includes('--json'))console.log(JSON.stringify(result));
  else{
    console.log('Shared changes ·',result.combinations,'unique combinations ·',result.pending,'pending ·',result.promoted,'promoted');
    console.table(result.groups);
    if(result.behavior)console.log(result.behavior);
    if(result.problems)console.log(result.problems);
  }
}catch(error){
  if(process.argv.includes('--json'))console.log(JSON.stringify({error:String(error)}));
  else console.error(error);
  process.exitCode=1;
}
