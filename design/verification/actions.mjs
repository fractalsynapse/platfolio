import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {catalog} from '../viewer/catalog/index.ts';
import {inputs} from '../viewer/server/signature.ts';
import {accepted,diagnosis} from '../nav/test/ui-parity/readiness.ts';
import {gaps} from '../nav/test/ui-parity/gaps.ts';
import {hash} from '../nav/test/ui-parity/layers.ts';
import {inventory} from './inventory.mjs';
import {contract} from '../viewer/server/promotion.ts';
import {root} from './ledger.mjs';

export function compareActions(prior,measured) {
  const rows=[],coverage={confirmed:0,recovered:0,regressed:0,outstanding:0,retained:0};
  assert.deepEqual(Object.keys(measured).sort(),Object.keys(prior).sort(),'Lost, changed or unindexed actions');
  for(const [id,before] of Object.entries(prior)){
    const after=measured[id];
    const old=before.outcome==='confirmed',ok=after.outcome==='confirmed';
    const status=old?ok?'retained':'regressed':ok?'recovered':'outstanding';
    if(ok)coverage.confirmed++;
    coverage[status]++;
    rows.push({id,before,after,status});
  }
  return {rows,coverage};
}

export function auditActions(dir){
  const read=name=>JSON.parse(readFileSync(join(dir,name+'.json')));
  const focused=existsSync(join(dir,'selection.json'));
  const meta=read(focused?'selection':'run');
  assert.equal(meta.signature,inputs(),'Stale capture');
  assert(focused?meta.kind==='actions':meta.viewer&&!meta.interrupted);
  const priorPath=join(root,'ten');
  const original=JSON.parse(readFileSync('design/verification/original.json'));
  const previous=contract('.').proof;
  if(existsSync(join(priorPath,'readiness.json'))){
    const archived=inventory(priorPath);
    assert.equal(hash(archived),original.ten.inventory,'Historical evidence changed');
    assert.deepEqual(previous.actions,archived.actions);
  }
  const repairs=JSON.parse(gunzipSync(readFileSync('design/verification/recoveries.json.gz')));
  assert.equal(hash(repairs),'e6346557336010169442c758c5c3c9978f4726fa8d0d12be5e8ecbbbc2772051');
  assert.deepEqual(Object.keys(repairs).sort(),Object.keys(previous.actions).filter(id=>previous.actions[id].outcome!=='confirmed').sort());
  const measured={},links={};
  for(const [screen,s] of Object.entries(catalog.screens)){
    assert(meta.ids.includes(screen),screen);
    const rows=read('actions/'+screen);
    assert.deepEqual(rows.map(r=>r.action),s.actions??[],screen);
    links[screen]=[];
    for(const [index,row] of rows.entries()){
      const id=screen+'/'+hash(row.action);
      assert(!measured[id],id);
      const initial={errors:previous.errors[id]};
      assert(Array.isArray(initial.errors),id);
      const ok=accepted(row);
      const outcome=diagnosis(row);
      assert.equal(ok,outcome==='confirmed');
      if(ok)links[screen].push(row.action.destination);
      const errors=row.errors.join(' ');
      const reason=ok?(repairs[id]?.reason??'retained'):
        /Unexpected link source|Unrecognized|initial|entry|source/i.test(errors)?'source recognition':
        /destination|proven change/.test(outcome)?'destination and state evidence':
        errors?'browser or fixture failure':'action-specific evidence';
      measured[id]={outcome,repair:repairs[id],source:screen,destination:row.action.destination,label:row.action.label,reason,
        previousErrors:initial.errors,errors:row.errors,web:row.result?.web?.status,design:row.result?.design?.status,
        artifact:'actions/'+screen+'.json#/'+index,evidence:hash(row)};
    }
  }
  const {rows,coverage}=compareActions(previous.actions,measured);
  const workflows={};
  for(const [id,w] of Object.entries(catalog.workflows)){
    const graph=gaps(w.entry,w.screens,k=>links[k]);
    const pending=rows.filter(r=>w.screens.includes(r.after.source)&&r.after.outcome!=='confirmed').length;
    workflows[id]={...graph,pending};
  }
  const connected=Object.values(workflows).filter(w=>!w.missing.length&&!w.pending).length;
  const totals={...coverage,connected,actions:rows.length,workflows:Object.keys(workflows).length};
  const result={signature:meta.signature,totals,workflows,rows};
  writeFileSync(join(dir,'behavior.json'),JSON.stringify(result,null,2));
  return result;
}
if(process.argv[1]?.endsWith('/actions.mjs')){
 const {totals}=auditActions(process.argv[2]??'test-results/ui-parity');
 console.log(JSON.stringify(totals));
 if(totals.confirmed!==totals.actions||totals.connected!==totals.workflows)process.exitCode=1;
}
