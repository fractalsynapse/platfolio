// Verify the original browser arrival against two independent six-cell captures.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {inputs} from './evidence.ts';
import {appendNewReferences} from './new-references.ts';


import {subscriptionMoves,subscriptionScreens} from '../../../viewer/catalog/subscription-migrations.ts';
const [journey,prior,out]=process.argv.slice(2);
assert.ok(journey && prior && out);
assert.equal(new Set([journey,prior,out].map(d=>realpathSync(d))).size,3);
const read=(...file:string[])=>JSON.parse(readFileSync(join(...file),'utf8'));
const git=(...args:string[])=>execFileSync('git',args,{encoding:'utf8'}).trim();
const ids=[...subscriptionScreens];
assert.equal(git('diff','--name-only','c97fe7425','--','apps','packages','integrations',
  'pnpm-lock.yaml','design/nav/src','design/ui-approved.json','design/ui-components.json'),'');
assert.equal(read(journey,'selection.json').signature,'113b4ed821ea861942ccefaf3b69fff5b758955ab6510c9ca0df5c5da939d428');
const signature=inputs();
for (const dir of [prior,out]) assert.deepEqual(read(dir,'selection.json'),{kind:'matrix',ids,signature});
for (const id of ids) {
  const moves=[...subscriptionMoves].filter(([,m])=>m.destination===id);
  assert.equal(moves.length,1);
  const [key,move]=moves[0]!;
  const [edge]=read(journey,'actions',key.split('/')[0]+'.json');
  assert.deepEqual(edge.errors,[]);
  assert.equal(edge.action.destination,id);
  assert.equal(edge.action.previousDestination,move.previous.destination);
  assert.equal(edge.result.differences,0);
  for(const dir of [prior,out]){
    const row=read(dir,'screens',id+'.json');
    const cell=row.results.find((c:{label:string})=>c.label===id+'-1440-light-entry');
    assert.deepEqual(edge.result.destinationAudit.hashes,[cell.audit.semantics,cell.audit.semantics]);
  }
}
appendNewReferences(prior,out,ids,'Keep the monthly quote in Fractal Synapse and the ending subscription review in Harbor Studio. Both browser arrivals match their new screens.');
