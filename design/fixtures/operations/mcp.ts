import { type Model, validateAgainst, createProductClient } from '../../nav/src/server/contracts.ts';
import { contract } from '../../viewer/catalog/index.ts';
import type { World } from '../entities/world.ts';
import { dispatch } from './product.ts';

// Read the same workspace and operation journal as the web application. No remote MCP client or credentials.
export async function invokeTool(world:World, name:string, input:Record<string,unknown>) {
  const spec = Object.hasOwn(contract.tools,name) ? contract.tools[name] : undefined;
  const delegated = ['platfolio_apply_approved_change','platfolio_retry_operation','platfolio_cancel_operation'];
  const allowed = ['platfolio_list_teams','platfolio_get_team','platfolio_list_spokes','platfolio_get_operation','platfolio_get_plan','platfolio_list_deployments','platfolio_list_activity'];
  const record = (status:number, body:object) => {
    world.toolTraces.push({tool:name,operation:spec?.operationId, actor:world.session.subjectId,
      installation:world.installation.id,scope:spec?.policy.scope, status,
      ...(status>=200 && status<300 ? {input} : {}), handoff:spec?.policy.effect==='read' ? 'none' : world.change?.approval?.id ?? 'human approval required'});
    return Response.json(body,{status});
  };
  const write = delegated.includes(name);
  if (!spec || (!write && (!allowed.includes(name) || spec.policy.effect!=='read'))) return record(501,{issue:'Missing fixture for '+name});
  if (spec.installation !== 'both' && spec.installation !== world.installation.role) return record(403,{issue:'Unavailable on this installation'});
  const checked = validateAgainst(contract.api,spec.inputSchema,input);
  if (!checked.ok) return record(400,{issue:checked.errors});
  const client = createProductClient({baseUrl:'https://design.invalid/api/v2',fetch:r=>dispatch(world,r)});
  const {teamId,appId,environment,...query} = input as {teamId:string;appId:string;environment:string;
    type?:string;state?:Model['DeploymentHistoryState'];cursor?:string;limit?:number};
  const path = {teamId};
  const header = {'Idempotency-Key':String(input.requestKey)};
  const planId = String(input.planId);
  const operationId = String(input.operationId);
  const grant = world.change;
  if (write && (!grant || grant.plan.id!=='mcp-redeploy-studio-web-staging' ||
    (name==='platfolio_apply_approved_change' ? planId!==grant.plan.id : operationId!==grant.operation?.id) ||
    !grant.approval || grant.plan.blockers.length || !world.teams.some(t=>t.id===grant.plan.scope.teamId && t.role==='owner'))) {
    return record(403,{issue:'This grant requires a matching human approval in Studio Web staging.'});
  }
  const result = name==='platfolio_apply_approved_change' ? await client.POST('/plans/{planId}/applications',{
      params:{path:{planId},header},body:input.input as Model['Apply']})
    : name==='platfolio_retry_operation' ? await client.POST('/operations/{operationId}/retries',{params:{path:{operationId},header}})
    : name==='platfolio_cancel_operation' ? await client.POST('/operations/{operationId}/cancellation',{params:{path:{operationId},header}})
    : name==='platfolio_get_plan' ? await client.GET('/plans/{planId}',{params:{path:{planId:String(input.planId)}}})
    : name==='platfolio_get_operation' ? await client.GET('/operations/{operationId}',{params:{path:{operationId:String(input.operationId)}}})
    : name==='platfolio_list_deployments' ? await client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments',
      {params:{path:{teamId,appId,environment},query}})
    : name==='platfolio_list_activity' ? await client.GET('/teams/{teamId}/activity',{params:{path,query}})
    : name==='platfolio_get_team' ? await client.GET('/teams/{teamId}',{params:{path}})
    : name==='platfolio_list_spokes' ? await client.GET('/teams/{teamId}/spokes',{params:{path,query}})
    : await client.GET('/teams',{params:{query}});
  const envelope = result.data ? {ok:true,result:result.data} : {ok:false,problem:result.error};
  const output = validateAgainst(contract.api,spec.outputSchema,envelope);
  if (!output.ok) return record(501,{issue:output.errors});
  return record(result.response.status,envelope);
}
