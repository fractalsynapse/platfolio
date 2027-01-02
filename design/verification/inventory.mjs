import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {join} from 'node:path';
import {digest} from '../viewer/server/signature.ts';
import {recordedConfirmations,table} from '../nav/test/ui-parity/verify-report.ts';
import {execFileSync} from 'node:child_process';

const root='test-results/288/evidence';
const json=file=>JSON.parse(readFileSync(file,'utf8'));
const stringify=o=>JSON.stringify(o,null,2)+'\n';
const fingerprint=o=>digest(JSON.stringify(o));
export function inventory(dir) {
  const read=name=>json(join(dir,name+'.json'));
  const {signature,ids,viewer,journeys,interrupted}=read('run');
  assert(viewer && !interrupted && signature && journeys);
  const viewerReport=read('readiness');
  const {screens,summary,changes,componentDifferences,diagnoses}=viewerReport;
  const rows=table(dir,'actions.csv');
  recordedConfirmations(viewerReport,rows);
  let index=0;
  const candidate=read('candidate');
  const actions={},counts={};
  assert.equal(ids.length,new Set(ids).size);
  for(const [screen,row] of Object.entries(screens)){
    assert(ids.includes(screen));
    const captured=read('screens/'+screen);
    assert.equal(captured.id,screen);
    const entries=captured.results.filter(r=>r.audit && r.state==='entry');
    assert.equal(entries.length,6,screen);
    for(const {width,theme,audit} of entries){
      const cell=screen+'/'+width+'/'+theme;
      assert.deepEqual(candidate[cell],{pixels:audit.pixels,semantics:audit.semantics},cell);
    }
    for(const edge of row.actions){
      const id=screen+'/'+fingerprint(edge.action);
      assert(!actions[id],id);
      const outcome=rows[index++].Diagnosis;
      counts[outcome]=(counts[outcome]??0)+1;
      actions[id]={outcome,evidence:fingerprint(edge)};
    }
  }
  assert.deepEqual(counts,diagnoses);
  assert.equal(Object.keys(actions).length,summary.actions);
  assert.equal(Object.keys(candidate).length,summary.matrix);
  assert.equal(Object.keys(changes).length,summary.regressions);
  assert.equal(Object.keys(componentDifferences).length,summary.changedComponentCells);
  return {signature,journeys,ids:fingerprint(ids),summary,actions,candidate,changes,componentDifferences};
}
export function compare(before,after) {
  assert.equal(before.ids,after.ids);
  const delta={actions:{},cells:{}};
  for(const key of ['actions','candidate']) {
    assert.deepEqual(Object.keys(before[key]).sort(),Object.keys(after[key]).sort(),key+' inventory');
  }
  for(const [id,a] of Object.entries(before.actions)){
    const b=after.actions[id];
    if(a.outcome!=='confirmed'||b.outcome!=='confirmed')delta.actions[id]={from:a,to:b};
  }
  for(const cell of Object.keys(before.candidate)){
    const status=run=>({reference:run.changes[cell]??[],components:run.componentDifferences[cell]??null,hashes:run.candidate[cell]});
    if([before,after].some(r=>r.changes[cell]||r.componentDifferences[cell]))delta.cells[cell]={from:status(before),to:status(after)};
  }
  return delta;
}
if(process.argv[1]?.endsWith('/inventory.mjs')){
  const ledger='design/verification/original.json';
  const records={};
  const versions={green:'c5c3f3654',six:'877b983d9',ten:'954d3bdcf'};
  const sealed=json(ledger);
  const runs={};
  for(const [name,ref] of Object.entries(versions)){
    const run=runs[name]=inventory(join(root,name));
    assert.equal(run.signature,sealed[name].signature);
    const revision=execFileSync('git',['rev-parse',ref],{encoding:'utf8'}).trim();
    records[name]={revision,signature:run.signature,journeys:run.journeys,inventory:fingerprint(run),summary:run.summary};
  }
  for(const name of ['six','ten'])compare(runs.green,runs[name]);
  assert.deepEqual(Object.values(records).map(x=>[x.summary.unresolved,x.summary.regressions,x.summary.changedComponentCells]),[[0,0,0],[1122,6606,84],[1142,6606,6600]]);
  const baseline=compare(runs.green,runs.ten);
  const file=join(root,'original.json');
  if(!existsSync(file))writeFileSync(file,stringify(baseline),{flag:'wx'});
  assert.deepEqual(json(file),baseline);

  assert.deepEqual(json(ledger),records);
  console.log('Preserved and verified',Object.keys(baseline.actions).length,'actions and',Object.keys(baseline.cells).length,'changed cells');
}
