import { tick } from '../../fixtures/operations/lifecycle.ts';
import { invokeTool } from '../../fixtures/operations/mcp.ts';
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { world } from '../../fixtures/entities/world.ts';
import { dispatch } from '../../fixtures/operations/product.ts';
import { createProductClient } from '../src/server/contracts.ts';

const origin = 'http://127.0.0.1:4328';
const params = { header: { 'Idempotency-Key': '12345678-1234-4234-8234-123456789abc' } };
function fixture(scenario: Parameters<typeof world>[0]) {
  const state = world(scenario, origin);
  return { state, client: createProductClient({ baseUrl: origin + '/api/v2', fetch: r => dispatch(state, r) }) };
}
test('creation updates only this directory, replays idempotently and rejects a conflicting address', async () => {
  const { client, state } = fixture('newcomer');
  const body = { displayName: 'Ink Lab', slug: 'ink-lab' };
  for (let i=0; i<2; i++) {
    const response = await client.POST('/teams', {params, body});
    assert.equal(response.data?.role, 'owner', JSON.stringify(state.traces));
  }
  assert.equal((await client.GET('/teams')).data?.items.length, 1);
  assert.equal((await fixture('newcomer').client.GET('/teams')).data?.items.length, 0);
  const conflict = await client.POST('/teams', { params: {header:{'Idempotency-Key':crypto.randomUUID()}}, body });
  assert.equal(conflict.response.status,409);
});
test('invitation grants only after acceptance and expired invitations cannot grant membership', async () => {
  for (const scenario of ['expired','continue-to-app'] as const) {
    const {client,state}=fixture(scenario);
    const team = () => client.GET('/team-addresses/{teamSlug}',{params:{path:{teamSlug:'fractalsynapse'}}});
    assert.equal((await team()).response.status,404);
    const accepted = await client.POST('/account/invitations/{invitationId}/acceptance', {params:{...params,path:{invitationId:'welcome'}}});
    assert.equal(accepted.response.status, scenario==='expired'?409:200, JSON.stringify(state.traces));
    assert.equal((await team()).data?.role, scenario==='expired'?undefined:'member');
  }
});
test('unknown operations have a local diagnostic', async () => {
  const {state}=fixture('member');
  assert.equal((await dispatch(state,new Request(origin+'/api/v2/unknown'))).status,501);
  assert.match(state.traces[0]!.issue!,/Unknown fixture/);
});

test('the three team tools use the same records and enforce scope and typed parameters', async () => {
  const {state,client}=fixture('hub');
  const body={displayName:'Ink Lab',slug:'ink-lab'};
  await client.POST('/teams',{params,body});
  const tool = (name:string, input:Record<string,unknown>) => invokeTool(state,'platfolio_'+name,input);
  const created = await tool('get_team',{teamId:'ink-lab'});
  assert.equal((await created.json()).result?.displayName,'Ink Lab');
  assert.equal((await tool('list_teams',{limit:1})).status,200);
  assert.equal((await tool('list_spokes',{teamId:'fractalsynapse'})).status,200);
  assert.equal((await tool('get_team',{teamId:'open-tools'})).status,404);
  assert.equal((await tool('list_teams',{limit:0})).status,400);
  assert.equal((await tool('create_team',{})).status,501);
  assert.equal(state.toolTraces.length,6);
});
test('members cannot edit a team and stale revisions do not overwrite settings', async()=>{
  for (const scenario of ['member','hub'] as const) {
    const {state,client}=fixture(scenario);
    const settings = {displayName:'Edited',profile:{displayName:'Edited',handle:'fractalsynapse',public:true}};
    const write = await client.PUT('/teams/{teamId}',{params:{path:{teamId:'fractalsynapse'},header:{
      ...params.header,'If-Match':'"stale"',
    }},body:settings});
    assert.equal(write.response.status,scenario==='member'?403:412,JSON.stringify(state.traces));
    assert.equal(state.directory[0]?.displayName,'Fractal Synapse');
  }
});
test('approval binds the plan, queued promotion can be cancelled, and read tools see that same operation', async()=>{
  const {state,client}=fixture('promotion');
  const {id:planId,digest}=state.change!.plan;
  const path = {planId};
  const approval = {params:{...params,path},body:{digest}};
  const apply = (approvalId:string) => client.POST('/plans/{planId}/applications',{params:approval.params,body:{digest,approvalId}});
  assert.equal((await apply('unknown')).response.status,403,JSON.stringify(state.traces));
  const approved=await client.POST('/plans/{planId}/approvals',approval);
  assert.ok(approved.data,JSON.stringify(state.traces));
  const {data}=await apply(approved.data.id);
  assert.equal(data?.state,'queued',JSON.stringify(state.traces));
  const operationId=data!.id;
  const cancelled=await client.POST('/operations/{operationId}/cancellation',{params:{...params,path:{operationId}}});
  assert.equal(cancelled.data?.state,'cancelled',JSON.stringify(state.traces));
  const read = await invokeTool(state,'platfolio_get_operation',{operationId});
  assert.equal((await read.json()).result.state,'cancelled');
  const review = await invokeTool(state,'platfolio_get_plan',{planId});
  assert.equal((await review.json()).result.digest,digest);
  assert.equal(state.change!.environment.applied?.releaseId,'field-notes-0.2.1');
});
test('blocked plans cannot be approved and a failed sign-in check resumes the same operation', async()=>{
  const blocked=fixture('promotion-stale');
  const {id:planId,digest}=blocked.state.change!.plan;
  const denied=await blocked.client.POST('/plans/{planId}/approvals',{params:{...params,path:{planId}},body:{digest}});
  assert.equal(denied.response.status,409,JSON.stringify(blocked.state.traces));
  const {state,client}=fixture('resume-sign-in');
  const operationId = state.change!.operation!.id;
  const result=await client.POST('/operations/{operationId}/retries',{params:{...params,path:{operationId}}});
  assert.equal(result.data?.state,'verifying',JSON.stringify(state.traces));
  assert.equal(result.data?.id,operationId);
  tick(state.change,operationId);
  assert.equal(state.change!.environment.state,'healthy');
  const read=await client.GET('/operations/{operationId}',{params:{path:{operationId}}});
  assert.equal(read.data?.state,'succeeded',JSON.stringify(state.traces));
});
