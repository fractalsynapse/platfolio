// Verify the original browser arrival against two independent six-cell captures.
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
const paths=['apps','packages','integrations','design/fixtures','design/nav/src','pnpm-lock.yaml','design/ui-approved.json','design/ui-components.json'];
assert.equal(git('diff','--name-only','0801f21991af9af6dc0060bb65870138ae82e07b','--',...paths),'');
assert.equal(git('diff','--name-only','1c42d9b18','--',':(literal)apps/web/src/pages/dashboard/teams/[teamSlug]/index.astro'),'');
const id='studio-sandbox-removed-team-overview';
const job='dashboard-operations-remove-studio-sandbox-verified-f5dd5e3b';
assert.deepEqual(read(journey,'selection.json'),{kind:'actions',ids:[job],signature:'f5b288f19bd667884c842f2ccfc3c3f3db08127d7834c33c4ba95e64507b57c8'});
assert.deepEqual(read(prior,'selection.json'),{kind:'matrix',ids:[id],signature:'0d2f236086eb13eee19acfcc4e09e8db6ae6dc665b5e5b6cf42433d1e69a79ee'});
assert.deepEqual(read(out,'selection.json'),{kind:'matrix',ids:[id],signature:inputs()});
const expected='eee2ff09e900e9b6b844b226f7dbdcbe82ae761b5199ddfa9c43fef9cf3b34b2';
const [,arrival]=read(journey,'actions',job+'.json');
assert.deepEqual(arrival.errors,[]);
assert.deepEqual(arrival.action.control,{role:'link',name:'Back to team overview',region:'content'});
assert.equal(arrival.action.destination,'dashboard-teams-fractalsynapse-workspace-retired-9a00d2cb');
assert.equal(arrival.result.differences,0);
assert.deepEqual(arrival.result.destinationAudit.matches,[]);
assert.deepEqual(arrival.result.destinationAudit.hashes,[expected,expected]);
for (const side of ['web','design']) {
  assert.deepEqual(arrival.result[side].requests,[200]);
  assert.equal(arrival.result[side].path,'/dashboard/teams/fractalsynapse');
  const trace:string[]=arrival.contracts[side];
  assert.ok(trace.every(t=>t.startsWith('GET ')));
  assert.ok(trace.includes('GET getMail 403  '));
  assert.ok(trace.includes('GET listSpokes 200  '));
}
for (const dir of [prior,out]) {
  const cell=read(dir,'screens',id+'.json').results.find((r:{label:string})=>r.label===id+'-1440-light-entry');
  assert.equal(cell.audit.semantics,expected);
}
appendNewReferences(prior,out,[id],'Team owner returns from verified Studio Sandbox removal with no administration grant.');
