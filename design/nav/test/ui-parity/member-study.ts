// New role-specific screen. Bind the directly seeded entry to an actual
// acceptance captured before introducing the member scenario.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {inputs} from './evidence.ts';
import {appendNewReferences} from './new-references.ts';

const [journey,prior,out]=process.argv.slice(2);
assert.ok(journey && prior && out);
assert.equal(new Set([journey,prior,out].map(d=>realpathSync(d))).size,3);
const read=(...file:string[])=>JSON.parse(readFileSync(join(...file),'utf8'));
const git=(...args:string[])=>execFileSync('git',args,{encoding:'utf8'}).trim();
const paths=['apps','packages','integrations','pnpm-lock.yaml','design/ui-approved.json','design/ui-components.json'];
assert.equal(git('diff','--name-only','7544cbda5','--',...paths),'');
assert.equal(git('ls-files','--others','--exclude-standard','--',...paths),'');
const id='workbench-production-invited-member';
const source='dashboard-invitations-continue-to-app-55930638';
assert.equal(read(journey,'selection.json').signature,'43b4ae939d8d7ea2fdfb0b109391622cf3cee9ce97920b86f56d4c6311dcc420');
assert.deepEqual(read(prior,'selection.json'),{kind:'matrix',ids:[id],signature:'ce861b5b12a6ded07015bfc8e6cfa91f84eabe74adb65cffb5aeaf2377cf9004'});
assert.deepEqual(read(out,'selection.json'),{kind:'matrix',ids:[id],signature:inputs()});
const [joinTeam]=read(journey,'actions',source+'.json');
assert.equal(joinTeam.action.privateTeam,'accept');
assert.deepEqual(joinTeam.errors,[]);
assert.equal(joinTeam.result.differences,0);
const member=read(prior,'screens',id+'.json').results.find((r:{label:string})=>r.label===id+'-1440-light-entry').audit.semantics;
assert.equal(member,'2ed9b1943ddd6e033c950eae944729e2768ba8ccfebe8c321fdb9e5d787c6224');
assert.deepEqual(joinTeam.result.destinationAudit.hashes,[member,member]);
assert.notEqual(read('design/ui-approved.json').cells[joinTeam.action.destination+'/1440/light'].semantics,member);
for (const side of ['web','design']) {
  const result=joinTeam.result[side];
  assert.deepEqual(result.methods,['POST','GET']);
  assert.deepEqual(result.requests,[303,200]);
  assert.equal(result.path,'/dashboard/teams/fractalsynapse/apps/workbench/environments/production');
  assert.deepEqual(joinTeam.contracts[side].filter((t:string)=>!t.startsWith('GET ')),['POST acceptInvitation 200  ']);
}
appendNewReferences(prior,out,[id],'Explicit acceptance resumes Workbench production as a member. Retain the owner view separately.');
