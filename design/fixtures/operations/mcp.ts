import { type Model, validateAgainst, createProductClient } from '../../nav/src/server/contracts.ts';
import { contract } from '../../viewer/catalog/index.ts';
import type { World } from '../entities/world.ts';
import { dispatch } from './product.ts';

// Read the same workspace and operation journal as the web application. No remote MCP client or credentials.
export async function invokeTool(world:World, name:string, input:Record<string,unknown>) {
  const spec = Object.hasOwn(contract.tools,name) ? contract.tools[name] : undefined;
  const delegated = ['platfolio_apply_approved_change','platfolio_retry_operation','platfolio_cancel_operation'];
  const record = (status:number, body:object) => {
    world.toolTraces.push({tool:name,operation:spec?.operationId, actor:world.session.subjectId,
      installation:world.installation.id,scope:spec?.policy.scope, status,
      ...(status>=200 && status<300 ? {input} : {}), handoff:spec?.policy.effect==='read' ? 'none' : world.change?.approval?.id ?? 'human approval required'});
    return Response.json(body,{status});
  };
  const write = delegated.includes(name);
  if (!spec || spec.audience!=='product' || (!write && spec.policy.effect!=='read')) return record(501,{issue:'Missing fixture for '+name});
  if (spec.installation !== 'both' && spec.installation !== world.installation.role) return record(403,{issue:'Unavailable on this installation'});
  const checked = validateAgainst(contract.api,spec.inputSchema,input);
  if (!checked.ok) return record(400,{issue:checked.errors});
  function envelope(status:number,value:unknown) {
    const result=status>=200 && status<300 ? {ok:true,result:value} : {ok:false,problem:value};
    const output=validateAgainst(contract.api,spec!.outputSchema,result);
    if (!output.ok) return record(501,{issue:output.errors});
    return record(status,result);
  }
  // Use the declared path/query bindings, including filters, for product reads.
  // A new write is never exposed merely because it appears in the catalog.
  if (!write) {
    const op=contract.operations.get(spec.operationId)!;
    if (op.method.toUpperCase()!=='GET') return record(501,{issue:'No read transport for '+name});
    const query=new URLSearchParams();
    let path=op.path;
    for (const [key,target] of Object.entries(spec.argumentBindings)) {
      if (!Object.hasOwn(input,key)) continue;
      const value=String(input[key]);
      const [kind,parameter]=target.split(':');
      if (kind==='query') query.set(parameter!,value);
      else if (kind==='path' && value!=='.' && value!=='..') path=path.replace('{'+parameter+'}',encodeURIComponent(value));
      else return record(400,{issue:'Invalid binding for '+key});
    }
    if (path.includes('{')) return record(400,{issue:'Incomplete scope'});
    const request=new Request('https://design.invalid/api/v2'+path+'?'+query);
    const response=await dispatch(world,request);
    const body=await response.json();
    if (response.status===501) return record(501,{issue:body.title});
    return envelope(response.status,body);
  }
  const client = createProductClient({baseUrl:'https://design.invalid/api/v2',fetch:r=>dispatch(world,r)});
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
    : await client.POST('/operations/{operationId}/cancellation',{params:{path:{operationId},header}});
  return envelope(result.response.status,result.data ?? result.error);
}

// The human form leaves an approval, never an application. The simulated
// GR-061 client consumes that receipt through the ordinary MCP transport.
export async function applyStagingRedeploy(world:World) {
  const change=world.change;
  const plan=change?.plan;
  const approval=change?.approval;
  if (!plan || !approval || change.operation || world.installation.role!=='spoke' ||
      world.session.installationId!==world.installation.id ||
      plan.scope.installationId!==world.installation.id ||
      plan.scope.teamId!=='product-engineering' || plan.scope.appId!=='product-engineering-studio-web' ||
      plan.scope.environment!=='staging' || plan.scope.spokeId || plan.approval!=='human' ||
      plan.id!=='mcp-redeploy-studio-web-staging' || plan.action!=='redeploy' || plan.blockers.length ||
      change.decision?.id!==plan.id || !['review','approved'].includes(change.decision.phase) ||
      approval.planId!==plan.id || approval.digest!==plan.digest ||
      !plan.changes[0]?.includes('9c1f4c2') || !plan.changes[1]?.includes('GR-061') ||
      world.toolTraces.some(row=>row.tool==='platfolio_apply_approved_change' && row.status===202))
    return new Response(null,{status:409});
  return invokeTool(world,'platfolio_apply_approved_change',{
    planId:plan.id,requestKey:'staging-grant-GR-061-'+approval.id,
    input:{approvalId:approval.id,digest:approval.digest},
  });
}
