import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {inputs} from './ui-parity/evidence.ts';
import {appendNewReferences} from './ui-parity/new-references.ts';
import {catalog} from '../../viewer/catalog/index.ts';

const [journey,prior,out]=process.argv.slice(2);
assert.ok(journey && prior && out);
assert.equal(new Set([journey,prior,out].map(d=>realpathSync(d))).size,3);
const read=(...file:string[])=>JSON.parse(readFileSync(join(...file),'utf8'));
assert.equal(execFileSync('git',['diff','--name-only','784916df5','--','apps','packages','integrations',
  'pnpm-lock.yaml','design/nav/src/pages','design/ui-approved.json','design/ui-components.json'],{encoding:'utf8'}),'');
const signature=inputs();
const ids=['review-paid-feedback-credits'];
const receipt='priority-credits-feedback-pf-1047-credit-review-team-credits-draft-confirmed-7d001fe5';
for (const dir of [prior,out]) assert.deepEqual(read(dir,'selection.json'),{kind:'matrix',ids,signature});
assert.equal(read(journey,'selection.json').signature,signature);
for (const id of ids){
  const n=3;
  const origins=Object.entries(catalog.screens).filter(([,s])=>s.actions?.some(a=>a.destination===id));
  assert.deepEqual(origins.map(([,s])=>s.scenario).sort(),['report-clarification']);
  const [approval]=read(journey,'actions',id+'.json');
  assert.deepEqual(approval.errors,[]);
  assert.equal(approval.action.destination,receipt);
  assert.equal(approval.action.label,'Reserve from Fractal Synapse');
  assert.equal(approval.result.differences,0);
  assert.deepEqual(approval.result.destinationAudit.matches,[receipt]);
  for(const side of ['web','design']){
    assert.equal(approval.result[side].status,'reservation confirmed');
    assert.deepEqual(approval.contracts[side].filter((op:string)=>!op.startsWith('GET ')),
      ['POST approveFeedbackCredit 200 reviewDigest,teamId ']);
  }
  for(const [source,screen] of origins){
    const requests=read(journey,'actions',source+'.json');
    const matches=requests.filter((e:{action:{destination:string}})=>e.action.destination===id);
    assert.equal(matches.length,1);
    const [edge]=matches;
    assert.equal(edge.action.paidInvoice,true);
    assert.deepEqual(edge.errors,[]);
    assert.equal(edge.action.creditRequest,n);
    assert.equal(edge.action.destination,id);
    assert.equal(edge.result.differences,0);
    assert.deepEqual(edge.result.visited,[screen.scenario,'pf-1047',String(n),'paid:50']);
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
appendNewReferences(prior,out,ids,'PF-1047 paid funding. The team allocated 100 free credits before requesting three of its 50 paid credits. Only the hub owner confirms.');
