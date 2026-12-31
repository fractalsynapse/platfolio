import {teamScopeMoves,uploadSettings} from '../../../viewer/catalog/team-scope-migrations.ts';
import {launchMoves} from '../../../viewer/catalog/launch-migrations.ts';
// Verify the original browser arrival against two independent six-cell captures.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {inputs} from './evidence.ts';
import {appendNewReferences} from './new-references.ts';


import {historyMoves} from '../../../viewer/catalog/history-migrations.ts';
const [journey,prior,out]=process.argv.slice(2);
assert.ok(journey && prior && out);
assert.equal(new Set([journey,prior,out].map(d=>realpathSync(d))).size,3);
const read=(...file:string[])=>JSON.parse(readFileSync(join(...file),'utf8'));
const git=(...args:string[])=>execFileSync('git',args,{encoding:'utf8'}).trim();
const ids:string[]=read(out,'selection.json').ids;
const commerce=['fractal-development-november-refund','fractal-development-january-unpaid',
  'fractal-saved-release-draft','fractal-saved-service-draft'];
const hosting=['workbench-hosting-from-file','workbench-hosting-from-repository'];
const scoped=['studio-marketplace-approved','northstar-domain-proposal','restore-comparison-delivered'];
const recovery=['missing-image-hosting','field-rollback-lifecycle','failed-upload-operation','failed-upload-settings','worker-rollback-lifecycle'];
const pending=ids[0]==='fractal-pending-renewal';
if(pending) assert.deepEqual(ids,['fractal-pending-renewal']);
else if(ids.length===5) assert.deepEqual(ids,recovery);
else if(ids.length===3) assert.deepEqual(ids,scoped);
else if (ids.length!==1) assert.deepEqual(ids,ids.length===2?hosting:commerce);
const study=pending?{
  base:'7425fe3b0',reason:'Preserve pending payment on the Fractal Synapse 50-credit review without entering Harbor Studio checkout.',
}:ids.length===5?{
  base:'76981bc96',reason:'Follow the two failed upload links, blocked rollback Lifecycle links and missing-image hosting return without claiming a retry or verification.',
}:ids.length===3?{
  base:'1ad9cd9c4',reason:'Preserve the approved Studio Sandbox pairing, Northstar account balance and Delivered archive filter.',
}:ids.length===hosting.length?{
  base:'af373f5cc',reason:'Keep the inspected Workbench source when configuring staging from an upload or repository.',
}:ids.length===commerce.length?{
  base:'69ae3489f',reason:'Retain November refunded and January unpaid credit periods. Keep both active offers after a release or service draft is saved.',
}:new Map([
  ['support-worker-reconnected',{base:'408394f35',reason:'Reconnect through explicit account consent and retain the expired authorization observation after the worker is ready.'}],
  ['studio-sandbox-previous-review',{base:'46f0c700d',reason:'Review the actual 0.1.2 target from installed 0.1.3 and leave without approval.'}],
  ['fractal-first-integration-submit',{base:'bb5906158',reason:'Opening the first submission retains the empty publisher history in both applications.'}],
  ['starter-web-production-add-domain',{base:'8611e253c',reason:'The add-domain link retains Starter Web production and its verified DNS records.'}],
]).get(ids[0]!);
assert.ok(study);
assert.equal(git('diff','--name-only',study.base,'--','apps','packages','integrations',
  'pnpm-lock.yaml','design/nav/src','design/ui-approved.json','design/ui-components.json'),'');
const signature=inputs();
assert.equal(read(journey,'selection.json').signature,signature);
for (const dir of [prior,out]) assert.deepEqual(read(dir,'selection.json'),{kind:'matrix',ids,signature});
for (const id of ids) {
  const settings=id===uploadSettings.destination;
  const moves=[...historyMoves,...launchMoves,...teamScopeMoves].filter(([key,m])=>settings?key===uploadSettings.source+'/Review operation':m.destination===id);
  assert.equal(moves.length,1);
  const [key,move]=moves[0]!;
  const rows=read(journey,'actions',key.split('/')[0]+'.json');
  const recoveryLink=recovery.includes(id);
  const scheduled=id==='fractal-pending-renewal';
  const label=scheduled?'Review renewal':settings?uploadSettings.label:recoveryLink?key.split('/')[1]:move.previous.label;
  const matching=Object.keys(rows).filter(index=>rows[index].action.label===label);
  assert.equal(matching.length,1);
  const edge=rows[matching[0]!];
  assert.equal(edge.action.label,label);
  if (id==='support-worker-reconnected') {
    assert.equal(edge.action.supportConsent,'reconnect');
    for (const side of ['web','design']) {
      assert.equal(edge.result[side].consent,'reconnect');
      assert.deepEqual(edge.result[side].requests,[303,200,200]);
      assert.deepEqual(edge.contracts[side].filter((op:string)=>!op.startsWith('GET ')),
        ['POST authorizeSupportAgent 200 continuation ']);
    }
  }
  if (scheduled) {
    assert.equal(move.previous.label,'Continue to Stripe');
    assert.equal(edge.action.scheduledReview,'plan');
    for (const side of ['web','design']) {
      assert.deepEqual(edge.result[side].requests,[303,200]);
      assert.deepEqual(edge.contracts[side].filter((op:string)=>!op.startsWith('GET ')),
        ['POST planSubscription 201 action,effectiveAt,expectedPrice,expectedRevision,offerId,offerRevision,paidCreditQuantity ']);
    }
  }
  if (recoveryLink) {
    assert.deepEqual(edge.action.control,{role:'link',name:label,...(settings?{navigation:'Environment navigation'}:{})});
    assert.equal(edge.action.recoveryLink,true);
    for (const side of ['web','design']) {
      assert.deepEqual(edge.result[side].requests,[200]);
      assert.ok(edge.contracts[side].every((op:string)=>op.startsWith('GET ')));
    }
  }
  assert.deepEqual(edge.errors,[]);
  assert.equal(edge.action.destination,id);
  assert.equal(edge.action.previousDestination,settings?undefined:move.previous.destination);
  assert.equal(edge.result.differences,0);
  for(const dir of [prior,out]){
    const row=read(dir,'screens',id+'.json');
    const cell=row.results.find((c:{label:string})=>c.label===id+'-1440-light-entry');
    assert.deepEqual(edge.result.destinationAudit.hashes,[cell.audit.semantics,cell.audit.semantics]);
  }
}
appendNewReferences(prior,out,ids,study.reason);
