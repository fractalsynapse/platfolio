// Verify the original browser arrival against two independent six-cell captures.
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
assert.equal(git('diff','--name-only','7f568f99d','--',...paths),'');
assert.equal(git('ls-files','--others','--exclude-standard','--',...paths),'');
assert.equal(git('diff','--name-only','1c42d9b18','--','apps/web/src/pages/**/lifecycle.astro',
  'packages/ui/src/views/pages/EnvironmentLifecycleView.astro'),'');
const id='workbench-staging-restored-lifecycle';
assert.equal(read(journey,'selection.json').signature,'af30c0a272625cd87567ad9a684f8466a8f413476695bdd2201229e2612f9c76');
assert.deepEqual(read(prior,'selection.json'),{kind:'matrix',ids:[id],signature:'743a11a33de4390142ebf8a07243fc29de462ea003b5f41a25e69cb870fa82fb'});
assert.deepEqual(read(out,'selection.json'),{kind:'matrix',ids:[id],signature:inputs()});
const expected=read(prior,'screens',id+'.json').results.find((r:{label:string})=>r.label===id+'-1440-light-entry').audit.semantics;
assert.equal(expected,'c3b433c8953c4f382d54c6b5dc55c76ee5d837377ed15bffababbab55d075459');
const moves=[...localMoves].filter(([,move])=>move.destination===id);
assert.equal(moves.length,1);
for (const [key,move] of moves) {
  const [back]=read(journey,'actions',key.split('/')[0]!+'.json');
  assert.deepEqual(back.action,move.previous);
  assert.deepEqual(back.errors,[]);
  assert.equal(back.result.differences,0);
  assert.deepEqual(back.result.destinationAudit.hashes,[expected,expected]);
  for (const side of ['web','design']) {
    assert.deepEqual(back.result[side].requests,[200]);
    assert.equal(back.result[side].path,'/dashboard/teams/product-engineering/apps/workbench/environments/staging/lifecycle');
    assert.ok(back.contracts[side].every((t:string)=>t.startsWith('GET ')));
    assert.ok(back.contracts[side].includes('GET listRestorePoints 200  '));
  }
}
appendNewReferences(prior,out,[id],'Restore Workbench Staging to 0.3.8 with both original restore points and no extra checkpoint.');
