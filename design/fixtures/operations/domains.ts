import { createHash } from 'node:crypto';
import type { Model } from '../../nav/src/server/contracts.ts';
import type { World } from '../entities/world.ts';
import { missing,ok,problem,denied } from './response.ts';
import { changeFor } from './lifecycle.ts';

type Domain=Model['Domain'];
type Phase='pending'|'issuing'|'ready'|'failed';
const time='2026-12-26T15:24:00Z';
const provider='studio.host.example';
function record(service:string, hostname:string, phase:Phase):Domain {
  const ready=phase==='ready';
  const dns=ready || phase==='issuing'?'verified':phase==='failed'?'failed':'pending';
  const status=dns==='failed'?'action_needed':dns;
  const zone=hostname.split('.').slice(1).join('.');
  return {id:'record-'+hostname,hostname,service,dns,https:ready?'ready':'pending',endpoint:ready?'verified':'pending',
    ...(service==='site' && {identityVerified:ready}),records:[
      {type:'CNAME',name:hostname.split('.')[0]!,zone,fullName:hostname,value:provider,status},
      {type:'TXT',name:'_verify',zone,fullName:'_verify.'+hostname,value:'platfolio-verification-example',status}],
    evidence:[{observedAt:time,freshness:'current',source:'provider',result:ready?'verified':phase==='failed'?'failed':'pending'}]};
}
export function domains(scenario:string) {
  const mode=scenario.replace(/^domains-(secondary-)?/,'');
  const workspace=mode.startsWith('workspace-');
  const hostname=workspace?'studio.example.test':mode==='starter'?'starter.studio.example':'preview.studio.example';
  const phase=mode.endsWith('issuing')?'issuing':mode.endsWith('failed') || mode==='wrong-zone'?'failed':
    ['workspace-manual','workspace-records','records','delegation','manual','provider-review','review','authorize','needed'].includes(mode)?'pending':'ready';
  const items:Domain[]=['add','workspace-add','railway','missing'].includes(mode)?[]:[record(workspace?'site':'web',hostname,phase)];
  return {history:[] as string[],observation:undefined as string|undefined,mode,items,workspace,hostname,service:workspace?'site':'web',provider:mode==='changed' || scenario.startsWith('domains-secondary-')?'Secondary DNS':'Cloudflare',
    pending:undefined as undefined|{digest:string;complete:()=>void}};
}
export function settleDomain(w:World) {
  const {pending}=w.domains;
  if (pending && pending.digest===w.change?.plan.digest && w.change.operation?.state==='succeeded') {
    pending.complete();
    w.domains.pending=undefined;
  }
}
export function advance(row:Domain) {
  if (row.endpoint!=='verified' && row.dns!=='failed') {
    Object.assign(row,record(row.service,row.hostname,row.dns==='verified'?'ready':'issuing'));
  }
}
// App checks read provider observations. Workspace checks issue their own
// probe and must never consume this app-only event.
export function observeAppDomain(w:World,phase:string) {
  const d=w.domains;
  const row=d.items[0];
  if (d.workspace || d.items.length!==1 || !row || row.hostname!=='preview.studio.example' ||
      row.service!=='web' || !['domains-manual','domains-records','domains-issuing'].includes(w.scenario) || row.endpoint!=='pending' ||
      !w.teams.some(t=>t.id==='product-engineering' && t.role==='owner')) return false;
  if (phase==='issuing' ? !['manual','records'].includes(d.mode) || row.dns!=='pending' :
      phase!=='ready' || d.mode!=='issuing' || row.dns!=='verified' || row.https!=='pending') return false;
  advance(row);
  d.mode=phase==='issuing'?'issuing':'reachable';
  return true;
}
export function domainOperation(w:World,operation:string,path:Record<string,string>,body:Record<string,string>) {
  const d=w.domains;
  const workspace=!!path.spokeId;
  const {teamId,appId,environment,spokeId}=path;
  const team=w.teams.find(t=>t.id===teamId);
  if (!team || (workspace && (teamId!=='fractalsynapse' || !w.spokes.some(s=>s.id===spokeId)))) return missing;
  const scope:Model['Scope']={installationId:w.installation.id,teamId:team.id,...(workspace?{spokeId:spokeId!}:{appId:appId!,environment:environment!})};
  if (operation==='getHostingMappings') {
    const mapping:Model['EnvironmentHostingMappings']={revision:'1',issues:[],mappings:{
      definitionDigest:'sha256:'+'a'.repeat(64),connectionId:'railway',services:[{service:'web',runtime:'container',exposure:'https',containerPort:3000,inputs:[],volumes:[]}]}};
    return ok(mapping);
  }
  const starter=d.mode==='starter';
  const target=starter?'product-engineering-starter-web':'product-engineering-studio-workbench';
  if (workspace!==d.workspace || (workspace?spokeId!=='studio-sandbox':appId!==target || environment!==(starter?'production':'staging'))) return missing;
  const {items,service}=d;
  if (operation==='listDomains' || operation==='listSpokeDomains') {
    const url='https://'+provider;
    const active=items.find(row=>row.endpoint==='verified');
    const page:Model['DomainPage']={items,providerAddresses:[{service,url,https:'ready',observedAt:time}],
      activeAddresses:[active?{service,url:'https://'+active.hostname,source:'custom'}:{service,url,source:'provider'}]};
    if (operation==='listDomains' && team.role==='owner' && w.scenario.startsWith('domains-') &&
        ['wrong-zone','missing','managed','needed','failed','review','verified','manual','delegation',
         'return','provider-review','choose','changed','switch','authorize'].includes(d.mode)) {
      page.dnsChoice={mode:d.mode as NonNullable<Model['DomainPage']['dnsChoice']>['mode'],
        hostname:d.hostname,provider:d.provider};
    }
    return ok(page);
  }
  if (team.role!=='owner') return denied;
  if (operation==='probeDomain' || operation==='probeSpokeDomain') {
    const row=items.find(r=>r.id===body.domainId);
    if (!row) return missing;
    advance(row);
    if (workspace && row.endpoint==='verified' && row.identityVerified && row.https==='ready')
      w.spokes.find(s=>s.id===spokeId)!.site='https://'+row.hostname;
    const id='verify-dns-'+w.revision;
    const job:Model['Operation']={id,scope,action:workspace?'probe_workspace_domain':'probe_app_domain',createdAt:time,
      state:'succeeded',cancellable:false,retryable:false,evidence:row.evidence!,blockers:[],
      link:{rel:'operation',href:w.installation.origin+'/dashboard/operations/'+id}};
    w.deployments.operations.set(id,job);
    return ok(job,202);
  }
  const remove=body.action==='detach';
  const hostname=body.hostname?.trim().toLowerCase();
  const current=items.find(r=>r.hostname===hostname);
  if (!hostname || !/^(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/.test(hostname) || (current && body.action==='attach')) {
    return problem(409,'Check the hostname and existing records.');
  }
  if (remove && (!current || current.id!==body.currentDomainId)) return missing;
  const id=workspace?'domain-studio-sandbox':remove?'remove-domain-studio-workbench-staging':'domain-studio-workbench-staging';
  const change=changeFor('review-'+id,w.installation,time)!;
  const action=body.action==='activate'?'Activate':remove?'Detach':'Attach';
  change.summary=action+' '+hostname;
  const plan=change.plan;
  plan.scope=scope;
  plan.action=body.action+(workspace?'_workspace_domain':'_app_domain');
  plan.changes=[change.summary+' for '+body.service+'.',remove?'Keep the provider address available.':'Verify DNS ownership and HTTPS before directing traffic.'];
  plan.digest='sha256:'+createHash('sha256').update(JSON.stringify([plan.changes,scope,w.revision])).digest('hex');
  if (appId) change.environment=w.deployments.environments.get(appId)?.find(row=>row.name===environment) ?? change.environment;
  w.change=change;
  d.pending={digest:plan.digest,complete:()=>{
    if (current && remove) items.splice(items.indexOf(current),1);
    else if (!current) items.push(record(body.service!,hostname,'pending'));
  }};
  return ok(plan,201);
}
