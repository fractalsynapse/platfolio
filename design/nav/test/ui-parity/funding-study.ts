import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {inputs} from './evidence.ts';
import {appendNewReferences} from './new-references.ts';
import {catalog} from '../../../viewer/catalog/index.ts';

const [journey,prior,out]=process.argv.slice(2);
assert.ok(journey && prior && out);
assert.equal(new Set([journey,prior,out].map(d=>realpathSync(d))).size,3);
const read=(...file:string[])=>JSON.parse(readFileSync(join(...file),'utf8'));
assert.equal(execFileSync('git',['diff','--name-only','26c264f93','--','apps','packages','integrations',
  'pnpm-lock.yaml','design/nav/src','design/ui-approved.json','design/ui-components.json'],{encoding:'utf8'}),'');
const signature=inputs();
const ids=['review-one-feedback-credit','review-two-feedback-credits'];
const receipt='priority-credits-feedback-pf-1047-credit-review-team-credits-draft-confirmed-7d001fe5';
for (const dir of [prior,out]) assert.deepEqual(read(dir,'selection.json'),{kind:'matrix',ids,signature});
assert.equal(read(journey,'selection.json').signature,signature);
for (const [index,id] of ids.entries()){
  const n=index+1;
  const origins=Object.entries(catalog.screens).filter(([,s])=>s.actions?.some(a=>a.destination===id));
  assert.deepEqual(origins.map(([,s])=>s.scenario).sort(),n===1?['report-after-send','report-free']:['report-choose']);
  const [approval]=read(journey,'actions',id+'.json');
  assert.deepEqual(approval.errors,[]);
  assert.equal(approval.action.approveCredits,n);
  assert.equal(approval.result.differences,0);
  assert.deepEqual(approval.result.destinationAudit.matches,[receipt]);
  for(const side of ['web','design']){
    assert.equal(approval.result[side].status,'reservation confirmed');
    assert.deepEqual(approval.contracts[side].filter((op:string)=>!op.startsWith('GET ')),
      ['POST approveFeedbackCredit 200 reviewDigest,teamId ']);
  }
  for(const [source,screen] of origins){
    const [edge]=read(journey,'actions',source+'.json');
    assert.deepEqual(edge.errors,[]);
    assert.equal(edge.action.creditRequest,n);
    assert.equal(edge.action.destination,id);
    assert.equal(edge.result.differences,0);
    assert.deepEqual(edge.result.visited,[screen.scenario,'pf-1047',String(n),'pending']);
    for(const side of ['web','design']) {
      assert.deepEqual(edge.result[side].requests,[200]);
      assert.deepEqual(edge.contracts[side].filter((op:string)=>!op.startsWith('GET ') || op.includes('FeedbackCredit')),
        ['GET getFeedbackCreditReview 200  ']);
    }
    for(const dir of [prior,out]){
      const hash:string=read(dir,'screens',id+'.json').results.find((c:{label:string})=>c.label===id+'-1440-light-entry').audit.semantics;
      assert.deepEqual(edge.result.destinationAudit.hashes,[hash,hash]);
      assert.deepEqual(approval.result.destinationAudit.beforeHashes,[hash,hash]);
    }
  }
}
appendNewReferences(prior,out,ids,'PF-1047 credit requests preserve the proposed amount. Only the hub owner approves funding.');
