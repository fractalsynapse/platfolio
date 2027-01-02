import { invokeTool } from '../../fixtures/operations/mcp.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { world } from '../../fixtures/entities/world.ts';
import { dispatch } from '../../fixtures/operations/product.ts';
import { enroll } from '../../fixtures/operations/enrollment.ts';
import { observeGrant, startProvider } from '../../fixtures/operations/providers.ts';
import { tick, transition } from '../../fixtures/operations/lifecycle.ts';
import { createProductClient } from '../src/server/contracts.ts';

const origin='http://127.0.0.1:4328';
const path={teamId:'product-engineering',appId:'product-engineering-workbench',environment:'staging'};
function app(scenario:Parameters<typeof world>[0]) {
  const state=world(scenario,origin);
  const client=createProductClient({baseUrl:origin+'/api/v2',fetch:r=>dispatch(state,r)});
  const read=async (environment:string)=> {
    const {data,error}=await client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}/app-access/grants',
      {params:{path:{...path,environment}}});
    assert.ok(data,JSON.stringify(error));
    return data.items;
  };
  return {state,read,client};
}

test('verified app email and explicit acceptance are separate from team membership',async()=>{
  const {state,read}=app('enroll-invitation');
  const teams=structuredClone(state.teams);
  const initial=await read('staging');
  assert.equal(initial[0]?.status,'pending');
  assert.equal(enroll(state,'accept'),'entry');
  assert.equal(enroll(state,'register'),'verify');
  assert.equal(enroll(state,'verify'),'accept');
  assert.equal((await read('staging'))[0]?.status,'pending');
  assert.equal(enroll(state,'accept'),'projects');
  assert.equal(enroll(state,'accept'),'projects');
  assert.deepEqual((await read('staging')).map(g=>g.status),['active']);
  assert.deepEqual(await read('production'),[]);
  assert.deepEqual(state.teams,teams);
  assert.equal((await app('enroll-invitation').read('staging'))[0]?.status,'pending');
});

test('a verified identity cannot bypass invite-only access and public registration is scoped',async()=>{
  const closed=app('enroll-entry');
  await closed.read('staging');
  assert.equal(enroll(closed.state,'login'),'denied');
  assert.equal(enroll(closed.state,'accept'),'denied');
  assert.deepEqual(await closed.read('staging'),[]);
  const open=app('enroll-registration');
  await open.read('staging');
  assert.equal(enroll(open.state,'verify'),'entry');
  assert.deepEqual(await open.read('staging'),[]);
  assert.equal(enroll(open.state,'register'),'email');
  assert.equal(enroll(open.state,'verify'),'projects');
  assert.deepEqual((await open.read('staging')).map(g=>g.role),['member']);
  assert.deepEqual(await open.read('production'),[]);
});

test('a mismatched or revoked provider scope blocks approval and a verified deployment updates one environment',async()=>{
  const {state,client}=app('provider-import-blocked');
  startProvider(state);
  const approve=()=>client.POST('/plans/{planId}/approvals',{
    params:{path:{planId:state.change!.plan.id},header:{'Idempotency-Key':crypto.randomUUID()}},
    body:{digest:state.change!.plan.digest},
  });
  assert.equal((await approve()).response.status,409);
  startProvider(state,true);
  const github=state.access.byTeam.get(path.teamId)!.find(c=>c.id==='github')!;
  github.status='revoked';
  assert.equal((await approve()).response.status,409);
  startProvider(state,true);
  assert.ok((await approve()).data);
  const change=state.change!;
  const environments=state.deployments.environments.get(change.plan.scope.appId!)!;
  const before=environments.find(e=>e.name==='staging')!.evidence.length;
  transition(change,'queued');
  for (let i=0;i<5;i++) tick(change,change.plan.id);
  assert.equal(change.operation?.state,'succeeded');
  assert.equal(environments.find(e=>e.name==='staging')!.evidence.length,before+1);
  assert.equal(github.evidence?.result,'verified');
});

test('catalog and app reads bind declared MCP arguments to the same scoped records',async()=>{
  const {state}=app('hub');
  const catalogs=await invokeTool(state,'platfolio_list_marketplace_catalogs',{});
  assert.deepEqual((await catalogs.json()).result.items.map((c:{id:string})=>c.id),['platforms','integrations']);
  const listing=await invokeTool(state,'platfolio_read_marketplace_catalog',{catalogId:'platforms',listingId:'field-notes'});
  assert.equal((await listing.json()).result.title,'Field Notes');
  const privateApp=app('spoke').state;
  const tool='platfolio_get_app';
  const request={teamId:path.teamId,appId:path.appId};
  assert.equal((await (await invokeTool(privateApp,tool,request)).json()).result.id,path.appId);
  assert.equal((await invokeTool(privateApp,tool,{...request,teamId:'open-tools'})).status,404);
  assert.equal((await invokeTool(privateApp,'platfolio_list_marketplace_catalogs',{})).status,403);
  assert.equal((await invokeTool(privateApp,'platfolio_get_app',{...request,other:1})).status,400);
  assert.equal(privateApp.toolTraces[0]?.operation,'getApp');
  assert.equal(privateApp.traces[0]?.operation,'getApp');
});

test('only a matching scoped resource advances a pending Railway grant, without approving it',()=>{
  const {state}=app('provider-railway-needed');
  startProvider(state);
  const link=state.access.byTeam.get(path.teamId)!.find(c=>c.id==='railway')!;
  const resource=link.evidence!.reference!;
  assert.equal(observeGrant(state,'server',resource),false);
  assert.equal(observeGrant(state,'railway','other'),false);
  assert.equal(state.providerPhase,undefined);
  assert.equal(observeGrant(state,'railway',resource),true);
  assert.equal(state.providerPhase,'authorize');
  assert.equal(link.status,'pending');
  assert.deepEqual(link.allowedResources,[]);
  assert.equal(observeGrant(state,'railway',resource),true);
  assert.equal(state.providerPhase,'review');
  assert.equal(link.status,'verified');
  assert.deepEqual(link.allowedResources,[resource]);
  assert.equal(observeGrant(state,'railway',resource),false);
  assert.equal(state.change?.approval,undefined);
  assert.equal(state.change?.operation,undefined);
});

test('an observed resource must match a verified operation, owner and grant exactly once',async()=>{
  const {observeResource,providerTask}=await import('../../fixtures/operations/providers.ts');
  for (const task of ['signin','railway','server','oidc'] as const) {
    const state=world(`provider-${task}-verified`,origin);
    startProvider(state);
    const current=providerTask(state)!;
    const owner=state.teams.find(team=>team.id==='product-engineering')!;
    const connection=state.access.byTeam.get(owner.id)!.find(c=>c.id===current.provider)!;
    const plan=structuredClone(state.change!.plan);
    const job=state.change!.operation!;
    assert.equal(observeResource(state,task==='signin'?'railway':'signin'),false);
    owner.role='member';
    assert.equal(observeResource(state,task),false);
    owner.role='owner';
    connection.allowedResources=[];
    assert.equal(observeResource(state,task),false);
    connection.allowedResources=[current.resource];
    assert.equal(observeResource(state,task),true);
    assert.equal(observeResource(state,task),false);
    assert.equal(job.evidence.find(e=>e.source==='application')!.reference,current.proof+' '+current.resource);
    assert.deepEqual(state.change!.plan,plan);
    assert.equal(state.change!.operation,job);
  }
});

test('Workbench mail requires the actual staging policy or a delivered invite for the exact user',async()=>{
  const {workbenchMessage}=await import('../../fixtures/operations/enrollment.ts');
  const closed=app('app-access');
  await closed.read('staging');
  assert.equal(workbenchMessage(closed.state,'registration','').status,409);
  assert.ok(workbenchMessage(closed.state,'denied','').ok);
  assert.equal(enroll(closed.state,'login'),'denied');
  assert.deepEqual(await closed.read('staging'),[]);
  const invite=app('app-invite');
  await invite.read('staging');
  const message=()=>workbenchMessage(invite.state,'invitation','');
  assert.equal(message().status,409);
  const grants=invite.state.appRecords.settings.get(path.appId+'/staging')!.grants;
  const grant={id:'guest-1',address:'guest@studio.example',role:'member',status:'pending',delivery:'sent'} as const;
  grants.push(grant);
  assert.equal(message().status,409);
  grants[0]={...grant,address:'reviewer@example.test'};
  assert.ok(message().ok);
  assert.equal(message().status,409);
  assert.equal(grants[0].status,'pending');
  const open=app('app-public');
  await open.read('staging');
  assert.ok(workbenchMessage(open.state,'registration','').ok);
  assert.deepEqual(await open.read('staging'),[]);
});
