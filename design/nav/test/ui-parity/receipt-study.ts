// Preserve the existing acquisition library. A team with Field Notes 0.2.3
// returns to a different inventory containing both the new and older pins.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {inputs} from './evidence.ts';
import {appendNewReferences} from './new-references.ts';
import {localMoves} from '../../../viewer/catalog/local-migrations.ts';

const [journey,prior,out]=process.argv.slice(2);
assert.ok(journey && prior && out);
assert.equal(new Set([journey,prior,out].map(d=>realpathSync(d))).size,3);
const read=(...file:string[])=>JSON.parse(readFileSync(join(...file),'utf8'));
const git=(...args:string[])=>execFileSync('git',args,{encoding:'utf8'}).trim();
const paths=['apps','packages','integrations','design/fixtures','design/nav/src','pnpm-lock.yaml','design/ui-approved.json','design/ui-components.json'];
assert.equal(git('diff','--name-only','106e1b9af','--',...paths),'');
assert.equal(git('ls-files','--others','--exclude-standard','--',...paths),'');
const id='acquisitions-field-notes-023';
assert.equal(read(journey,'selection.json').signature,'4441b19cc9d81e6166e268084512c35f3c0fd3eb3f25bd592a228285930ecff9');
assert.deepEqual(read(prior,'selection.json'),{kind:'matrix',ids:[id],signature:'aacbe266dfcd2468060e4b714678f7b668ac15ec1b3e7a65614f2ab416be9e3d'});
assert.deepEqual(read(out,'selection.json'),{kind:'matrix',ids:[id],signature:inputs()});
const expected=read(prior,'screens',id+'.json').results.find((r:{label:string})=>r.label===id+'-1440-light-entry').audit.semantics;
assert.equal(expected,'efd7b1dffc30d5b116d74049e76da2250dad2acf07cee9932d05404cb8cd91f1');
const moves=[...localMoves].filter(([,move])=>move.destination===id);
assert.equal(moves.length,5);
for (const [key,move] of moves) {
  const [back]=read(journey,'actions',key.split('/')[0]!+'.json');
  assert.deepEqual(back.action,move.previous);
  assert.deepEqual(back.errors,[]);
  assert.equal(back.result.differences,0);
  assert.deepEqual(back.result.destinationAudit.hashes,[expected,expected]);
  for (const side of ['web','design']) {
    assert.deepEqual(back.result[side].requests,[200]);
    assert.equal(back.result[side].path,'/dashboard/teams/product-engineering/marketplace/acquisitions');
    assert.ok(back.contracts[side].every((t:string)=>t.startsWith('GET ')));
    assert.ok(back.contracts[side].includes('GET listReceipts 200  limit'));
  }
}
appendNewReferences(prior,out,[id],'Keep Field Notes 0.2.3 and 0.2.1 together after reviewing the newer receipt.');
