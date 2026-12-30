import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { world } from '../../fixtures/entities/world.ts';
import { applyStagingRedeploy, invokeTool } from '../../fixtures/operations/mcp.ts';
import { progressObservation, tick } from '../../fixtures/operations/lifecycle.ts';
import { dispatch } from '../../fixtures/operations/product.ts';
import { decisions, decisionScenarios, gatewayDecision } from '../../fixtures/scenarios/decisions.ts';
import { createProductClient } from '../src/server/contracts.ts';

function example(key:keyof typeof decisionScenarios) {
  const base = 'http://127.0.0.1:4328';
  const state = world(key,base);
  const client = createProductClient({baseUrl:base+'/api/v2',fetch:req=>dispatch(state,req)});
  const change = state.change!;
  const {id:planId,digest} = change.plan;
  const params = {path:{planId},header:{'Idempotency-Key':crypto.randomUUID()}};
  const approve = () => client.POST('/plans/{planId}/approvals',{params,body:{digest}});
  return {state,client,change,approve,digest,params,planId};
}

test('each indexed review and operation resolves through the product contract and respects membership', async () => {
  for (const key of Object.keys(decisionScenarios) as (keyof typeof decisionScenarios)[]) {
    const {client,state,change,approve,params,digest,planId} = example(key);
    const plan = await client.GET('/plans/{planId}',{params:{path:{planId}}});
    const seed=change.decision!;
    const record='record' in seed ? seed.record : decisions[seed.id];
    const projected=!gatewayDecision(key) && !(change.plan.action==='redeploy' && change.plan.expected);
    const decision={
      subject:change.summary?record.submit:'Review change',
      intent:record.submit,target:change.summary??record.target,approved:Boolean(change.approval),
      ...('back' in seed && {returnPath:seed.back}),
      ...(seed.id.startsWith('mcp-') && {requester:'Deployment assistant · GR-061'}),
      ...(!change.summary && ['ready','entered','confirm','approved'].includes(seed.phase) && seed.note && {instruction:seed.note}),
      ...(change.operation && {operationId:change.operation.id}),
    };
    assert.deepEqual(plan.data,{...change.plan,...(projected && {decision})},key);
    if (change.operation) {
      const job = await client.GET('/operations/{operationId}',{params:{path:{operationId:planId}}});
      assert.deepEqual(job.data,{...change.operation,
        ...(projected && {decisionSubject:change.summary??record.target})},key);
    } else if (change.plan.blockers.length || change.decision?.phase==='member') {
      assert.equal((await approve()).response.status,change.plan.blockers.length?409:403,key);
      assert.equal(change.approval,undefined);
    } else {
      const approval = await approve();
      assert.ok(approval.data,key);
      const body = {digest,approvalId:approval.data.id};
      const applied = await client.POST('/plans/{planId}/applications',{params,body});
      assert.equal(applied.data?.state,'queued',key);
      const mismatch = await client.POST('/plans/{planId}/applications',{params,body:{...body,approvalId:'another'}});
      assert.equal(mismatch.response.status,409);
    }
    assert.deepEqual(state.traces.filter(row=>row.issue),[],key);
  }
});

test('only a human can unlock the reviewed agent action and a readiness retry keeps its identity', async () => {
  const {state,approve,digest,planId,change} = example('review-mcp-redeploy-studio-web-staging');
  const apply = (approvalId:string) => invokeTool(state,'platfolio_apply_approved_change',{
    planId,requestKey:crypto.randomUUID(),input:{approvalId,digest},
  });
  assert.equal((await apply('unapproved')).status,403);
  assert.equal(change.operation,undefined);
  const approval = await approve();
  assert.equal((await apply(approval.data!.id)).status,202);
  assert.equal(state.change?.operation?.state,'queued');
  const blocked = example('job-mcp-redeploy-studio-web-staging-blocked');
  const operationId = blocked.change.operation!.id;
  const retry = await invokeTool(blocked.state,'platfolio_retry_operation',{operationId,requestKey:crypto.randomUUID()});
  assert.equal(retry.status,202);
  assert.equal(blocked.change.operation?.state,'verifying');
  tick(blocked.change,operationId);
  assert.equal(blocked.change.operation?.id,operationId);
  assert.equal(blocked.change.operation?.state,'succeeded');
});

test('GR-061 consumes one matching human approval for Studio Web staging only',async()=>{
  const {state,change,approve}=example('review-mcp-redeploy-studio-web-staging');
  assert.equal((await applyStagingRedeploy(state)).status,409);
  const receipt=await approve();
  assert.equal(receipt.response.status,200);
  const {plan}=change;
  plan.scope.environment='production';
  assert.equal((await applyStagingRedeploy(state)).status,409);
  plan.scope.environment='staging';
  const digest=plan.digest;
  plan.digest='sha256:'+'f'.repeat(64);
  assert.equal((await applyStagingRedeploy(state)).status,409);
  plan.digest=digest;
  assert.equal(change.operation,undefined);
  assert.equal(state.toolTraces.length,0);
  assert.equal((await applyStagingRedeploy(state)).status,202);
  assert.equal((await applyStagingRedeploy(state)).status,409);
  assert.equal(state.toolTraces.length,1);
  assert.equal(state.toolTraces[0]?.handoff,receipt.data?.id);
  assert.equal(state.traces.filter(row=>row.operation==='applyPlan').length,1);
});

test('delegated probe failures need an approved in-flight redeploy and stay failed across reads',()=>{
  const {change,planId}=example('job-mcp-redeploy-studio-web-staging');
  assert.equal(progressObservation(change,'readiness-timeout'),false);
  tick(change,planId);
  const approval=change.approval!;
  const digest=approval.digest;
  approval.digest='invalid';
  assert.equal(progressObservation(change,'readiness-timeout'),false);
  tick(change,planId);
  assert.equal(change.operation?.state,'verifying');
  approval.digest=digest;
  assert.equal(progressObservation(change,'readiness-timeout'),true);
  assert.equal(progressObservation(change,'readiness-timeout'),false);
  tick(change,planId);
  assert.equal(change.operation?.state,'failed');
  const failed=structuredClone(change.operation);
  tick(change,planId);
  assert.deepEqual(change.operation,failed);
  assert.equal(change.approval,approval);
});
