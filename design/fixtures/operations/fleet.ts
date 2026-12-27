import type { Model } from '../../nav/src/server/contracts.ts';
import type { World } from '../entities/world.ts';
import { ok, missing, problem } from './response.ts';

const time = '2026-12-26T15:24:00Z';
const digest = 'sha256:'+'a'.repeat(64);
const teamId = 'fractalsynapse';
const integrationReleaseId='server-1';
export function fleet(installation:Model['Installation'], scenario:string) {
  const scope: Model['ServerRunnerIssuerScope'] = {installationId:installation.id,installationRole:installation.role,teamId};
  const hub = {hubId:'hub',teamId};
  const host:Model['ServerRunnerHost'] = {hostname:'studio-node-01',distribution:'debian',distributionVersion:'12',
    architecture:'x86_64',runnerVersion:'1.0.0',workspaceDomain:'studio.example'};
  const registration: Model['ServerRunnerRegistration'] = {
    runnerId:'studio-node-02',scope:hub,host:{...host,hostname:'studio-node-02',workspaceDomain:'sandbox.example'},
    submittedAt:time,state:'pending',reviewDigest:digest,keyFingerprint:'SHA256:'+'b'.repeat(43),
    preflight:{service:'passed',compose:'passed',storage:'passed',registry:'passed',ingress:'passed'},
  };
  const runners:Model['ServerRunner'][] = [{id:host.hostname,scope:hub,host,bindingRevision:1,approvedAt:time,
    keyFingerprint:'SHA256:'+'a'.repeat(43),workspaceCount:0,canLaunch:true,
    state:scenario==='runner-checking'?'checking':scenario==='runner-offline'?'offline':'ready'}];
  if (runners[0]!.state==='ready') Object.assign(runners[0]!,{preflight:registration.preflight,lastHeartbeatAt:time});
  else runners[0]!.canLaunch=false;
  const policy:Model['ServerRunnerTlsPolicy'] = {scope,revision:1,dnsChoices:[],
    defaultPreference:{mode:'existing_certificate',certificateSlot:'studio',keySlot:'studio-key'}};
  const fabric:Model['ServerFabric'] = {id:'studio',scope,revision:1,runnerCount:0,
    settings:{name:'Studio network',network:'lan',privateRanges:['10.42.0.0/16']}};
  const target:Model['ServerRunnerProfileTarget'] = {targetId:'studio-node-01',scope,fabricId:fabric.id,label:host.hostname,
    hostname:host.hostname,privateAddress:'10.42.0.12',workspaceDomain:host.workspaceDomain,
    issuer:'https://hub.example',api:'https://hub.example',package:{integrationReleaseId,bundleDigest:digest,descriptorDigest:digest,
      platform:'debian-x86_64',launcher:'https://hub.example/launcher',launcherDigest:digest,artifact:'https://hub.example/package',
      artifactDigest:digest,publisherKeyId:'example',protocol:'server-runner-profile-v1'},
    tls:policy.defaultPreference,tlsSource:'team_default',tlsPolicyRevision:1,tlsOverrideRevision:0};
  const rollout:Model['ServerRunnerRollout'] = {id:'studio',scope,planId:'studio',fabricId:fabric.id,revision:1,
    state:'succeeded',currentWave:1,waves:[[target.label]],targets:[{target,state:'ready'}]};
  const servers:Model['SharedServerFleetServer'][] = [{id:host.hostname,hostname:host.hostname,bindingRevision:1,state:'ready'}];
  const inventory:Model['SharedServerFleet'] = {id:'studio',revision:1,mode:'owner',servers,awaitingApproval:[]};
  const update: Model['SharedServerFleetRollout'] = {id:'update',revision:1,servers,
    desiredRelease:{integrationReleaseId,version:'1.0.0',bundleDigest:digest,nativeDescriptorDigest:digest,proxyDigest:digest,protocol:'server-runner-profile-v1'}};
  const certificates: Model['SharedServerFleetCertificates'] = {asOf:time,expiresThrough:'2027-01-25T15:24:00Z',snapshotDigest:digest,
    eligibleCount:1,items:[{bindingId:'studio',runnerId:host.hostname,hostname:host.workspaceDomain,status:'expiring',renewal:'manual_hub'}]};
  const details:Model['SharedServerFleetPlan']={planId:'delegate',detailsDigest:digest,fleetId:'studio',revision:1,
    intent:{action:'offer_delegation',expectedRevision:1,consumer:{installationId:'studio',installationRole:'spoke',teamId:'product-engineering'}},
    affectedWorkloads:[],blockers:[]};
  const plan:Model['Plan'] = {id:details.planId,digest,scope:{installationId:installation.id,teamId},action:'offer_delegation',approval:'human',
    expiresAt:'2099-01-01T00:00:00Z',blockers:[],changes:['Offer fleet access to Product Engineering.'],
    integrationContribution:{namespace:'server',integrationReleaseId,detailsDigest:digest,details:{rel:'details',href:installation.origin+'/dashboard/teams/fractalsynapse/connections/server-runners/reviews/delegate'}}};
  inventory.desiredRelease=update.desiredRelease;
  return {approval:undefined as Model['Approval']|undefined,job:undefined as Model['Operation']|undefined,policy,registration,runners,fabric,rollout,inventory,certificates,update,details,plan};
}

export function fleetOperation(w:World, operation:string, path:Record<string,string>, body:Record<string,string>) {
  const f = w.fleet;
  if (!w.teams.some(t=>t.id===teamId && t.role==='owner')) return;
  if (operation==='getOperation' && f.job && path.operationId===f.job.id) return ok(f.job,202);
  const stale = problem(409,'Review the current fleet revision.');
  if (path.planId===f.plan.id) {
    if (operation==='getPlan') return ok(f.plan);
    if (operation==='getSharedServerFleetPlan') return path.teamId===teamId ? ok(f.details) : missing;
    if (body.digest!==f.plan.digest || f.details.revision!==f.inventory.revision) return stale;
    if (operation==='approvePlan') {
      f.approval={id:'delegate-'+w.revision,planId:f.plan.id,digest:f.plan.digest,expiresAt:f.plan.expiresAt};
      return ok(f.approval);
    }
    if (operation==='applyPlan') {
      const {consumer,action,delegationId}=f.details.intent;
      if (!f.approval || f.approval.id!==body.approvalId) return stale;
      const delegations=f.inventory.delegations??=[];
      if (action==='offer_delegation' && consumer) {
        delegations.push({id:'offer-'+w.revision,state:'awaiting_acceptance',consumer,revision:1});
      } else {
        const existing=delegations.find(d=>d.id===delegationId);
        if (!existing) return missing;
        existing.state='revoked';
        existing.revision++;
      }
      f.inventory.revision++;
      const id='fleet-'+w.revision;
      f.job={id,scope:f.plan.scope,action,state:'succeeded',createdAt:time,evidence:[],blockers:[],
        link:{rel:'fleet-access',href:w.installation.origin+'/dashboard/teams/'+teamId+'/connections/server-runners/access'}};
      return ok(f.job,202);
    }
  }
  if (path.teamId!==teamId) {
    if (operation==='listServerFabrics' && w.teams.some(t=>t.id===path.teamId && t.role==='owner')) return ok({items:[]});
    return;
  }
  const runner=f.runners.find(r=>r.id===path.runnerId);
  const registration=f.registration;
  switch(operation) {
    case 'getSharedServerFleet': return w.scenario.startsWith('runner-') ? missing : ok(f.inventory);
    case 'listSharedServerFleetCertificates': return ok(f.certificates);
    case 'listSharedServerFleetDelegationOffers': return ok({items:[]});
    case 'planSharedServerFleetChange': {
      const intent=body as unknown as Model['SharedServerFleetChange'];
      if (intent.expectedRevision!==f.inventory.revision) return stale;
      if (intent.action!=='offer_delegation' && intent.action!=='revoke_delegation') return;
      f.details.intent=intent;
      f.details.revision=f.inventory.revision;
      f.approval=undefined;
      f.plan.action=intent.action;
      f.plan.digest='sha256:'+w.revision.toString(16).padStart(64,'0');
      f.plan.changes=[intent.consumer?'Offer fleet access to '+intent.consumer.teamId+'.':'Revoke fleet access.'];
      return ok(f.plan,201);
    }
    case 'getSharedServerFleetRollout': return path.rolloutId===f.update.id ? ok(f.update) : missing;
    case 'listServerRunners': return ok({items:f.runners});
    case 'getServerRunner': return ok(runner);
    case 'listServerRunnerRegistrations': return ok({items:[registration]});
    case 'getServerRunnerRegistration': return path.runnerId===registration.runnerId ? ok(registration) : missing;
    case 'decideServerRunnerRegistration': {
      if (path.runnerId!==registration.runnerId) return missing;
      if (registration.state!=='pending' || body.expectedDigest!==registration.reviewDigest) return problem(409,'Refresh this registration.');
      if (body.action==='approve') {
        if (body.keyFingerprint!==registration.keyFingerprint) return problem(422,'Check the fingerprint on the server.');
        registration.state='approved';
        f.runners.push({id:registration.runnerId,host:registration.host,scope:registration.scope,keyFingerprint:registration.keyFingerprint,
          approvedAt:time,state:'checking',bindingRevision:1,canLaunch:false,workspaceCount:0});
      } else {
        registration.state='rejected';
        registration.reason=body.reason!;
      }
      return ok(registration);
    }
    case 'getServerRunnerTlsOverride':
      // A directly registered hub runner has no managed profile binding.
      if (w.scenario.startsWith('runner-') || runner?.id===f.registration.runnerId) return missing;
      return runner ? ok({scope:f.policy.scope,runnerId:runner.id,bindingRevision:1,
      revision:0,teamRevision:f.policy.revision,source:'team_default',override:null,desired:f.policy.defaultPreference}) : missing;
    case 'getServerRunnerTlsPolicy': return ok(f.policy);
    case 'setServerRunnerTlsPolicy':
      if (Number(body.expectedRevision)!==f.policy.revision) return problem(412,'The policy changed. Reload the page.');
      f.policy.defaultPreference=body.preference as unknown as Model['ServerRunnerTlsPreference'];
      f.policy.revision++;
      return ok(f.policy);
    case 'listServerRunnerDiscovery': return ok({defaultFabricId:f.fabric.id,items:[]});
    case 'listServerFabrics': return ok({items:[f.fabric]});
    case 'getServerFabric': return path.fabricId===f.fabric.id ? ok({fabric:f.fabric,members:[]}) : missing;
    case 'getServerRunnerRollout': return path.rolloutId===f.rollout.id ? ok(f.rollout) : missing;
  }
}
