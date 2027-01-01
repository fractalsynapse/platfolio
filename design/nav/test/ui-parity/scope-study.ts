// Compare the independently reached operational records to two complete entry matrices.
// The historical source and every existing reference must remain unchanged.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {inputs} from './evidence.ts';
import {appendNewReferences} from './new-references.ts';
import {scopeMoves} from '../../../viewer/catalog/scope-migrations.ts';
import {catalog} from '../../../viewer/catalog/index.ts';

const [journey,prior,out]=process.argv.slice(2);
assert.ok(journey && prior && out);
assert.equal(new Set([journey,prior,out].map(d=>realpathSync(d))).size,3);
const read=(...file:string[])=>JSON.parse(readFileSync(join(...file),'utf8'));
const git=(...args:string[])=>execFileSync('git',args,{encoding:'utf8'}).trim();
assert.equal(git('diff','--name-only','7f803d6a8','--','apps','packages','integrations','pnpm-lock.yaml',
  'design/nav/src','design/fixtures','design/ui-approved.json','design/ui-components.json'),'');
const signature=inputs();
const ids=['workbench-team-restore-points','studio-sandbox-installation','studio-sandbox-new-pin','studio-sandbox-verifying'];
for(const dir of [prior,out]) assert.deepEqual(read(dir,'selection.json'),{kind:'matrix',ids,signature});
assert.equal(read(journey,'selection.json').signature,signature);
assert.equal(read(journey,'selection.json').kind,'actions');
assert.equal(scopeMoves.size,5);
for (const id of ids) {
  const moves=[...scopeMoves].filter(([,m])=>m.destination===id);
  assert.equal(moves.length,id==='studio-sandbox-installation'?2:1);
  for(const [key,move] of moves) {
    const source=key.split('/')[0]!;
    const rows=read(journey,'actions',source+'.json');
    assert.equal(rows.length,1);
    const edge=rows[0];
    assert.deepEqual(edge.action,{...move.previous,destination:id,previousDestination:move.previous.destination});
    assert.deepEqual(edge.errors,[]);
    assert.equal(edge.result.differences,0);
    for(const side of ['web','design']) {
      assert.equal(edge.result[side].path,catalog.screens[id]!.url);
      assert.deepEqual(edge.result[side].requests,[200]);
      assert.ok(edge.contracts[side].every((line:string)=>line.startsWith('GET ')));
    }
    for(const dir of [prior,out]) {
      const row=read(dir,'screens',id+'.json');
      const cell=row.results.find((c:{label:string})=>c.label===id+'-1440-light-entry');
      assert.deepEqual(edge.result.destinationAudit.hashes,[cell.audit.semantics,cell.audit.semantics],source);
    }
  }
}
appendNewReferences(prior,out,ids,'Keep team backup access, installed and updated Railway pins, and uncertain verification distinct from hub administration or completed first sign-in.');
