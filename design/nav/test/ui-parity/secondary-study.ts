// Secondary DNS has the same pending UI as Cloudflare. Audit the whole
// provider history and both independently captured matrices before adding it.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {inputs} from './evidence.ts';
import {appendNewReferences} from './new-references.ts';
import {providerHistory} from './dns-choice.ts';
import type {Choice} from '../../../viewer/catalog/dns.ts';

const [journey,prior,out]=process.argv.slice(2);
assert.ok(journey && prior && out);
assert.equal(new Set([journey,prior,out].map(d=>realpathSync(d))).size,3);
const read=(...file:string[])=>JSON.parse(readFileSync(join(...file),'utf8'));
assert.equal(execFileSync('git',['diff','--name-only','94a0bfdf1','--','apps','packages','integrations',
  'pnpm-lock.yaml','design/nav/src','design/ui-approved.json','design/ui-components.json'],{encoding:'utf8'}),'');
const signature=inputs();
const ids=['secondary-dns-review','secondary-dns-delegation'];
const start='dashboard-teams-workspace-apps-starter-web-environments-staging-domains-provider-switch-39e0b792';
const end='dashboard-teams-workspace-apps-starter-web-environments-staging-domains-provider-switch-verified-4acff8c8';
const baseline=read('design/ui-approved.json').cells;
for (const dir of [prior,out]) assert.deepEqual(read(dir,'selection.json'),{kind:'matrix',ids,signature});
assert.equal(read(journey,'selection.json').signature,signature);
const chain=[start,...ids,end];
const modes:Choice[]=['switch','secondary-review','secondary-delegation'];
for(const [i,mode] of modes.entries()){
  const source=chain[i]!,target=chain[i+1]!;
  const rows=read(journey,'actions',source+'.json');
  assert.equal(rows.length,1);
  const [edge]=rows;
  assert.deepEqual(edge.errors,[]);
  assert.equal(edge.action.destination,target);
  assert.equal(edge.action.dnsChoice,mode);
  assert.deepEqual(edge.result.visited,[source,providerHistory(mode)]);
  assert.equal(edge.result.differences,0);
  for(const side of ['web','design']){
    assert.deepEqual(edge.result[side].requests,[303,200]);
    assert.deepEqual(edge.result[side].methods,['POST','GET']);
    assert.ok(edge.contracts[side].every((op:string)=>op.startsWith('GET ')));
  }
  for(const dir of [prior,out]){
    const hash=(id:string):string=>ids.includes(id)?read(dir,'screens',id+'.json').results
      .find((c:{label:string})=>c.label===id+'-1440-light-entry').audit.semantics:baseline[id+'/1440/light'].semantics;
    assert.deepEqual(edge.result.destinationAudit.beforeHashes,[hash(source),hash(source)]);
    assert.deepEqual(edge.result.destinationAudit.hashes,[hash(target),hash(target)]);
  }
}
appendNewReferences(prior,out,ids,'Review Secondary DNS and retain pending delegation until a distinct provider observation.');
