import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { world } from '../../fixtures/entities/world.ts';
import { alerts, guided } from '../../fixtures/entities/priorities.ts';
import { dispatch } from '../../fixtures/operations/product.ts';
import { createProductClient } from '../src/server/contracts.ts';

test('ballot writes are atomic, scoped to the owner and reconciled with the budget and public totals',async()=>{
  const origin='http://127.0.0.1:4328';
  const state=world('priorities-compare',origin);
  const client=createProductClient({baseUrl:origin+'/api/v2',fetch:req=>dispatch(state,req)});
  const path={teamId:state.commerce.teamId,projectId:'platfolio'};
  const url='/teams/{teamId}/projects/{projectId}/ballot';
  const {data, response}=await client.GET(url,{params:{path}});
  const etag=response.headers.get('etag')!;
  const proposal=async()=> (await client.GET('/proposals/{proposalId}',{params:{path:{proposalId:guided}}})).data!;
  const before=await proposal();
  assert.equal(data!.budget.allocated,9);
  const write=(n:number)=>client.PUT(url,{params:{path,header:{'If-Match':etag,'Idempotency-Key':crypto.randomUUID()}},
    body:{periodId:data!.budget.periodId,allocations:[{proposalId:guided,credits:n}],shortlistChanges:[{proposalId:alerts,shortlisted:false}]}});
  assert.equal((await write(151)).response.status,422);
  assert.equal(state.priorities.shortlist.has(alerts),true);
  assert.equal(state.commerce.budget.allocated,9);
  const result=await write(12);
  assert.equal(result.data?.budget.usable,138);
  assert.equal(result.data?.shortlistedCount,1);
  assert.equal((await proposal()).totalCredits,before.totalCredits!+7);
  assert.equal((await write(14)).response.status,412);
  state.teams.find(t=>t.id===path.teamId)!.role='member';
  assert.equal((await write(14)).response.status,403);
  assert.equal(state.commerce.budget.allocated,12);
  assert.equal(state.traces.some(t=>t.issue),false);
});
