import type { World } from '../entities/world.ts';
import type { Model } from '../../nav/src/server/contracts.ts';
import { denied,empty,missing,ok,problem } from './response.ts';
import { submittedDecision,recordDecision } from './decisions.ts';

const time='2026-12-26T15:24:00Z';
const expiresAt='2027-01-25T15:24:00Z';
const digest='sha256:'+'8'.repeat(64);
const teamId='product-engineering';
const agentScope={teamId,installationId:'studio',appId:teamId+'-studio-web',environment:'staging'};
const release:Model['WorkspaceUpdateRelease']={releaseId:'studio-013',version:'0.1.3',packageDigest:digest,recipeDigest:digest,
  summary:'Refresh the workspace while retaining app pins and data.'};
const installed={...release,releaseId:'studio-012',version:'0.1.2',packageDigest:'sha256:'+'4'.repeat(64)};
export function administration(scenario:string,origin:string) {
  const mode=scenario.slice(6);
  const updates:Model['WorkspaceUpdateAvailability']=mode==='repository'?{deploymentControl:'repository_ci',status:'repository_ci'}:
    mode==='unverified'?{deploymentControl:'unverified',status:'unverified'}:{deploymentControl:'hub_managed',
      status:mode==='upgrade'?'update_available':mode==='binding-required'?'binding_required':mode==='unreachable'?'hub_unavailable':'up_to_date',
      installed,lastCheckedAt:time,...(mode==='upgrade'?{releases:[release]}:{})};
  const pairing:Model['MarketplacePairingReview']={id:'a'.repeat(43),spokeId:'studio-sandbox',hubTeamId:'fractalsynapse',
    workspaceName:'Studio Sandbox',keyFingerprint:digest,reviewDigest:digest,expiresAt,state:mode==='paired'?'approved':'pending'};
  const backup:Model['BackupStatus']={policy:{enabled:mode!=='empty',cadenceMinutes:1440,retentionDays:14,coverage:[],storageConnectionId:'studio-recovery'},
    coverage:mode==='empty'?[]:['Workspace configuration','Local identities','Vault data','Managed app volumes'],
    gaps:mode==='overdue'?[{code:'precondition_failed',message:'Storage unreachable. The last verified point is retained.'}]:[],
    ...(mode!=='empty'?{lastVerifiedAt:mode==='overdue'?'2026-12-22T14:00:00Z':time}:{})};
  const points:Model['RestorePoint'][]=mode==='empty'?[]:['latest','previous'].map((id,index)=>({
    id,scope:{installationId:'studio'},status:index && mode==='invalid'?'invalid':'verified',capturedAt:index?'2026-12-24T12:00:00Z':time,
    retainedUntil:expiresAt,schemaVersion:'4',dataScopes:backup.coverage,
    evidence:[{source:'platfolio',observedAt:time,result:index&&mode==='invalid'?'failed':'verified',reference:'studio-recovery',freshness:'current',
      link:{rel:'owner-recovery-runner',href:origin+'/dashboard/administration/recovery?inspect=owner'}}]}));
  const grants:Model['AgentGrant'][]=mode==='agents'?[]:[{id:'gr-061',scope:{...agentScope},state:'active',authentication:'api_key',name:'Deployment assistant',
    clientId:'assistant',capabilities:['listDeployments','getOperation'],expiresAt}];
  const keys:Model['AgentApiKey'][]=[];
  return {runner:undefined as undefined | {owner:string;point:string;verifiedAt:string;serving:string;recovered?:string;identity?:boolean;worker?:boolean},
    observation:undefined as import("./owner-observation.ts").Observation|undefined,mode,updates,pairing,backup,points,grants,keys,visited:new Set<string>(),step:mode};
}

export function administrationOperation(w:World,op:string,path:Record<string,string>,body:Record<string,string>,request:Request) {
  const a=w.admin;
  const scope={installationId:w.installation.id,teamId};
  const isOwner=w.teams.some(t=>t.id===teamId && t.role==='owner');
  const base='/dashboard/administration';
  if (op==='listWorkspaceIntegrationDefaults') return w.installation.role==='spoke' && w.owner?ok({items:w.store.pins.filter(pin=>pin.scope==='workspace')}):denied;
  if (op==='getMarketplacePairingReview'||op==='approveMarketplacePairing') {
    if (w.installation.role!=='hub'||a.pairing.id!==path.pairingId||path.teamId!==a.pairing.hubTeamId) return missing;
    if (!w.teams.some(t=>t.id===path.teamId&&t.role==='owner')) return denied;
    if (op==='approveMarketplacePairing') {
      if (body.reviewDigest!==a.pairing.reviewDigest||a.pairing.state!=='pending') return problem(409,'Review the current pairing.');
      a.pairing.state='approved';
    }
    return ok(a.pairing);
  }
  if (['listAgentGrants','getAgentGrant','planAgentGrant','listAgentApiKeys','issueAgentApiKey','revokeAgentApiKey'].includes(op)) {
    if (!isOwner||path.teamId!==teamId) return denied;
    if (op==='listAgentGrants') return ok({items:a.grants,keyManagement:true});
    const grant=a.grants.find(g=>g.id===(path.agentGrantId??body.grantId));
    if (op==='planAgentGrant') {
      const revoke=body.action==='revoke';
      if (revoke && !grant) return missing;
      const name=grant?.name??body.clientName!;
      const action=revoke?'Revoke grant':'Authorize agent';
      const id=grant?.id??'grant-'+w.revision;
      w.change=submittedDecision(w.installation,time,{id:'review-'+id,scope:{...agentScope},action:'grant_agent',
        back:'/dashboard/teams/product-engineering/settings?agent=access',record:{target:name,submit:action,proof:action+' verified.',
          changes:[action+' for Studio Web staging.',revoke?'Invalidate all keys for this grant.':'Read deployment status. Applying changes requires human approval.']},
        complete:()=>{
          if (revoke && grant) {grant.state='revoked';a.keys.filter(k=>k.grantId===id).forEach(k=>k.state='revoked');}
          else a.grants.push({id,name,clientId:'assistant',authentication:'api_key',scope:{...agentScope},
            state:'active',capabilities:['listDeployments','getOperation'],expiresAt});
        }});
      return ok(w.change.plan,201);
    }
    if (!grant) return missing;
    if (op==='getAgentGrant') return ok(grant);
    if (op==='listAgentApiKeys') return ok({items:a.keys.filter(k=>k.grantId===grant.id)});
    if (op==='issueAgentApiKey') {
      if (grant.state!=='active'||body.expiresAt!>grant.expiresAt) return denied;
      const metadata:Model['AgentApiKey']={id:'key-'+w.revision,grantId:grant.id,label:body.label!,
        audience:body.audience as 'mcp'|'rest',expiresAt:body.expiresAt!,state:'active'};
      a.keys.push(metadata);
      return ok({metadata,credential:'design-only-credential-'+metadata.id},201);
    }
    const key=a.keys.find(k=>k.id===path.agentApiKeyId && k.grantId===grant.id);
    if (!key) return missing;
    key.state='revoked';
    return empty;
  }
  if (op==='getSpokeBackupStatus' && w.scenario.startsWith('setup-'))
    return w.owner && w.installation.role==='spoke' && w.owner.setup.currentStep==='ready' ? ok(a.backup) : denied;
  if (!w.owner || !w.scenario.startsWith('admin-')) return;
  if (op==='getWorkspaceUpdates') return ok(a.updates);
  if (op==='planWorkspaceUpdate') {
    if (a.updates.status!=='update_available' || body.releaseId!==release.releaseId || body.packageDigest!==release.packageDigest ||
      body.expectedReleaseId!==installed.releaseId || body.expectedPackageDigest!==installed.packageDigest) return problem(409,'Review the latest installer.');
    w.change=submittedDecision(w.installation,time,{id:'update-studio',scope,action:'update_private_workspace',back:base,
      record:{target:'Fractal Studio',submit:'Update workspace',changes:['Install Platfolio '+release.version+'.',release.summary!],proof:'Workspace ready.'},
      complete:()=>{a.updates={deploymentControl:'hub_managed',status:'up_to_date',installed:release,lastCheckedAt:time};}});
    return ok(w.change.plan,201);
  }
  if (op==='getSpokeBackupStatus') return ok(a.backup);
  if (op==='listSpokeRestorePoints') return ok({items:a.points});
  if (op==='planSpokeRestore') {
    const point=a.points.find(item=>item.id===body.restorePointId);
    if (point?.status!=='verified'||body.recoveryTargetId!=='studio-recovery') return problem(409,'Verify the point and target.');
    w.change=submittedDecision(w.installation,time,{id:'recover-'+point.id,scope,action:'restore_private_workspace',back:base+'/recovery',
      record:{target:'Studio Sandbox',submit:'Review recovery',changes:['Verify the backup inventory.','Restore to a separate target.'],proof:'Target verified.'},
      complete:()=>{a.step='cutover';}});
    w.change.plan.restorePointId=point.id;
    w.change.plan.evidence=[...point.evidence!,{reference:point.id,observedAt:point.capturedAt,source:'platfolio',result:'verified',freshness:'current'}];
    return ok(w.change.plan,201);
  }
  if (op==='setFederation'||op==='setSpokeBackupPolicy'||op==='setBackupPolicy') {
    const federation=op==='setFederation';
    if (!federation && request.headers.get('if-match')!=='"'+w.revision+'"') return problem(412,'Review the current policy.');
    if (op==='setBackupPolicy' && (!isOwner || path.teamId!==teamId)) return denied;
    const change=submittedDecision(w.installation,time,{id:op+'-'+w.revision,scope,action:op,back:federation?base+'?view=sign-in':base+'/recovery',
      record:{target:federation?'Workspace sign-in':'Backup policy',submit:'Save',proof:'Settings verified',
        changes:federation?['Update hub sign-in.','Keep local sign-in available.']:['Check backup storage.','Retain previous verified copies.']},
      complete:()=>{
        if (federation) Object.assign(w.account.federation,{enabled:!!body.enabled,status:body.enabled?'ready':'disabled'});
        else {
          a.backup.policy=body as unknown as Model['BackupPolicy'];
          a.backup.lastVerifiedAt=time;a.backup.gaps=[];
        }
      }});
    w.change=change;
    return ok(recordDecision(change,change.decision!,'applying'),202);
  }
}
