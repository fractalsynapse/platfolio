import { createHash } from 'node:crypto';
import type { Model } from '../../nav/src/server/contracts.ts';
import type { World } from '../entities/world.ts';
import { submittedDecision,recordDecision } from './decisions.ts';
import { denied,missing,ok,problem } from './response.ts';

const time='2026-12-26T15:24:00Z';
const digest=(key:string)=>'sha256:'+createHash('sha256').update(key).digest('hex');
type Pin=Model['IntegrationActivation'];
type Release=Model['IntegrationPackageRelease'];
const sdk='^1.0.0';
const hub=new Set(['github','railway']);
export function store(scenario:string,integrations:Model['Integration'][],installation:Model['Installation']) {
  const [,place,provider,...step]=scenario.split('-');
  const mode=step.join('-');
  const spoke=installation.role==='spoke';
  const teamId=spoke?'product-engineering':'fractalsynapse';
  const platformId=teamId+'-workbench';
  const publicCatalog=scenario.startsWith('store-public-all-');
  const pins:Pin[]=[];
  const releases=new Map<string,Release[]>();
  const candidates:Model['StagingIntegrationCandidateRelease'][]=[];
  const validations=new Map<string,Model['IntegrationPackageValidation']>();
  if (scenario.startsWith('store-')) {
    integrations.push(
      {id:'codex',name:'Codex',readiness:'pilot',category:'support_ai',capabilities:['Prepare support drafts','Review requested actions']},
      {id:'server',name:'Server',readiness:'available',category:'hosting',capabilities:['Register a Linux host','Verify deployment runners']},
      {id:'northline',name:'Northline DNS',readiness:'pilot',category:'dns_domains',capabilities:['Manage DNS records for selected zones']});
    if ((!publicCatalog && mode==='hub')||mode==='browse' && place==='hub') integrations.splice(0,integrations.length,...integrations.filter(item=>hub.has(item.id)));
    if (!publicCatalog && mode==='private') integrations.splice(0,integrations.length,...integrations.filter(item=>!hub.has(item.id)));
    for (const item of integrations) {
      const name=item.id==='northline'?'@northline/dns':'@platfolio/'+item.id;
      const publisher=item.id==='northline'?'Northline Labs':'Fractal Synapse';
      item.maintainer=publisher;
      // A missing catalog release and a visible release restricted to spokes
      // have different recovery paths. Reuse the reviewed Northline version.
      const versions=item.id==='northline' && scenario==='store-hub-northline-unavailable' ? []
        : item.id==='northline' && ['store-hub-northline-blocked','store-hub-github-enable'].includes(scenario) ? ['0.9.2']
        : (publicCatalog||mode==='official'||mode==='public') ? ['1.3.0'] : ['1.4.0','1.3.0','1.2.0'];
      const available=versions.map((version):Release=>({id:item.id+'-'+version,version,package:name,
        publisher,sdk,publishedAt:time,placement:hub.has(item.id)?'hub_and_spokes':'spokes_only',
        capabilities:item.capabilities,bundleDigest:digest(name+version)}));
      releases.set(item.id,available);
      if (provider!==item.id && !(provider==='all' && (spoke||hub.has(item.id)))) continue;
      if (['enable','enable-app','review','choose','blocked','unavailable'].includes(mode)) continue;
      const pin=available[mode==='updated'?0:1]??available[0]!;
      pins.push({id:item.id+'-pin',package:name,version:pin.version,releaseId:pin.id,bundleDigest:pin.bundleDigest,
        scope:!spoke?'team':mode==='inherited'||mode==='defaults'&&item.id==='railway'?'workspace':'platform',
        ...(spoke?{platformId:mode==='independent'&&item.id==='cloudflare'?teamId+'-studio-workbench':platformId}:{}),
        state:['disabled','masked','restore'].includes(mode)?'disabled':mode==='withdrawn'?'blocked':'enabled',
        ...(mode==='withdrawn'?{blocker:'Release withdrawn. Review a replacement before running new tasks.'}:{}),
        revision:2,observedAt:time,...(available[2]?{rollbackReleaseId:available[2].id}:{})});
    }
    if (mode==='verified'||mode==='paused') {
      const release=releases.get('server')![0]!;
      const commit='c'.repeat(40),receiptId='staging-01';
      candidates.push({package:release.package,version:release.version,bundleDigest:release.bundleDigest,releaseId:release.id,
        candidate:{channel:'staging_candidate',receiptId,installationId:installation.id,teamId,commit,validationRunId:'1041',validationAttempt:1,
          buildRunId:'1042',buildAttempt:1,manifestDigest:digest('manifest'),tarballDigest:digest('archive')},
        candidateCompatibility:{sdk,capabilities:release.capabilities,permissions:['runner:upgrade']},
        delivery:{operationId:'staging-server',receiptId,commit,state:mode==='verified'?'verified':'blocked',
          ...(mode==='paused'?{firstBlocker:{code:'precondition_failed',message:'Runner offline. Reconnect the host before continuing.'}}:{})}});
    }
  }
  const visibility=publicCatalog?mode:'catalog';
  return {visibility,mode,teamId,pins,releases,validations,candidates,platformId};
}

export type Browse='catalog'|'hub'|'private'|'official'|'hub-selection'|'private-selection';

export function visibleIntegration(w:World,id:string) {
  const filter=w.store.visibility;
  return filter==='catalog' || (filter==='hub' && hub.has(id)) || (filter==='private' && !hub.has(id));
}

// Simulate a change in the available public catalog while the visitor
// still has its previous results mounted. A new list read is required.
export function catalogEvent(w:World,event:string) {
  const before=event==='private'?'private':'catalog';
  if (w.installation.role!=='hub' || w.scenario!=='store-public-all-'+before ||
      w.store.visibility!==before || !['private','hub-selection','private-selection'].includes(event) ||
      w.integrations.length!==6 || w.store.releases.get('github')?.[0]?.version!=='1.3.0') return false;
  w.store.visibility=event==='private'?'catalog':event.split('-')[0]!;
  return true;
}

export function storeOperation(w:World,op:string,path:Record<string,string>,body:Record<string,string>) {
  const {releases,validations,pins,mode,teamId,candidates}=w.store;
  if (op==='listIntegrationPackageReleases') return ok({items:releases.get(path.integrationId!)??[]});
  if (op==='getIntegrationPackageRelease') return ok(releases.get(path.integrationId!)?.find(row=>row.id===path.releaseId));
  if (!['listIntegrationActivations','listStagingIntegrationCandidates','planIntegrationActivation','validateIntegrationPackage'].includes(op)) return;
  const team=w.teams.find(t=>t.id===path.teamId);
  if (!team) return missing;
  if (op==='listIntegrationActivations') return ok({items:team.id===teamId?pins:[]});
  if (team.role!=='owner'||team.id!==teamId) return denied;
  if (op==='listStagingIntegrationCandidates') return ok({items:candidates});
  const spoke=w.installation.role==='spoke';
  const pkg=body.package!;
  const version=body.version!;
  if (op==='validateIntegrationPackage') {
    if (!spoke) return denied;
    if (version==='0.8.0') {
      const error=problem(422,'Unsupported integration SDK');
      return {status:422,data:{...error.data,detail:'Unsupported integration SDK. Choose a compatible release.'}};
    }
    const key=pkg+'@'+version;
    const item:Model['IntegrationPackageValidation']={id:'package-'+validations.size,package:pkg,version,
      tarballIntegrity:'sha512-'+createHash('sha512').update(key).digest('base64'),bundleDigest:digest(key),
      sdk,capabilities:['Manage DNS records in an approved zone'],expiresAt:'2099-01-01T00:00:00Z'};
    validations.set(item.id,item);
    return ok(item,201);
  }
  const {action,platformId}=body;
  const platform=w.apps.find(app=>app.teamId===team.id && app.id===platformId);
  if (spoke?!platform:!!platformId) return missing;
  const pin=pins.find(row=>row.package===pkg && row.platformId===platformId);
  const inherited=pin?.scope==='workspace';
  const revision=Number(body.expectedRevision);
  if ((inherited?0:pin?.revision??0)!==revision) return problem(409,'Review the current integration release.');
  if (!pin && action!=='enable') return missing;
  const validation=validations.get(body.validationId!);
  const source=action==='disable'?pin:validation??[...releases.values()].flat().find(item=>item.id===body.releaseId);
  if (!source || source.package!==pkg || (action==='rollback' && pin?.rollbackReleaseId!==source.id)) return missing;
  if (!spoke && (!hub.has(pkg.split('/')[1]!) || validation)) return denied;
  const label=action==='disable'?'Disable':action==='rollback'?'Roll back':action==='update'?'Update':'Enable';
  const scope=platform?.displayName??team.displayName;
  const releaseId='releaseId' in source?source.releaseId:source.id;
  const change=submittedDecision(w.installation,time,{
    id:'integration-'+action+'-'+releaseId,scope:{installationId:w.installation.id,teamId,...(platformId?{appId:platformId}:{})},
    action:action+'_integration',back:'/dashboard/teams/'+team.slug+'/marketplace?view=installed',
    record:{target:pkg+' · '+scope,submit:label+' integration',proof:'Verified '+pkg+' for '+scope,
      changes:[label+' '+pkg+'@'+source.version+' for '+scope+'.',action==='disable'?'Pause dependent tasks. Keep the connection and stored release.':
        (pin?'Current version '+pin.version+'. ':'')+'Provider access remains separate. Bundle '+source.bundleDigest]},
    ...(mode==='incompatible'&&source.version==='1.4.0'?{blocker:'Candidate unavailable. The current version stays active.'}:{}),
    current:()=>!pin || pin.revision===(inherited?2:revision),
    complete:()=>{
      const row:Pin={id:pin?.id??releaseId+'-pin',package:pkg,version:source.version,releaseId,bundleDigest:source.bundleDigest,
        scope:platformId?'platform':'team',...(platformId?{platformId}:{}),state:action==='disable'?'disabled':'enabled',
        revision:revision+1,observedAt:time,...(pin && pin.releaseId!==releaseId?{rollbackReleaseId:pin.releaseId}:{})};
      if (pin) pins.splice(pins.indexOf(pin),1,row);
      else pins.push(row);
    }});
  w.change=change;
  return ok(change.plan,201);
}

export function startStoreReview(w:World) {
  if (!w.scenario.startsWith('store-')) return;
  const {teamId,mode,candidates,pins,platformId,releases}=w.store;
  const id=w.scenario.split('-')[2]!;
  const scope={installationId:w.installation.id,teamId};
  const back='/dashboard/teams/'+teamId+'/marketplace?view=installed';
  if (mode==='disconnect') {
    const connection=w.access.byTeam.get(teamId)?.find(row=>row.id===id);
    if (!connection) return;
    w.change=submittedDecision(w.installation,time,{id:'disconnect-cloudflare',action:'disconnect_integration',scope,back,
      record:{target:'Cloudflare · studio.example',submit:'Disconnect Cloudflare',
        changes:['Stop writing records to studio.example.','Keep existing DNS records and the installed release.'],proof:'The token was removed.'},
      complete:()=>{connection.status='revoked';}});
  } else if (candidates.length) {
    const delivery=candidates[0]!.delivery!;
    const change=submittedDecision(w.installation,time,{id:delivery.operationId,action:'stage_integration',scope,back,
      record:{target:'Server · Staging',submit:'Verify delivery',changes:['Check fleet registration.','Check the rehearsal workspace.'],proof:'Staging delivery verified.'},
      complete:()=>{delivery.state='verified';delete delivery.firstBlocker;}});
    w.change=change;
    recordDecision(change,change.decision!,mode==='paused'?'failed':'succeeded',delivery.firstBlocker?.message);
  } else if (['disable','disable-app','enable-app','rollback','incompatible','update','restore','review'].includes(mode)) {
    const action=mode.startsWith('disable')?'disable':mode==='rollback'?'rollback':['incompatible','update'].includes(mode)?'update':'enable';
    const pin=pins[0];
    const release=releases.get(id)![action==='rollback'?2:action==='disable'||mode==='restore'?1:0]!;
    storeOperation(w,'planIntegrationActivation',{teamId},{action,package:release.package,releaseId:release.id,
      ...(w.installation.role==='spoke'?{platformId}:{}),expectedRevision:String(pin?.revision??0)});
  }
}
