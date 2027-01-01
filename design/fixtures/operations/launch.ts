import type { Model } from '../../nav/src/server/contracts.ts';
import type { World } from '../entities/world.ts';
import { submittedDecision,recordDecision } from './decisions.ts';
import { denied,missing,ok,problem } from './response.ts';
const teamId='fractalsynapse';
const time='2026-12-26T15:24:00Z';
// The installed fixture remembers its original Railway workspace. The
// update request contains only the spoke and release IDs, never placement.
const originalWorkspace='internal-platfolio';
const base='/dashboard/teams/'+teamId+'/spokes/';
const installers:Model['SpokePackage'][]=['0.1.3','0.1.2'].map((version,index)=>({
  id:index?'studio-release':'studio-next',version,summary:'Site, identity, secret storage and registry.',
  pin:{kind:'source',digest:'sha256:'+(index?'2':'3').repeat(64),sourceCommit:(index?'a':'b').repeat(40),composeDigest:'sha256:'+'f'.repeat(64),sourceTag:version}}));
const expired=problem(409,'Open a new handoff from the workspace record.');
export function removalStatus(site:Model['Spoke'],origin:string,retired:boolean) {
  const row={...site,state:'succeeded' as const,marketplaceState:'connected' as const,
    site:'https://sandbox.studio.example',evidence:[{
      ...evidence(origin,'workspace-removal',retired?'verified':'pending',retired?'Workspace removal verified':'Workspace removal in progress'),
      link:{rel:'workspace-removal',label:'Removal progress',href:origin+'/dashboard/operations/remove-studio-sandbox'}}]};
  return retired?{...row,site:undefined}:row;
}
function evidence(origin:string,rel:string,result:NonNullable<Model['Observation']['result']>,reference:string):Model['Observation'] {
  return {observedAt:time,source:'platfolio',reference,result,freshness:'current',
    link:{rel,href:origin+base+'studio-sandbox'}};
}
// The local issuer reports credential retirement independently of the hub update.
export function recordOwnerReport(w:World,mode:'pending'|'railway'|'runner') {
  const site=w.spokes.find(s=>s.id==='studio-sandbox');
  const runner=w.fleet.runners.find(r=>r.id==='studio-node-01');
  const grant=w.access.byTeam.get(teamId)?.find(c=>c.id==='railway');
  if (w.scenario!=='launch-ready' || w.session.subjectId!=='adrian' || w.installation.role!=='hub' ||
      w.installation.id!=='hub' || w.session.installationId!==w.installation.id || w.access.ownerReport || w.writes.size ||
      !w.teams.some(t=>t.id===teamId && t.role==='owner') || site?.state!=='succeeded' ||
      site.site!=='https://sandbox.studio.example' || site.evidence?.length || site.packageReleaseId!=='studio-release' ||
      (mode==='runner' ? runner?.scope.hubId!=='hub' || runner.scope.teamId!==teamId || !runner.canLaunch ||
          runner.state!=='ready' || !runner.lastHeartbeatAt :
        grant?.teamId!==teamId || grant.allowedResources?.join()!==originalWorkspace || grant.status!=='verified' ||
        grant.evidence?.result!=='verified' || !grant.usedBy?.some(r=>r.spokeId===site.id && r.teamId===teamId))) return false;
  w.access.ownerReport=mode;
  if (mode!=='pending') site.evidence=[evidence(w.installation.origin,'site','verified','first-sign-in-password-retired')];
  return true;
}

export function observeUpdatedOwner(w:World) {
  const {plan,operation}=w.change??{};
  const site=w.spokes.find(s=>s.id==='studio-sandbox');
  if (w.scenario!=='launch-updated' || w.session.subjectId!=='adrian' || w.installation.role!=='hub' ||
      w.session.installationId!==w.installation.id || !w.teams.some(t=>t.id===teamId && t.role==='owner') ||
      plan?.id!=='update-studio-sandbox' || plan.scope.teamId!==teamId || plan.scope.installationId!==w.installation.id ||
      plan.action!=='update_private_workspace' || plan.proposed?.releaseId!=='studio-next' ||
      plan.proposed.digest!==installers[0]!.pin.digest || operation?.state!=='succeeded' ||
      operation.planId!==plan.id || operation.action!==plan.action || operation.blockers.length ||
      !site || site.id!==plan.scope.spokeId || site.packageReleaseId!==plan.proposed.releaseId ||
      site.state!=='succeeded' || site.site!=='https://sandbox.studio.example' ||
      site.marketplaceState!=='connected' || site.evidence?.length) return false;
  site.evidence=[evidence(w.installation.origin,'site','verified','first-sign-in-password-retired')];
  return true;
}
export function startLaunch(w:World) {
  if (!w.scenario.startsWith('launch-')) return;
  const step=w.scenario.slice(7);
  w.access.byTeam.get(teamId)!.find(row=>row.id==='railway')!.allowedResources=[originalWorkspace];
  const workspace=w.spokes.find(s=>s.id==='studio-sandbox')!;
  if (['configure','review','placement','connect','host','grant'].includes(step)) w.spokes.splice(w.spokes.indexOf(workspace),1);
  if (['connect','grant'].includes(step)) {
    w.access.byTeam.get(teamId)!.find(row=>row.id==='railway')!.status='expired';
  }
  if (step==='host') w.fleet.runners.forEach(r=>r.canLaunch=false);
  if (step!=='blocked') {
    workspace.state='succeeded';
    workspace.site='https://sandbox.studio.example';
    workspace.marketplaceState='connected';
  }
  const previous=step==='previous-review';
  if (previous || step==='current') workspace.packageReleaseId='studio-next';
  if (previous || ['signed-in','current','access'].includes(step)) workspace.evidence=[evidence(w.installation.origin,'site','verified','first-sign-in-password-retired')];
  if (step==='removing'||step==='retired') {
    Object.assign(workspace,removalStatus(workspace,w.installation.origin,step==='retired'));
    if (step==='retired') delete workspace.site;
  }
  const update=previous || ['update','update-review','updated'].includes(step);
  if (update||['review','placement','launched','verified','resume'].includes(step)) {
    if (!update && w.spokes.includes(workspace)) w.spokes.splice(w.spokes.indexOf(workspace),1);
    launchOperation(w,'planSpokeChange',{teamId},{name:workspace.id,action:update?'update':'launch',spokeId:workspace.id,
      packageReleaseId:previous?'studio-release':'studio-next',expectedReleaseId:workspace.packageReleaseId,
      hostingConnectionId:'railway',providerWorkspace:originalWorkspace});
    if (['launched','verified','updated','resume'].includes(step)) {
      // A resumed launch has a project record before the site has verified.
      if (step==='resume') w.spokes.push({id:workspace.id,name:workspace.name,state:'verifying',packageReleaseId:'studio-next'});
      const change=w.change!;
      // Preserve the prior operator decision on these historical operations.
      // A newly opened placement plan must still go through explicit approval.
      if (step==='resume' || step==='verified') {
        const {id:planId,digest,expiresAt}=change.plan;
        change.approval={id:'approval-'+planId,planId,digest,expiresAt};
      }
      recordDecision(change,change.decision!,step==='resume'?'uncertain':'succeeded',step==='resume'?'The project is confirmed. Resume the saved verification.':'');
    }
  }
}
export function launchOperation(w:World,op:string,path:Record<string,string>,body:Record<string,string>) {
  if (!['getSpokePackage','listSpokePackages','planSpokeChange','revealSpokeBootstrap','revealSpokeIdentityAdmin'].includes(op)) return;
  if (op==='listSpokePackages') return ok({items:w.installation.role==='hub'?installers:[]});
  if (op==='getSpokePackage') return ok(installers.find(row=>row.id===path.releaseId));
  if (w.installation.role!=='hub'||path.teamId!==teamId||!w.teams.some(t=>t.id===teamId&&t.role==='owner')) return denied;
  const id=body.action==='launch'?body.name!:(body.spokeId??path.spokeId)!;
  const current=w.spokes.find(item=>item.id===id);
  if (op!=='planSpokeChange') {
    if (!current?.site || current.state!=='succeeded') return missing;
    if (w.scenario==='launch-waiting' || (w.access.ownerReport==='pending' && id==='studio-sandbox' && op==='revealSpokeBootstrap') || current.evidence?.some(e=>e.reference==='first-sign-in-password-retired') && op==='revealSpokeBootstrap') return expired;
    const data={temporaryPassword:'example-only-owner',expiresAt:'2026-12-26T15:39:00Z'};
    return ok(op==='revealSpokeBootstrap'?{...data,username:'owner@studio.example'}:{...data,username:'admin',consoleUrl:current.site+'/admin/master/console/'});
  }
  const launch=body.action==='launch';
  const remove=body.action==='remove';
  if (launch && current) return problem(409,'This workspace already exists.');
  if (!launch && !current) return missing;
  const target=installers.find(row=>row.id===body.packageReleaseId);
  if (!remove&&!target) return missing;
  const connection=w.access.byTeam.get(teamId)?.find(row=>row.id===body.hostingConnectionId && row.status==='verified');
  if (launch && (!connection||!connection.allowedResources?.includes(body.providerWorkspace!))) return denied;
  if (body.action==='update' && current?.packageReleaseId!==body.expectedReleaseId) return expired;
  const placement=body.action==='update' && current?.id==='studio-sandbox' && w.scenario.startsWith('launch-')
    ? originalWorkspace : body.providerWorkspace;
  const label=remove?'Remove workspace':launch?'Launch workspace':'Update workspace';
  const back=base+(launch?'new':id);
  const origin=w.installation.origin;
  const pending:Model['Spoke']={id,name:id,state:'verifying',packageReleaseId:body.packageReleaseId!};
  w.change=submittedDecision(w.installation,time,{id:body.action+'-'+id,scope:{installationId:w.installation.id,teamId,spokeId:id},
    action:body.action+'_private_workspace',back,record:{target:id,submit:label,proof:remove?'Workspace removed.':'Site and identity verified.',
      changes:remove?['Remove the managed project.','Keep the workspace record and its history.']:
        ['Install Platfolio '+target!.version+' in '+(placement??'the original Railway project')+'.',launch?'Create the site and local owner.':'Preserve application pins and persistent volumes.']},
    // The operation page reads the reserved workspace before the provider
    // finishes. Only completion makes the site address available.
    onState:state=>{
      if (!launch) return;
      if (state==='queued' && !w.spokes.some(s=>s.id===id)) w.spokes.push(pending);
      if (state==='cancelled' && w.spokes.includes(pending)) w.spokes.splice(w.spokes.indexOf(pending),1);
    },
    complete:()=>{
      if (current && remove) {current.evidence=[evidence(origin,'workspace-removal','verified','Removed')];delete current.site;}
      else if (current) current.packageReleaseId=target!.id;
      else {
        const result=w.spokes.find(s=>s.id===id) ?? pending;
        result.state='succeeded';
        result.site='https://'+id+'.studio.example';
        if (!w.spokes.includes(result)) w.spokes.push(result);
      }
    }});
  if (remove) w.change.plan.targetConnection='railway';
  if (target) w.change.plan.proposed={...target.pin, releaseId:target.id};
  return ok(w.change.plan,201);
}
