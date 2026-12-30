import { publicationEvent } from "../../fixtures/operations/publication-event.ts";
import { startApps } from '../../fixtures/operations/apps.ts';
import { progressObservation, tick } from '../../fixtures/operations/lifecycle.ts';
import { invokeTool } from '../../fixtures/operations/mcp.ts';
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { notifyRelease, world, observeFieldNotes, revokeMembership } from '../../fixtures/entities/world.ts';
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

test('team filters, environment history and MCP share scoped evidence before and after approval', async()=>{
  const {client,state}=fixture('spoke');
  const teamId='product-engineering';
  const environment='staging';
  const path={teamId,appId:teamId+'-studio-web',environment};
  const attention = async()=>client.GET('/teams/{teamId}/deployments',{
    params:{path:{teamId},query:{environment,state:'needs_attention'}},
  });
  const list = async()=>invokeTool(state,'platfolio_list_deployments',{...path,limit:1});
  const results = await attention();
  assert.deepEqual(results.data?.items.map(row=>row.id),['redeploy-studio-web-staging','example-build'],JSON.stringify(state.traces));
  const initial = (await (await list()).json()).result;
  assert.equal(initial.items[0].review.status,'awaiting_approval');
  assert.ok(initial.nextCursor);
  const second = await client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments',
    {params:{path,query:{cursor:initial.nextCursor,limit:1}}});
  assert.equal(second.data?.items[0]?.state,'succeeded');
  const mismatch = await client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments/{deploymentId}',
    {params:{path:{...path,deploymentId:'example-build'}}});
  assert.equal(mismatch.response.status,404);
  const {id:planId,digest}=state.change!.plan;
  const approval = await client.POST('/plans/{planId}/approvals',{params:{...params,path:{planId}},body:{digest}});
  const applied = await client.POST('/plans/{planId}/applications',{
    params:{...params,path:{planId}},body:{digest,approvalId:approval.data!.id}});
  assert.equal(applied.data?.state,'queued');
  for (let i=0;i<3;i++) tick(state.change,planId);
  assert.equal((await (await list()).json()).result.items[0].state,'succeeded');
  assert.deepEqual((await attention()).data?.items.map(row=>row.id),['example-build']);
  assert.equal((await invokeTool(state,'platfolio_list_deployments',{...path,teamId:'design-studio'})).status,404);
});

test('failed upload and verified retry both leave the previous deployment running until apply', async()=>{
  const path={teamId:'product-engineering',appId:'product-engineering-studio-web',environment:'staging'};
  for (const scenario of ['upload-failed','upload-retried','source-applied'] as const) {
    const {client,state}=fixture(scenario);
    const env=await client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}',{params:{path}});
    assert.equal(env.data?.applied?.sourceCommit,scenario==='source-applied'?'9c1f4c2':'88db17a',JSON.stringify(state.traces));
    const build=await client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments/{deploymentId}',
      {params:{path:{...path,deploymentId:'build-9c1f4c2'}}});
    assert.equal(build.data?.state,'failed');
    assert.equal(build.data?.desired?.images,undefined);
    assert.equal(build.data?.evidence.find(e=>e.source==='registry')?.result,'failed');
  }
});

test('activity uses the same approved operation and exposes only the requested team and category', async()=>{
  const {state,client}=fixture('redeploy-verified');
  const teamId='product-engineering';
  const tool = (type:string)=>invokeTool(state,'platfolio_list_activity',{teamId,type});
  const approvals = await (await tool('approval')).json();
  assert.equal(approvals.result.items.length,1);
  const [approval] = approvals.result.items;
  assert.equal(approval.actor,state.session.subjectId);
  assert.equal(approval.target.appId,state.change!.plan.scope.appId);
  const read = await client.GET('/teams/{teamId}/activity',{params:{path:{teamId},query:{type:'deployment'}}});
  assert.ok(read.data?.items.every(event=>event.type.startsWith('deployment_') && event.target.teamId===teamId));
  const [verified] = read.data!.items;
  assert.equal(verified!.summary,'Redeploy verified');
  assert.ok(verified!.link!.href.endsWith('/deployments/'+state.change!.operation!.id));
  const unavailable = await invokeTool(state,'platfolio_list_activity',{teamId:'open-tools'});
  assert.equal(unavailable.status,404);
});

test('account settings enforce verification, preserve linked recipients and reject stale edits', async () => {
  const {client,state} = fixture('spoke');
  const choose = (emailId:string) => client.POST('/account/emails/{emailId}/primary',{params:{...params,path:{emailId}}});
  assert.equal((await choose('alerts')).response.status,422);
  assert.equal((await choose('work')).data?.primary,true);
  assert.equal(state.session.verifiedPrimaryEmail,'adrian@work.example');
  assert.equal((await client.DELETE('/account/emails/{emailId}',{params:{...params,path:{emailId:'work'}}})).response.status,409);
  const settings = await client.GET('/account/notification-preferences');
  const revision = settings.response.headers.get('etag')!;
  const update = (key:string) => client.PUT('/account/notification-preferences',{body:{email:false},
    params:{header:{'If-Match':revision,'Idempotency-Key':key}}});
  assert.equal((await update(crypto.randomUUID())).data?.email,false);
  assert.equal((await update(crypto.randomUUID())).response.status,412);
  const rules = await client.GET('/account/notification-rules');
  assert.equal(rules.data?.items.length,3);
  assert.ok(rules.data?.items.every(rule=>rule.emailStatus==='disabled'));
  assert.equal((await fixture('hub').client.GET('/account/notification-preferences')).data?.email,true);
  assert.equal((await fixture('relay-unavailable').client.POST('/account/password-reset',{params})).response.status,503);
  assert.equal((await fixture('unverified').client.POST('/account/password-reset',{params})).response.status,422);
});

test('only the scoped owner can request a checkpoint and pending points cannot be restored', async () => {
  const {client,state} = fixture('recovery');
  const path={teamId:'product-engineering',appId:'product-engineering-workbench',environment:'staging'};
  const request = () => client.POST('/teams/{teamId}/apps/{appId}/environments/{environment}/restore-points',
    {params:{path,...params},body:{dataScopes:[]}});
  const owner=state.teams.find(t=>t.id===path.teamId)!;
  owner.role='member';
  assert.equal((await request()).response.status,403);
  owner.role='owner';
  const pending=await request();
  assert.equal(pending.data?.state,'verifying');
  const id=pending.data!.id;
  assert.equal(state.backups.points[0]?.id,id);
  const pin=state.backups.points[0]!.pin!;
  const plan=await client.POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans',{
    params:{path,...params},body:{action:'restore',restorePointId:id,expectedAppliedDigest:pin.digest},
  });
  assert.equal(plan.response.status,404);
  assert.equal(state.backups.points[0]?.status,'pending');
  assert.equal(id,'checkpoint-workbench-staging');
  const second=await client.POST('/teams/{teamId}/apps/{appId}/environments/{environment}/restore-points',
    {params:{path,header:{'Idempotency-Key':crypto.randomUUID()}},body:{dataScopes:[]}});
  assert.equal(second.data?.state,'verifying');
  assert.notEqual(second.data?.id,id);
  const {advanceCheckpoint}=await import('../../fixtures/operations/recovery.ts');
  advanceCheckpoint(state,id);
  assert.equal(state.backups.points.find(point=>point.id===id)?.status,'verified');
  assert.equal(state.backups.points.find(point=>point.id===second.data?.id)?.status,'pending');
});

test('a runner cannot be approved with a different fingerprint',async()=>{
  const {client,state}=fixture('runner-inventory');
  const row=state.fleet.registration;
  const result=await client.POST('/teams/{teamId}/server-runner-registrations/{runnerId}/decision',{
    params:{...params,path:{teamId:row.scope.teamId,runnerId:row.runnerId}},
    body:{action:'approve',expectedDigest:row.reviewDigest,keyFingerprint:'SHA256:'+'c'.repeat(43)},
  });
  assert.equal(result.response.status,422);
  assert.equal(row.state,'pending');
  assert.equal(state.fleet.runners.length,1);
});

test('each development invoice belongs to its own monthly grant and recovery retains the original record',()=>{
  for (const [mode,id,state,credits] of [
    ['commerce-development-invoice-december','INV-1201','paid',50],
    ['commerce-development-invoice-refunded','INV-1101','refunded',0],
    ['commerce-development-invoice-recovered','INV-1301','paid',50],
    ['commerce-development-payment-due','INV-1301','open',0],
  ] as const) {
    const {budget,subscriptions,orders,invoices}=world(mode,origin).commerce;
    const records=invoices.get('development')!;
    const current=records[0]!;
    assert.equal(orders.get('development')?.offerId,'development-platfolio');
    assert.equal(current.id,id);
    assert.equal(current.state,state);
    assert.equal(current.periodStartsAt,budget.startsAt);
    assert.equal(current.periodEndsAt,budget.endsAt);
    assert.equal(subscriptions[0]!.renewsAt,budget.endsAt);
    assert.equal(subscriptions[0]!.outstandingInvoice,state==='open'?current:undefined);
    assert.equal(budget.paidCredits,credits);
    assert.equal(budget.usable,100+credits);
    assert.equal(records.filter(row=>row.periodStartsAt===budget.startsAt).length,1);
  }
});

test('accepting the selected invitation leaves the other team pending', async () => {
  const {client,state}=fixture('invited');
  assert.deepEqual(state.invitations.map(row=>row.id),['welcome','open-tools-invitation']);
  const result=await client.POST('/account/invitations/{invitationId}/acceptance',{
    params:{...params,path:{invitationId:'open-tools-invitation'}},
  });
  assert.equal(result.data?.id,'open-tools');
  assert.equal(state.teams.some(team=>team.id==='fractalsynapse'),false);
  assert.deepEqual(state.invitations.map(row=>row.status),['pending','accepted']);
});

test('private alerts and production DNS refer to deployed records in the selected workspace',()=>{
  const {state}=fixture('spoke-inbox');
  const event=state.notifications[0]!.event;
  assert.equal(event.target.installationId,state.installation.id);
  assert.equal(state.installation.role,'spoke');
  assert.ok(state.apps.some(app=>app.id===event.target.appId && app.teamId===event.target.teamId));
  const starter=fixture('domains-starter').state;
  const environment=starter.deployments.environments.get('product-engineering-starter-web')?.[0];
  assert.equal(environment?.name,'production');
  assert.ok(environment?.applied);
  assert.equal(starter.domains.items[0]?.endpoint,'verified');
});
test('optional Vault inputs follow the acquired release and only apply after a verified restart', async()=>{
  const path={teamId:'product-engineering',appId:'product-engineering-field-notes',environment:'staging' as const};
  const config='/teams/{teamId}/apps/{appId}/environments/{environment}/configuration';
  for (const scenario of ['app-applied','app-optional-vault-saved','app-optional-vault-review','app-optional-vault-verified'] as const) {
    const {client,state}=fixture(scenario);
    startApps(state);
    const production=await client.GET(config,{params:{path:{...path,environment:'production'}}});
    assert.equal(production.data?.secrets.some(s=>s.name==='EXCHANGE_SECRET'),false);
    const read=async()=> (await client.GET(config,{params:{path}})).data?.secrets.find(s=>s.name==='EXCHANGE_SECRET');
    const slot=await read();
    assert.equal(slot?.destination,'Railway · web',JSON.stringify(state.traces));
    assert.equal(slot.status,scenario==='app-applied'?'missing':'set');
    assert.equal(slot.restartRequired,scenario==='app-optional-vault-saved'||scenario==='app-optional-vault-review');
    if (scenario==='app-applied') {
      const {encryptAppSecret}=await import('../../../packages/workspaces/src/recovery-crypto.ts');
      const key=(await client.GET('/setup/vault')).data!.workerPublicKey!;
      const address={...path,name:'EXCHANGE_SECRET'};
      const input={...address,requestKey:params.header['Idempotency-Key']};
      const write=async(value:string)=>(await client.PUT('/teams/{teamId}/apps/{appId}/environments/{environment}/secrets/{name}',
        {params:{...params,path:address},body:{value}})).response.status;
      const example='example-app-secret';
      assert.equal(await write(example),403);
      for (const change of [{teamId:'other'},{environment:'production'},{appId:'other'},{name:'other'},{requestKey:'other'}])
        assert.equal(await write(await encryptAppSecret(key,{...input,...change},example)),403);
      assert.equal((await read())?.status,'missing');
      assert.equal(await write(await encryptAppSecret(key,input,example)),204);
      assert.deepEqual(await read(),{...slot,status:'set',restartRequired:true});
    }
    if (scenario!=='app-optional-vault-review') continue;
    const {id:planId,digest,expected}=state.change!.plan;
    const before=structuredClone(expected);
    assert.equal(before?.releaseId,'0.2.2');
    const approval=await client.POST('/plans/{planId}/approvals',{params:{...params,path:{planId}},body:{digest}});
    const applied=await client.POST('/plans/{planId}/applications',{
      params:{...params,path:{planId}},body:{digest,approvalId:approval.data!.id}});
    assert.equal(applied.data?.state,'queued',JSON.stringify(state.traces));
    for (let i=0;i<3;i++) {
      assert.equal((await read())?.restartRequired,true);
      tick(state.change,planId);
    }
    assert.deepEqual(state.change!.environment.applied,before);
    assert.equal((await read())?.restartRequired,false);
  }
});

test('repository and publisher operations require approval and stay pending at the external handoff',async()=>{
  for(const [scenario,pending] of [
    ['review-prepare-studio-web-review-ci','job-prepare-studio-web-repository-waiting-for-pr'],
    ['review-publish-field-notes-020','job-publish-field-notes-020'],
  ] as const) {
    const {state,client}=fixture(scenario);
    const change=state.change!;
    const {id:planId,digest}=change.plan;
    const request={...params,path:{planId}};
    const approval=await client.POST('/plans/{planId}/approvals',{params:request,body:{digest}});
    const response=await client.POST('/plans/{planId}/applications',{params:request,
      body:{digest,approvalId:approval.data!.id}});
    assert.equal(response.data?.state,'queued');
    const approved=change.approval!;
    change.approval={...approved,digest:'sha256:'+'0'.repeat(64)};
    tick(change,planId);
    assert.equal(change.operation?.state,'queued');
    change.approval=approved;
    tick(change,planId);
    const expected=fixture(pending).state.change!.operation!;
    assert.equal(expected.state,'waiting');
    assert.deepEqual(change.operation,expected);
    tick(change,planId);
    assert.deepEqual(change.operation,expected);
  }
});

test('the publishing workspace returns source, registry and upstream plans that satisfy the product contract', async () => {
  for (const key of ['review-publish-starter-web-source','review-publish-field-notes-020',
    'review-publish-field-notes-023-upstream','review-publish-shared-identity-public-upstream'] as const) {
    const {client,state}=fixture(key);
    const planId=state.change!.plan.id;
    const review=await client.GET('/plans/{planId}',{params:{path:{planId}}});
    assert.ok(review.data?.publication,JSON.stringify(state.traces));
    const publication=review.data.publication;
    assert.ok(publication.delivery==='source'?publication.sourceMaterials?.workflows.length:publication.recipe && publication.images?.length);
  }
});

test('only the recipient can verify the exact scoped handover package, and a refresh keeps verification', async () => {
  const path={teamId:'product-engineering',appId:'product-engineering-workbench',environment:'staging',handoverId:'export-workbench-staging'};
  const endpoint='/teams/{teamId}/apps/{appId}/environments/{environment}/handovers/{handoverId}';
  for (const scenario of ['job-export-workbench-staging','job-export-workbench-staging-recipient-view'] as const) {
    const {client,state}=fixture(scenario);
    const load=()=>client.GET(endpoint,{params:{path}});
    const record=(await load()).data!;
    assert.ok(record, JSON.stringify(state.traces));
    assert.equal((await client.GET(endpoint,{params:{path:{...path,environment:'production'}}})).response.status,404);
    const verify=(digest:string)=>client.PUT('/teams/{teamId}/apps/{appId}/environments/{environment}/handovers/{handoverId}/verification',{
      params:{path}, body:{digest,destination:record.details.destination,checks:{
        images:record.details.images.map(({service,digest})=>({service,digest})),health:true,
        data:'confirmed',identity:'confirmed',dependencies:'confirmed',
      }},
    });
    if (scenario==='job-export-workbench-staging') {
      assert.equal((await verify(record.digest)).response.status,403);
      continue;
    }
    assert.equal((await verify('sha256:'+'c'.repeat(64))).response.status,409);
    assert.equal((await verify(record.digest)).response.status,200,JSON.stringify(state.traces));
    const result=(await load()).data!;
    assert.equal(result.verification?.recipientId,state.session.subjectId);
    assert.equal((await verify(record.digest)).response.status,409);
    assert.equal(result.canRecordVerification,false);
  }
});

test('Railway launch consent belongs to one owner and can only be consumed once',async()=>{
  const {startLaunch}=await import('../../fixtures/operations/launch.ts');
  const {launchAuthorization}=await import('../../fixtures/operations/connections.ts');
  for (const scenario of ['launch-connect','launch-grant'] as const) {
    const {state,client}=fixture(scenario);
    startLaunch(state);
    const teamId='fractalsynapse';
    const railway=state.access.byTeam.get(teamId)!.find(row=>row.id==='railway')!;
    const auth=launchAuthorization(state)!;
    assert.equal(auth.finish(true),undefined);
    const result=await client.POST('/teams/{teamId}/connections',{params:{...params,path:{teamId}},
      body:{integrationId:'railway',label:'Railway',continuation:'new-spoke'}});
    assert.equal(result.data?.href,'https://provider.example/authorize/fractalsynapse/railway');
    assert.equal(auth.pending(),true);
    const actor=state.session.subjectId;
    state.session.subjectId='other';
    assert.equal(auth.finish(true),undefined);
    state.session.subjectId=actor;
    assert.equal(railway.status,'expired');
    assert.equal(auth.finish(scenario==='launch-grant'),'/dashboard/teams/fractalsynapse/spokes/new');
    assert.equal(auth.finish(true),undefined);
    assert.equal(railway.status,scenario==='launch-grant'?'verified':'expired');
    assert.equal(state.spokes.some(s=>s.id==='studio-sandbox'),false);
  }
});

test('launch reserves exactly one workspace on apply and exposes its address only after verification', async () => {
  const { startLaunch } = await import('../../fixtures/operations/launch.ts');
  for (const cancel of [false, true]) {
    const { state, client } = fixture('launch-review');
    startLaunch(state);
    const { id: planId, digest } = state.change!.plan;
    const workspace = () => state.spokes.find((row) => row.id === 'studio-sandbox');
    const request = { ...params, path: { planId } };
    const approval = await client.POST('/plans/{planId}/approvals', { params: request, body: { digest } });
    assert.equal(workspace(), undefined);
    const result = await client.POST('/plans/{planId}/applications', {
      params: request, body: { digest, approvalId: approval.data!.id },
    });
    assert.equal(result.data?.state, 'queued');
    assert.equal(workspace()?.state, 'verifying');
    assert.equal(workspace()?.site, undefined);
    if (cancel) {
      await client.POST('/operations/{operationId}/cancellation', { params: { ...params, path: { operationId: planId } } });
      assert.equal(workspace(), undefined);
    } else {
      for (let i = 0; i < 3; i++) tick(state.change, planId);
      assert.equal(workspace()?.state, 'succeeded');
      assert.ok(workspace()?.site);
      assert.equal(state.spokes.filter((row) => row.id === 'studio-sandbox').length, 1);
    }
  }
});

test('a publisher can withdraw a visible listing once without changing the visitor session', async () => {
  assert.equal(publicationEvent(world('newcomer', origin), 'retired'), false);
  for (const status of ['unlisted', 'retired']) {
    const { state, client } = fixture('public');
    const visitor = structuredClone(state.session);
    const advertised = async () => (await client.GET('/platforms')).data?.items.some(item => item.id === 'field-notes');
    assert.equal(await advertised(), true);
    assert.equal(publicationEvent(state, 'deleted'), false);
    assert.equal(publicationEvent(state, status), true);
    assert.equal(publicationEvent(state, 'retired'), false);
    assert.equal(await advertised(), false);
    const listing = await client.GET('/platforms/{listingId}', { params: { path: { listingId: 'field-notes' } } });
    assert.equal(listing.data?.status, status);
    assert.deepEqual(state.session, visitor);
  }
});

test('the setup owner can inspect backup coverage after the workspace becomes ready', async () => {
  const ready = fixture('setup-ready');
  const result = await ready.client.GET('/recovery/backup-status');
  assert.equal(result.response.status, 200);
  assert.deepEqual(result.data, ready.state.admin.backup);
  assert.equal((await fixture('setup-mail').client.GET('/recovery/backup-status')).response.status, 403);
});

test('order reconciliation retains the receipt, paid period and delivery type for the owning team', async () => {
  for (const [id,from,to] of [
    ['pf-1042','commerce-orders-pf-1042-paid','commerce-orders-pf-1042-purchased'], ['pf-1042','commerce-orders-pf-1042-processing','commerce-orders-pf-1042-purchased'],
    ['pf-1051','commerce-orders-pf-1051-payment-due','commerce-orders-pf-1051-payment-recovered'], ['pf-1062','commerce-orders-pf-1062-service-processing','commerce-orders-pf-1062-service-ready'],
  ] as const) {
    const {client,state}=fixture(from);
    const expected=world(to,origin).commerce;
    const request=(teamId:string)=>client.POST('/teams/{teamId}/orders/{orderId}/reconciliation',
      {params:{...params,path:{teamId,orderId:id}}});
    assert.equal((await request('other-team')).response.status,404);
    assert.ok(state.commerce.settlementsDue.has(id));
    const response=await request(state.commerce.teamId);
    assert.equal(response.response.status,200);
    assert.deepEqual(response.data,expected.orders.get(id));
    assert.deepEqual(state.commerce.invoices.get(id),expected.invoices.get(id));
    assert.ok(!state.commerce.settlementsDue.has(id));
    if (id==='pf-1051') {
      const {data}=await client.GET('/teams/{teamId}/activity',{params:{path:{teamId:state.commerce.teamId}}});
      const event=data?.items.find(item=>item.id===state.session.recentResult?.eventId);
      assert.equal(event?.actor,state.session.subjectId);
      assert.equal(event?.link?.href,origin+'/dashboard/teams/harbor-studio/orders/'+id);
      assert.equal(event?.evidence?.result,'verified');
    } else assert.equal(state.session.recentResult,undefined);
  }
});

test('a missed or failed health check preserves the applied release and staging records', async () => {
  const {workbenchHealth}=await import('../../fixtures/entities/deployments.ts');
  for (const event of ['endpoint-down','health-overdue'] as const) {
    const w=world('spoke',origin);
    const envs=w.deployments.environments.get('product-engineering-workbench')!;
    const previous=structuredClone(w.deployments.entries);
    const staging=structuredClone(envs.find(e=>e.name==='staging'));
    const production=envs.find(e=>e.name==='production')!;
    const pin=structuredClone(production.applied);
    assert.ok(workbenchHealth(w,event));
    assert.equal(production.state,event==='endpoint-down'?'degraded':'unknown');
    assert.deepEqual(production.applied,pin);
    assert.deepEqual(envs.find(e=>e.name==='staging'),staging);
    assert.deepEqual(w.deployments.entries,previous);
    assert.equal(workbenchHealth(w,event),false);
    assert.equal(workbenchHealth(world('hub',origin),event),false);
  }
});

test('promotion observations require the matching approval and cannot skip stages', async () => {
  const {promotionObservation}=await import('../../fixtures/operations/lifecycle.ts');
  const {change}=world('promotion-queued',origin);
  assert.ok(change?.approval);
  const original=change.approval.digest;
  change.approval.digest='sha256:'+'0'.repeat(64);
  assert.equal(promotionObservation(change,'applying'),false);
  change.approval.digest=original;
  assert.equal(promotionObservation(change,'succeeded'),false);
  for (const stage of ['applying','verifying','succeeded']) {
    assert.ok(promotionObservation(change,stage));
    assert.equal(change.operation?.state,stage);
    assert.equal(promotionObservation(change,stage),false);
  }
  assert.deepEqual(change.environment.applied,change.plan.proposed);
  assert.equal(promotionObservation(world('promotion-cancelled',origin).change,'applying'),false);
});

test('the initial credit checkout has a stable return, never replaces an order or grants paid capacity', async () => {
  const {client,state}=fixture('commerce-development-credits-purchase');
  const path={teamId:'harbor-studio'};
  const body={
    offerId:'development-platfolio',offerRevision:1,paidCreditQuantity:50,
    expectedCreditPeriodStart:'2027-01-01T00:00:00Z',expectedPrice:{currency:'usd',amountMinor:2500},
  };
  const checkout=async (key:string)=>client.POST('/teams/{teamId}/orders',{
    params:{path,header:{'Idempotency-Key':key}},body,
  });
  const original=await checkout(params.header['Idempotency-Key']);
  assert.equal(original.data?.checkout?.href,'https://checkout.stripe.com/pay/development-inv-1042');
  assert.equal(original.data?.state,'checkout_open');
  assert.equal(original.data?.developmentCredits?.paidCreditQuantity,50);
  assert.deepEqual((await checkout(params.header['Idempotency-Key'])).data,original.data);
  const next=await checkout('12345678-1234-4234-8234-123456789abd');
  assert.ok(next.data);
  assert.notEqual(next.data.id,original.data.id);
  assert.deepEqual(state.commerce.orders.get('development-inv-1042'),original.data);
  assert.equal(state.commerce.budget.paidCredits,0);
});

test('a lost promotion response preserves the approved job and never claims production was updated', async () => {
  const {promotionObservation}=await import('../../fixtures/operations/lifecycle.ts');
  const {change}=world('promotion-applying',origin);
  const pin=structuredClone(change!.environment.applied);
  const approval=structuredClone(change!.approval);
  const job=change!.operation!.id;
  assert.equal(promotionObservation(world('promotion-queued',origin).change,'uncertain'),false);
  assert.ok(promotionObservation(change,'uncertain'));
  assert.equal(change!.operation!.state,'uncertain');
  assert.equal(change!.operation!.id,job);
  assert.equal(change!.operation!.retryable,true);
  assert.deepEqual(change!.approval,approval);
  assert.deepEqual(change!.environment.applied,pin);
  assert.equal(promotionObservation(change,'succeeded'),false);
});

test('a verified release retains prior Field Notes history and unrelated workspace state',async()=>{
  const {state,client}=fixture('spoke');
  const existing=structuredClone(state.deployments.entries);
  assert.equal(observeFieldNotes(fixture('hub').state,'app-available'),false);
  assert.equal(observeFieldNotes(state,'candidate-verified'),false);
  assert.ok(observeFieldNotes(state,'app-available'));
  assert.equal(observeFieldNotes(state,'app-available'),false);
  const path={teamId:'product-engineering',appId:'product-engineering-field-notes',environment:'staging'};
  const read=()=>client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments',{params:{path}});
  assert.deepEqual((await read()).data?.items.map(item=>item.id),['field-notes-staging']);
  assert.ok(observeFieldNotes(state,'candidate-verified'));
  assert.equal(observeFieldNotes(state,'candidate-verified'),false);
  const rows=(await read()).data!.items;
  assert.deepEqual(rows.map(item=>item.id),['field-notes-022-staging','field-notes-staging']);
  assert.equal(rows[0]?.applied?.releaseId,'0.2.2');
  assert.equal(rows[1]?.applied?.sourceCommit,'381f7ac');
  assert.deepEqual(state.deployments.entries.filter(row=>row.scope.appId!==path.appId),existing);
  assert.ok(observeFieldNotes(fixture('field-source').state,'candidate-verified'));
});

test('a new promotion binds the verified staging record and never reuses a stale or cancelled approval',async()=>{
  for (const start of ['field-source','promotion-stale','promotion-cancelled'] as const) {
    const {state,client}=fixture(start);
    if (start==='field-source') assert.ok(observeFieldNotes(state,'concurrent-promotion'));
    const path={teamId:'product-engineering',appId:'product-engineering-field-notes',environment:'production'};
    const expectedAppliedDigest=(state.change?.environment ?? state.deployments.environments.get(path.appId)![0]!).applied!.digest;
    const previous=state.change;
    const plan=(stagingDeploymentId:string)=>client.POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans',{
      params:{path,...params},body:{action:'promote_release',stagingDeploymentId,expectedAppliedDigest},
    });
    assert.equal((await plan('field-notes-022-production')).response.status,404);
    const result=await plan('field-notes-022-staging');
    assert.equal(result.response.status,201,JSON.stringify(state.traces));
    const record=state.change!;
    assert.equal(record.plan.proposed?.digest,'sha256:'+'c'.repeat(64));
    assert.equal(record.plan.expected?.digest,expectedAppliedDigest);
    assert.equal(record.approval,undefined);
    assert.equal(record.operation,undefined);
    if (previous) {
      assert.notEqual(previous.plan.id,record.plan.id);
      assert.notEqual(previous.plan.digest,record.plan.digest);
      assert.equal(state.pastPromotions.get(previous.plan.id),previous);
      assert.equal(record.plan.blockers.length,0);
    } else {
      assert.equal(record.plan.blockers[0]?.code,'precondition_failed');
      assert.notEqual(record.environment.applied?.digest,expectedAppliedDigest);
    }
  }
});

test('a returned proposal requires a different verified staging deployment in the right app',async()=>{
  const {state,client}=fixture('triage-returned');
  const path={teamId:'fractalsynapse',projectId:'platfolio',reviewId:'review-dns'};
  const record=(candidateDeploymentId:string)=>client.PUT(
    '/teams/{teamId}/support/projects/{projectId}/review-queue/{reviewId}/delivery',
    {params:{path,...params},body:{state:'staging',candidateDeploymentId}});
  for (const other of ['bf778a64-e230-4b3e-bca7-38f56d145642','87f6a3fc-e332-4dd4-a094-128482dcf067']) {
    assert.equal((await record(other)).response.status,409);
    assert.equal(state.triage.reviews[0]?.state,'implementing');
  }
  const result=await record('20863216-fd17-4b1d-86a9-7d27a9d0621e');
  assert.equal(result.data?.state,'staging');
  assert.deepEqual(result.data?.evidence?.map(row=>row.reference),[
    'Guide custom domain setup','Revised candidate 2 passed staging checks.',
    'Candidate 1 · DNS status verified on staging.','Status resets when reopening Domains.',
  ]);
  assert.equal(state.triage.approved,false);
});

test('revoked team membership hides the team address while retaining the owner and independent sessions', async()=>{
  const {client,state}=fixture('hub');
  const other=fixture('hub');
  const address=(c:typeof client)=>c.GET('/team-addresses/{teamSlug}',{params:{path:{teamSlug:'design-studio'}}});
  assert.equal((await address(client)).response.status,200);
  assert.equal(revokeMembership(state,'fractalsynapse'),false);
  assert.ok(revokeMembership(state,'design-studio'));
  assert.equal(revokeMembership(state,'design-studio'),false);
  assert.equal((await address(client)).response.status,404);
  assert.equal((await address(other.client)).response.status,200);
  assert.deepEqual(state.members.get('design-studio')?.map(m=>m.role),['owner']);
  assert.ok(state.directory.some(t=>t.id==='design-studio'));
});

test('requesting a shared service records the submission without authorizing the binding',async()=>{
  const {state,client}=fixture('service-request');
  const teamId='product-engineering';
  const path={teamId,appId:teamId+'-workbench',environment:'staging'};
  const submit=()=>client.POST('/teams/{teamId}/apps/{appId}/environments/{environment}/binding-requests',{
    params:{...params,path},body:{serviceId:'identity',contractVersion:'1.0.0'}});
  assert.equal((await submit()).response.status,201);
  assert.equal(state.services.bindings[0]?.state,'requested');
  assert.equal(state.services.requests[0]?.state,'requested');
  assert.equal(state.services.bindings[0]?.credentialPresence,undefined);
  const log=await client.GET('/teams/{teamId}/activity',{params:{path:{teamId},query:{limit:30}}});
  const result=log.data!.items.find(row=>row.id===state.session.recentResult?.eventId);
  assert.equal(result?.actor,state.session.subjectId);
  assert.equal(result?.link?.href,origin+'/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies?binding=access');
  assert.equal(result?.summary,'Access requested for Northline Identity. The provider must approve this environment.');
  assert.equal((await submit()).response.status,201);
  assert.equal(state.services.requests.length,1);
});

test('a published release adds one unread hub update without changing critical alerts',async()=>{
  const {state,client}=fixture('hub');
  const critical=structuredClone(state.notifications);
  assert.equal(notifyRelease(state),true);
  assert.equal(notifyRelease(state),false);
  const inbox=await client.GET('/account/notifications',{params:{query:{view:'unread',event:'release_published'}}});
  assert.equal(inbox.response.status,200);
  assert.equal(inbox.data?.totalUnread,critical.length+1);
  assert.deepEqual(inbox.data?.items.map(n=>n.id),['marketplace-release']);
  assert.deepEqual(state.notifications.slice(0,-1),critical);
  assert.deepEqual(state.notifications,fixture('unread-marketplace').state.notifications);
  assert.equal(notifyRelease(fixture('spoke').state),false);
  const missing=fixture('hub').state;
  missing.releases.splice(0);
  assert.equal(notifyRelease(missing),false);
});

test('initial inbox scope is fixed before the first read and survives navigation',async()=>{
  const {session,reset}=await import('../../fixtures/runtime/session.ts');
  for(const [role,initial,example] of [['hub','empty','caught-up'],['spoke','failed-build','spoke-inbox']] as const) {
    const id=crypto.randomUUID();
    try {
      const {state}=session(id,'inbox-test',role,origin,initial);
      assert.deepEqual(state.notifications,fixture(example).state.notifications);
      assert.deepEqual(state.teams,fixture(role).state.teams);
      assert.throws(()=>world(role==='hub'?'spoke':'hub',origin,initial),/Wrong installation/);
      assert.throws(()=>session(id,'inbox-test',role,origin,initial),/Cannot reseed/);
      assert.equal(session(id,'inbox-test',role,origin).state,state);
    } finally {
      reset(id);
    }
  }
});

test('production browser recovery handoffs are bound to the disposable worker, action and sample',async()=>{
  const {workerPublicKey,registerRecovery,validRecovery}=await import('../../fixtures/operations/railway-review.ts');
  const {encryptVaultHandoff}=await import('../../../packages/workspaces/src/recovery-crypto.ts');
  const left=fixture('setup-vault').state;
  const right=fixture('setup-vault').state;
  const key=workerPublicKey(left);
  workerPublicKey(right);
  assert.equal(validRecovery(left,'initialize','example-initialize'),true);
  for(const state of [left,right]) registerRecovery(state,'sample-owner','sample-recovery-file');
  const envelope=await encryptVaultHandoff(key,'initialize','sample-owner');
  assert.equal(validRecovery(left,'initialize','example-initialize'),false);
  assert.equal(validRecovery(left,'initialize',envelope),true);
  assert.equal(validRecovery(right,'initialize',envelope),false);
  assert.equal(validRecovery(left,'unlock',envelope),false);
  assert.equal(validRecovery(left,'unlock',await encryptVaultHandoff(key,'unlock','wrong-fixture')),false);
  assert.equal(validRecovery(left,'unlock',await encryptVaultHandoff(key,'unlock','synthetic-local-recovery')),true);
  assert.throws(()=>registerRecovery(left,'another-owner','another-file'),/Invalid local vault session/);
});

test('server enrollment is owner scoped, idempotent and advances only the current step', async () => {
  const {client,state}=fixture('access-generate');
  const team=state.teams.find(t=>t.id==='product-engineering')!;
  const path={teamId:team.id,connectionId:'server'};
  const read=async()=> (await client.GET('/teams/{teamId}/connections/{connectionId}',{params:{path}})).data!;
  const advance=(step:string,key=crypto.randomUUID().toString())=>client.POST(
    '/teams/{teamId}/connections/{connectionId}/reauthorization',
    {params:{path,header:{'Idempotency-Key':key}},body:{continuation:'enrollment-'+step}});
  assert.equal((await read()).enrollment?.step,'generate');
  team.role='member';
  assert.equal((await advance('generate')).response.status,403);
  team.role='owner';
  assert.equal((await advance('install')).response.status,409);
  const key=crypto.randomUUID();
  const first=await advance('generate',key);
  assert.equal(first.response.status,200);
  assert.deepEqual((await advance('generate',key)).data,first.data);
  assert.equal((await advance('generate')).response.status,409);
  assert.equal((await read()).enrollment?.step,'install');
  assert.equal((await read()).status,'pending');
  assert.equal((await advance('install')).response.status,200);
  assert.equal((await read()).status,'verified');
  assert.equal((await read()).enrollment?.step,'key-verified');
});

test('reviewing installed Studio Sandbox uses the gateway removal plan without authorizing deletion', async () => {
  const {state,client}=fixture('active');
  const before=structuredClone(state.spokes);
  const {data}=await client.POST('/teams/{teamId}/spoke-plans',{
    params:{...params,path:{teamId:'fractalsynapse'}},
    body:{action:'remove',spokeId:'studio-sandbox',checkpointIds:[]},
  });
  assert.equal(data?.id,'remove-studio-sandbox');
  const review=await client.GET('/plans/{planId}',{params:{path:{planId:data!.id}}});
  assert.equal(review.data?.action,'remove_private_workspace');
  assert.equal(review.data?.targetConnection,'railway');
  assert.equal(review.data?.scope.spokeId,'studio-sandbox');
  assert.equal(review.data?.decision,undefined);
  assert.equal(state.change?.approval,undefined);
  assert.equal(state.change?.operation,undefined);
  assert.deepEqual(state.spokes,before);
});

test('inventory loss is scoped to the approved project and never proves removal', () => {
  const id='remove-studio-sandbox';
  const {change}=fixture('job-remove-studio-sandbox').state;
  assert.ok(change?.approval);
  const digest=change.approval.digest;
  change.approval.digest='invalid';
  assert.equal(progressObservation(change,'inventory-unavailable'),false);
  tick(change,id);
  assert.equal(change.operation?.state,'applying');
  change.approval.digest=digest;
  assert.equal(progressObservation(change,'inventory-unavailable'),true);
  assert.equal(progressObservation(change,'inventory-unavailable'),false);
  tick(change,id);
  assert.equal(change.operation?.state,'verifying');
  tick(change,id);
  assert.equal(change.operation?.state,'uncertain');
  const blocked=structuredClone(change.operation);
  tick(change,id);
  assert.deepEqual(change.operation,blocked);
});

test('only confirmed workspace retirement removes the listing and keeps its record',async()=>{
  for (const scenario of ['job-remove-studio-sandbox','job-remove-studio-sandbox-inventory-unavailable','job-remove-studio-sandbox-verified'] as const) {
    const {client}=fixture(scenario);
    const path={teamId:'fractalsynapse',spokeId:'studio-sandbox'};
    const list=await client.GET('/teams/{teamId}/spokes',{params:{path}});
    assert.ok(list.data);
    assert.ok(list.data.items.some(item=>item.id==='fractal-studio'));
    assert.equal(list.data.items.some(item=>item.id===path.spokeId),!scenario.endsWith('-verified'));
    const record=await client.GET('/teams/{teamId}/spokes/{spokeId}',{params:{path}});
    assert.equal(record.data?.id,path.spokeId);
  }
});

test('a pending full refund holds the original seller payment and fee until confirmation',async()=>{
  const {client,state}=fixture('commerce-seller-sales-pf-1048');
  const {settle,refundEvent}=await import('../../fixtures/operations/commerce.ts');
  const before=structuredClone(state.commerce.settlements);
  const plan=await client.POST('/teams/{teamId}/seller/refund-plans',{params:{...params,path:{teamId:'fractalsynapse'}},
    body:{orderId:'pf-1048',reason:'requested_by_customer'}});
  assert.equal(plan.data?.id,'refund-pf-1048');
  const {id:planId,digest}=plan.data!;
  const request={...params,path:{planId}};
  const approval=await client.POST('/plans/{planId}/approvals',{params:request,body:{digest}});
  const applied=await client.POST('/plans/{planId}/applications',{params:request,body:{digest,approvalId:approval.data!.id}});
  assert.equal(applied.data?.state,'queued');
  for (const expected of ['applying','verifying','uncertain','uncertain']) {
    tick(state.change,planId);
    settle(state);
    assert.equal(state.change?.operation?.state,expected);
    assert.equal(state.commerce.pending?.id,planId);
    assert.deepEqual(state.commerce.settlements,before);
  }
  assert.equal(refundEvent(state,'fee-reversed'),false);
  assert.equal(refundEvent(state,'customer-refunded'),true);
  assert.equal(refundEvent(state,'customer-refunded'),false);
  assert.equal(state.change?.operation?.state,'uncertain');
  assert.equal(state.commerce.settlements.filter(x=>x.kind==='refund').length,1);
  assert.equal(state.commerce.settlements.filter(x=>x.state==='reversed').length,0);
  assert.equal(refundEvent(state,'fee-reversed'),true);
  assert.equal(refundEvent(state,'fee-reversed'),false);
  settle(state);
  assert.equal(state.change?.operation?.state,'succeeded');
  assert.equal(state.commerce.pending,undefined);
  assert.equal(state.commerce.settlements.length,before.length+2);
  assert.equal(state.commerce.settlements.filter(x=>x.state==='reversed' && x.amount.amountMinor===10).length,1);
});
