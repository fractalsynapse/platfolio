import {workerPublicKey} from './railway-review.ts';
import {outcomes} from '../../../packages/ui/src/content/outcomes.ts';
import type {World} from '../entities/world.ts';
import type {Model} from '../../nav/src/server/contracts.ts';
import {recordDecision,submittedDecision} from './decisions.ts';
import {ok,missing,denied,problem} from './response.ts';

const time='2026-12-26T15:24:00Z';
const teamId='product-engineering';
const consumer={installationId:'studio',teamId,appId:teamId+'-workbench',environment:'staging'};
const provider={installationId:'northline-studio',teamId:'northline',appId:'northline-identity',environment:'production'};
const scopePath='/dashboard/teams/product-engineering/apps/workbench/environments/staging/dependencies';
const servicePath='/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies';
function recordBindingResult(w:World,binding:Model['Binding'],summary:string) {
  const team=w.teams.find(t=>t.id===binding.consumer.teamId);
  const app=w.apps.find(a=>a.teamId===team?.id && a.id===binding.consumer.appId);
  if (team && app && binding.consumer.environment) {
    const id=binding.state+'-'+binding.id;
    const href=w.installation.origin+'/dashboard/teams/'+encodeURIComponent(team.slug)+'/apps/'+
      encodeURIComponent(app.slug)+'/environments/'+encodeURIComponent(binding.consumer.environment)+
      '/dependencies?'+new URLSearchParams({binding:binding.id});
    w.services.requestResult={id,recordedAt:time,type:'action_completed',actor:w.session.subjectId,
      target:{teamId:team.id,installationId:w.installation.id},summary,
      link:{rel:'result',href},evidence:{source:'platfolio',result:'verified',freshness:'current',observedAt:time}};
    w.session.recentResult={teamId:team.id,eventId:id};
  }
}

function completed() {
  return {credentialPresence:{name:'OIDC_CLIENT_SECRET',status:'set' as const,destination:'Railway · web'},
    environmentUrl:'https://workbench.studio.example',
    evidence:[{source:'application' as const,observedAt:time,result:'verified' as const,freshness:'current' as const,
      reference:'Sign-in and callback verified.'}]};
}
export function services(scenario:string) {
  const mode=scenario.slice(8);
  const contract:Model['ServiceContract']={id:'identity',name:'Northline Identity',capability:'identity',version:'1.0.0',
    publicationState:'published',audience:'allowed_teams',availability:'connect_running',credentialPlacement:'local_secret_reference',
    provider:{handle:'northline',displayName:'Northline',public:true},requirements:['OpenID Connect','Verified callback address']};
  const catalog:Model['ServiceContract'][]=[contract,{...contract,id:'successor',name:'Northline Identity 2',version:'2.0.0'}];
  const requests:Model['ServiceRequest'][]=[];
  const bindings:Model['Binding'][]=[];
  function request(service:Model['ServiceContract'],state:Model['Binding']['state'],scope=consumer) {
    const library=scope.appId==='product-engineering-research-library';
    const archives=scenario==='managed' && library && scope.teamId===teamId &&
      scope.environment==='production' && service.id==='archives';
    const row:Model['Binding']={id:archives?service.id:'access',consumer:{...scope},serviceId:service.id,state,contractVersion:service.version,
      ...(state==='ready'?completed():{})};
    bindings.push(row);
    requests.push({id:library?'library':'workbench',consumer:{...scope},serviceId:service.id,contractVersion:service.version,state:state==='requested'?'requested':'approved',
      consumerDisplay:{appName:library?'Research Library':'Workbench',teamName:'Product Engineering',workspaceName:'Studio Sandbox'},callback:library?'https://library.studio.example/auth/callback':'https://workbench.studio.example/auth/callback',
      evidence:{source:'platfolio',observedAt:time,result:state==='requested'?'pending':'verified',freshness:'current',reference:library?'Research Library production only':'Workbench staging only'}});
    return row;
  }
  if (scenario.startsWith('service-') && !['overview','discover','request','draft'].includes(mode)) {
    request(mode==='successor'||mode==='moved'?catalog[1]!:contract,mode==='approved'?'approved':
      ['connected','bound','successor','recheck','replace','moved'].includes(mode)?'ready':'requested');
    if (mode==='replace') bindings.push({id:'replacement',consumer:{...consumer},serviceId:'successor',contractVersion:'2.0.0',state:'approved'});
  }
  if (mode==='approve'||mode==='decline') {
    requests[0]!.state=mode==='approve'?'approved':'denied';
    bindings[0]!.state=mode==='approve'?'approved':'revoked';
  }
  return {mode,catalog,requests,bindings,request,workerCheckpoint:undefined as Model['RestorePoint']|undefined,observation:undefined as import('../runtime/dependency-events.ts').Visit|undefined,unavailableIdentity:undefined as Model['ServiceContract']|undefined,realm:undefined as Model['IdentityProviderSetup']|undefined,requestResult:undefined as Model['Event']|undefined};
}
export function startMaintenance(w:World) {
  const mode=w.services.mode;
  if (!w.scenario.startsWith('service-')||!['backup','backed-up','rollback','rolled-back','checkpoint','recovered','restore','restored','blocked','verified'].includes(mode)) return;
  w.change=maintenanceRecord(w,mode);
}
export function maintenanceRecord(w:World,mode:string) {
  const backup=['backup','backed-up','checkpoint'].includes(mode);
  const restore=['recovered','restore','restored'].includes(mode);
  const server=['blocked','verified','rollback','rolled-back'].includes(mode);
  const action=backup?'Create backup':restore?'Restore volume':'Roll back image';
  const scope={...consumer,appId:teamId+'-starter-worker'};
  const staging=w.deployments.environments.get(scope.appId)?.find(e=>e.name==='staging');
  if (!staging) throw Error('Missing Starter Worker staging environment');
  const image=(digit:string):Model['Pin']=>({
    kind:'source',digest:'sha256:'+digit.repeat(64),sourceCommit:digit.repeat(40),
    composeDigest:'sha256:'+'c'.repeat(64),images:[{service:'worker',repository:'registry.studio.example/starter-worker',digest:'sha256:'+digit.repeat(64)}],
  });
  staging.applied=image('a');
  function checkpoint() {
    const capturedAt=restore?'2026-12-25T14:41:00Z':time;
    w.services.workerCheckpoint={id:'worker-checkpoint',scope,status:'verified',capturedAt,pin:image('a'),schemaVersion:'1',
      evidence:[{source:'provider',reference:'Railway · starter-worker-staging · job-data',
        result:'verified',observedAt:capturedAt,freshness:'current'}]};
  }
  if (restore) checkpoint();
  // The recorded backup request issues a distinct checkpoint job. Native
  // restore and rollback reviews use the same ID for plan and operation.
  const id=mode==='rollback'?'worker-rolled-back':
    mode==='restore'?'worker-restored':'worker-'+mode;
  const change=submittedDecision(w.installation,time,{id,scope,
    ...(mode==='backup' && {operationId:'worker-backed-up'}),action:backup?'create_checkpoint':restore?'restore':'rollback_images',
    back:'/dashboard/teams/product-engineering/backups',record:{target:'Starter Worker · Staging · '+(server?'Server':'Railway'),submit:action,
      changes:[backup?'Capture the job-data volume and pinned image.':restore?'Restore job-data from the latest verified checkpoint.':'Return to the previous verified image without replacing the volume.',
        'Verify the worker heartbeat and access to the existing jobs.'],proof:'The worker can read its data and accept jobs.'},
    ...(mode==='blocked'?{blocker:'The saved image is unavailable. Restore an accessible copy before rolling back.'}:{}),
    complete:()=>{
      if (backup) checkpoint();
      if (server) staging.applied=image('b');
      if (restore) {
        const point=w.services.workerCheckpoint;
        if (!point?.pin || point.status!=='verified' || point.scope.appId!==scope.appId ||
            point.scope.teamId!==teamId || point.scope.environment!=='staging' ||
            point.scope.installationId!==scope.installationId || point.pin.digest!==image('a').digest ||
            point.evidence?.[0]?.reference!=='Railway · starter-worker-staging · job-data')
          throw Error('Missing verified worker checkpoint');
        staging.applied=structuredClone(point.pin);
      }
      staging.state='healthy';
    }});
  if (!['backup','rollback','restore','blocked'].includes(mode)) recordDecision(change,change.decision!,'succeeded');
  return change;
}
const operations=new Set(['listProvidedServices','discoverServices','getService','draftService','listBindings','listServiceRequests','requestBinding',
  'decideBindingRequest','planBindingChange','planServicePublication','getIdentityProviderSetup','configureIdentityProvider']);
export function serviceOperation(w:World,op:string,path:Record<string,string>,body:Record<string,string>,query:URLSearchParams) {
  const {catalog,requests,bindings,request,mode}=w.services;
  if (!w.providerRequest && op==='getConfiguration' && w.scenario.startsWith('service-')) return ok({nonsecretValues:[],secrets:[{name:'OIDC_CLIENT_SECRET',status:'missing'}]});
  if (!operations.has(op)) return;
  const item=catalog.find(s=>s.id===(path.serviceId??body.serviceId));
  const provided=path.teamId===provider.teamId && path.appId===provider.appId;
  const managed=(w.scenario==='managed' && path.appId==='product-engineering-research-library') || path.teamId===consumer.teamId && path.appId===consumer.appId && path.environment===consumer.environment;
  const owner=w.teams.some(t=>t.id===path.teamId&&t.role==='owner');
  if (op==='getService') return ok(item);
  if (op==='discoverServices') return ok({items:catalog.filter(v=>v.publicationState==='published'&&(!query.get('capability')||query.get('capability')===v.capability))});
  if (op==='listProvidedServices') return ok({items:provided?catalog:[]});
  if (op==='listBindings') return ok({items:managed?bindings:[]});
  if (!owner) return denied;
  if (w.scenario==='managed' && (op==='getIdentityProviderSetup'||op==='configureIdentityProvider')) {
    const id=teamId+'-team-keycloak';
    const realm=w.services.realm;
    if (path.appId===id && path.teamId===teamId && path.environment==='production' && realm) {
      const env=w.deployments.environments.get(id)?.find(e=>e.name==='production');
      if (env?.state!=='healthy' || env.evidence?.[0]?.reference!==realm.deploymentId)
        return problem(409,'Deployment changed');
      if (op==='getIdentityProviderSetup') return ok({...realm,workerPublicKey:workerPublicKey(w)});
      const offer=w.services.unavailableIdentity;
      if (offer?.publicationState!=='published' || offer.id!=='team-keycloak' ||
          offer.audience!=='workspace' || offer.capability!=='identity' || catalog.some(c=>c.id===offer.id) ||
          realm.state!=='unconfigured' || !realm.canProvision || body.deploymentId!==realm.deploymentId ||
          !Object.is(body.provision,true) || Object.keys(body).sort().join()!=='deploymentId,provision,realm' ||
          !/^[A-Za-z0-9_-]{1,100}$/.test(body.realm??'') || body.realm?.toLowerCase()==='master')
        return problem(409,'Check the deployment and realm');
      realm.state='ready';
      realm.issuer=realm.origin+'/realms/'+body.realm;
      realm.managed=true;
      realm.verifiedAt=time;
      // Provisioning restores discovery of the existing workspace offer.
      // It cannot authorize a new publication or change the audience.
      catalog.push(offer);
      w.services.unavailableIdentity=undefined;
      return ok(realm);
    }
    if (op==='configureIdentityProvider') return denied;
  }
  if (op==='getIdentityProviderSetup'||op==='configureIdentityProvider') return ok({state:'ready',verifiedAt:time,origin:'https://identity.studio.example',issuer:'https://identity.studio.example/realms/studio'});
  if (op==='draftService' && provided) {
    const draft:Model['ServiceContract']={id:'contract-'+w.revision,name:body.name!,version:body.version!,capability:body.capability!,
      publicationState:'draft',audience:body.audience as Model['ServiceContract']['audience'],availability:body.availability as NonNullable<Model['ServiceContract']['availability']>};
    catalog.unshift(draft);
    return ok(draft,201);
  }
  if (op==='listServiceRequests') return provided?ok({items:requests.filter(row=>row.serviceId===item?.id || mode==='moved' ||
    (mode==='successor' && item?.id==='identity' && row.id==='workbench' && row.serviceId==='successor' &&
      row.contractVersion==='2.0.0' && row.state==='approved'))}):missing;
  if (op==='requestBinding') {
    if (!managed||!item || item.version!==body.contractVersion||item.publicationState!=='published') return missing;
    if (bindings.some(row=>row.serviceId===item.id)) return problem(409,'This request already exists.');
    const scope=w.appRecords.settings.get(path.appId+'/'+path.environment)?.scope;
    const binding=request(item,'requested',scope);
    // Confirm submission, not approval. Only the requesting user receives
    // a receipt tied to this binding and the exact consumer environment.
    recordBindingResult(w,binding,outcomes.request(item.name));
    return ok(binding,201);
  }
  if (op==='decideBindingRequest') {
    const row=requests.find(r=>r.id===path.requestId && r.serviceId===item?.id);
    const binding=bindings.find(b=>b.serviceId===item?.id);
    if (!provided || !binding || !row) return missing;
    if (row.state!=='requested') return problem(409,'This request was already reviewed.');
    row.state=body.decision==='approve'?'approved':'denied';
    binding.state=row.state==='approved'?'approved':'revoked';
    return ok(row);
  }
  const publishing=op==='planServicePublication'||body.action==='retire_service';
  const binding=bindings.find(row=>row.id===body.bindingId);
  if (publishing?(!provided||!item):(!managed||!binding)) return missing;
  const replacement=bindings.find(b=>b.serviceId===body.replacementServiceId && b.state==='approved');
  const intent=body.action;
  if (intent==='replace' && (!replacement || !binding || binding.state!=='ready' || replacement===binding ||
      [replacement,binding].some(b=>b.consumer.teamId!==path.teamId || b.consumer.appId!==path.appId ||
        b.consumer.environment!==path.environment || b.consumer.installationId!==w.installation.id ||
        !catalog.some(c=>c.id===b.serviceId && c.version===b.contractVersion && c.capability==='identity' && c.publicationState==='published'))))
    return problem(409,'Approve this environment before connecting it.');
  if (intent==='bind'&&binding?.state!=='approved') return problem(409,'Approve this environment before connecting it.');
  const label=publishing?intent==='retire_service'?'Retire service':'Publish service':intent==='replace'?'Switch identity provider':intent==='bind'?'Connect service':'Disconnect service';
  const connecting=intent==='bind' && binding?.id==='access' && binding.serviceId==='identity' && !publishing &&
    path.teamId===consumer.teamId && path.appId===consumer.appId && path.environment===consumer.environment;
  const back=provided?servicePath:connecting?scopePath+'?binding='+encodeURIComponent(binding.id):scopePath;
  w.change=submittedDecision(w.installation,time,{id:'service-change-'+w.revision,scope:provided?provider:consumer,action:intent||'publish_service',back,
    record:{target:provided?item!.name:'Workbench · Staging',submit:label,
      changes:[label+' · '+(item?.name??'Northline Identity'),provided?'Keep existing approved consumers visible.':'Verify the sign-in callback without exposing the client secret.'],
      proof:'Verified service contract and scope.'},
    complete:()=>{
      if (publishing) item!.publicationState=intent==='retire_service'?'retired':'published';
      else if (binding) {
        binding.state=intent==='bind'||intent==='replace'?'ready':'revoked';
        if (intent==='replace' && replacement) {
          Object.assign(binding,completed(),{serviceId:replacement.serviceId,contractVersion:replacement.contractVersion});
          bindings.splice(bindings.indexOf(replacement),1);
        }
        if (connecting) {
          const verification=completed();
          Object.assign(binding,verification);
          recordBindingResult(w,binding,outcomes.binding(verification.credentialPresence.destination));
        }
        else if (binding.state==='ready') binding.credentialPresence={name:'OIDC_CLIENT_SECRET',status:'set',destination:'Railway · web'};
      }
    }});
  return ok(w.change.plan,201);
}
