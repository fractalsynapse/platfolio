import {researchDeployment,treeDxDeployment} from '../managed/states.ts';
import {validAppSecret,workerPublicKey} from './railway-review.ts';
import {providerTask} from './providers.ts';
import {createHash} from 'node:crypto';
import type {Model} from '../../nav/src/server/contracts.ts';
import type {World} from '../entities/world.ts';
import {approve,transition} from './lifecycle.ts';
import {submittedDecision,recordDecision} from './decisions.ts';
import {missing,ok,empty,denied,problem} from './response.ts';

const time='2026-12-26T15:24:00Z';
const teamId='product-engineering';
const digest=(text:string)=>'sha256:'+createHash('sha256').update(text).digest('hex');
const repo='fractalsynapse/platfolio-starter-web';
const compose=['services:','  web:','    build: .','    ports: ["3000:3000"]','    environment:',
  '      UI_BRAND: Studio Web','      LOG_LEVEL: info','      SESSION_KEY:','  database:','    image: postgres:17'].join('\n');
const defaults='services:\n  web:\n    exposure: https\n    containerPort: 3000';
type Source=Model['AppSource'];
export function appConfiguration(mode:string,app:Model['App'],environment:string,source?:Source) {
  const scope={installationId:'studio',teamId:app.teamId,appId:app.id,environment};
  const acquired=source?.kind==='acquisition'||['field-notes','shared-identity'].includes(app.slug);
  const file=source?.kind==='compose_document'||mode==='inspect-file';
  const text=source?.kind==='compose_document'?source.text:compose;
  const reference:Model['ComposeSourceReference']={filename:source?.kind==='compose'?source.composePath:'compose.yaml',digest:digest(text),
    ...(!file?{repository:source?.kind==='compose'?source.repository:repo,commit:'a'.repeat(40),tag:source?.kind==='compose'?source.tag:'v0.1.0'}:{})};
  const releaseId=source?.kind==='acquisition'?source.releaseId:'0.2.1';
  const invalid=['unsupported','unmapped','invalid'].includes(mode);
  const issues:Model['Issue'][]=invalid?[{code:'precondition_failed',message:mode==='unsupported'?'The selected host cannot run the database service.':'Choose a database service for the connection URL.'}]:[];
  const definition:Model['AppDeploymentDefinition']={definitionDigest:digest(text),issues,
    sourceKind:acquired?'acquisition':file?'compose_document':app.kind==='starter_template'?'starter':'compose',
    ...(acquired?{listingId:app.slug,releaseId,deploymentEnvironments:['production','staging'] as ('production'|'staging')[]}:{compose:reference}),
    ...(['defaults','detected'].includes(mode)?{hostingDefaults:{filename:'platfolio/hosting.yaml',digest:digest(defaults)}}:{}),
    services:[{name:'web',source:acquired?'release':'build',containerPorts:[3000],volumes:[],inputs:['UI_BRAND','LOG_LEVEL','SESSION_KEY']},
      {name:'database',source:'image',image:'postgres:17',containerPorts:[5432],volumes:[],inputs:[]}]};
  const hosting:Model['EnvironmentHostingMappings']={revision:'1',issues,mappings:{definitionDigest:definition.definitionDigest,connectionId:'railway',services:[
    {service:'web',runtime:'container',exposure:'https',containerPort:3000,inputs:[
      {input:'LOG_LEVEL',source:'variable',name:'LOG_LEVEL'},{input:'UI_BRAND',source:'variable',name:'UI_BRAND'},{input:'SESSION_KEY',source:'secret',name:'SESSION_KEY'}],volumes:[]},
    {service:'database',runtime:'managed_postgres',exposure:'private',inputs:[],volumes:[]}]}};
  const config:Model['Configuration']={nonsecretValues:[{name:'UI_BRAND',value:['changed','label','saved-variable'].includes(mode)?'Studio Field Log':app.displayName}],
    identityBindingId:'access',secrets:[{name:'SESSION_KEY',status:mode==='unknown-secret'?'unverifiable':mode==='set-secret'?'missing':'set',restartRequired:true}]};
  const access:Model['AppAccess']={scope,mode:mode==='public'?'public':'invite_only',enrollment:'verified',identityBindingId:'access',
    roles:['member','admin'],defaultRole:'member',issuer:'https://identity.studio.example',callback:'https://workbench.studio.example/auth/callback'};
  const grants:Model['AppAccessGrant'][]=mode==='invited'?[{id:'guest',address:'guest@studio.example',role:'member',status:'pending',delivery:'sent'}]:[];
  const delegation:Model['AppRecoveryDelegation']={state:'ready',revision:1,issuer:access.issuer!,deploymentId:'staging',workerPublicKey:'example-only'.repeat(48)};
  return {definition,hosting,config,grants,access,delegation,reference,text,scope};
}
export function appRecords(scenario:string) {
  const mode=scenario.slice(4);
  return {mode,sourceMail:undefined as string|undefined,notice:undefined as import('./configuration-notice.ts').SettingNotice|undefined,reviewRecipient:undefined as string|undefined,settings:new Map<string,ReturnType<typeof appConfiguration>>(),sources:new Map<string,Source>()};
}
export function expireImportGrant(w:World) {
  const account=w.access.byTeam.get(teamId)?.find(c=>c.id==='github');
  if (w.scenario!=='app-choose' || w.installation.id!=='studio' || w.installation.role!=='spoke' ||
      w.session.installationId!==w.installation.id || w.session.subjectId!=='adrian' ||
      !w.teams.some(t=>t.id===teamId && t.role==='owner') || account?.status!=='verified' ||
      !account.allowedResources?.includes(repo) || w.writes.size) return false;
  account.status='expired';
  return true;
}

import {repository as workbenchRepo} from './workbench-build.ts';

export function startApps(w:World) {
  if (!w.scenario.startsWith('app-')) return;
  const {mode}=w.appRecords;
  if (mode==='optional-vault-review' || mode==='optional-vault-verified') {
    // Direct links enter the same review built by the configuration form.
    const path={teamId,appId:'product-engineering-field-notes',environment:'staging'};
    const pin=w.deployments.environments.get(path.appId)?.find(row=>row.name===path.environment)?.applied;
    appOperation(w,'planEnvironmentChange',path,{action:'redeploy',expectedAppliedDigest:pin!.digest},
      new URLSearchParams(),new Request(w.installation.origin,{method:'POST'}));
    if (mode==='optional-vault-verified') {
      approve(w.change!);
      transition(w.change!,'succeeded');
    }
  }
  const connections=w.access.byTeam.get(teamId)!;
  const github=connections.find(c=>c.id==='github')!;
  const savedBuild=['expired','reuse','reconnected'].includes(mode);
  github.allowedResources=[savedBuild?workbenchRepo:repo];
  if (mode==='expired' && github.evidence) github.evidence.result='failed';
  github.githubOrganization={id:100,login:'platfolio-fixtures',repositoryCreation:true};
  if (mode==='github-required'||mode==='expired') github.status='expired';
  if (mode==='railway') connections.find(c=>c.id==='railway')!.status='expired';
  const receipts=w.editions.receipts;
  receipts.push({id:'starter-010',teamId,releaseId:'0.1.0',acquiredAt:time,platformTitle:'Starter Web',version:'0.1.0',
    pin:{kind:'source',digest:digest('starter'),composeDigest:digest(compose),sourceCommit:'a'.repeat(40),sourceTag:'v0.1.0'}});
  if (['reconnected','reuse'].includes(mode)) {
    const entry=w.deployments.entries.find(row=>row.id==='example-build');
    if (entry) {
      entry.state='succeeded';
      if (entry.summary) delete entry.summary.blocker;
      delete entry.operationId;
      entry.evidence.forEach(item=>item.result='verified');
    }
  }
}
const handled=new Set(['prepareApp','createEnvironment','getAppDeploymentDefinition','getAppComposeSource','getAppReleaseRecipe',
  'getConfiguration','setConfiguration','setHostingMappings','getHostingMappings','placeSecret','getAppAccess','listAppAccessGrants','inviteAppUser',
  'getAppRecoveryDelegation','setAppRecoveryDelegation','planAppAccessChange','requestBuild','planEnvironmentChange']);
export function appOperation(w:World,op:string,path:Record<string,string>,body:Record<string,string>,query:URLSearchParams,request:Request) {
  if (op==='listGithubRepositoryTags') return ok({items: query.get('repository') === 'fractalsynapse/treedx'
    ? ['0.0.0-platfolio.63db8d5.ghcr', '0.3.0-rc.18'] : ['v0.1.0','v0.2.0']});
  if (op==='listGithubComposeFiles') return ok({items:['compose.yaml','compose.dev.yaml'],complete:true});
  const records=w.appRecords;
  const {mode,settings,sources}=records;
  const local=w.scenario==='managed'||w.scenario.startsWith('app-')||w.scenario.startsWith('edition-')||sources.size>0;
  if (op==='getVault' && local) return ok({state:'ready',autoUnseal:true,workerPublicKey:workerPublicKey(w)});
  if (!handled.has(op)) return;
  if (!local && !['prepareApp','getConfiguration','setConfiguration','getAppDeploymentDefinition','getAppComposeSource','getAppAccess','listAppAccessGrants',
    'getAppRecoveryDelegation','inviteAppUser','planAppAccessChange','getAppReleaseRecipe'].includes(op)) return;
  if (op==='planEnvironmentChange' && !['apply_configuration','deploy','redeploy'].includes(body.action!)) return;
  const team=w.teams.find(row=>row.id===path.teamId);
  if (!team) return missing;
  if (request.method!=='GET' && team.role!=='owner') return denied;
  const base='/dashboard/teams/'+team.slug+'/apps/';
  if (op==='prepareApp') {
    const source=body.source as unknown as Source;
    if (source.kind==='starter' && source.repository.endsWith('/studio-web')) return problem(409,'This repository name is taken.');
    if (source.kind==='compose' && source.hostingDefaultsPath==='invalid.yaml') return problem(422,'The hosting file refers to a missing service.');
    if (source.kind==='acquisition' && !w.editions.receipts.some(row=>row.id===source.receiptId && row.teamId===team.id)) return missing;
    const id=body.appId??team.id+'-'+body.slug;
    let app=w.apps.find(row=>row.id===id&&row.teamId===team.id);
    if (app&&!body.appId) return problem(409,'Choose a different app URL name.');
    if (!app) {
      if (body.appId) return missing;
      app={id,teamId:team.id,slug:body.slug!,displayName:body.displayName!,kind:source.kind==='starter'?'starter_template':'hosted_application',
        state:'ready',environments:[]};
      w.apps.push(app);
      w.deployments.environments.set(id,[]);
    }
    sources.set(id,source);
    for(const key of settings.keys()) if(key.startsWith(id+'/')) settings.delete(key);
    const job:Model['Operation']={id:'prepare-'+w.revision,action:'prepare_app',createdAt:time,state:'succeeded',
      scope:{installationId:w.installation.id,teamId:team.id,appId:id},blockers:[],evidence:[],link:{rel:'app',href:w.installation.origin+base+'new?draft='+id}};
    w.deployments.operations.set(job.id,job);
    return ok(job,202);
  }
  const app=w.apps.find(row=>row.id===path.appId&&row.teamId===team.id);
  if (!app) return missing;
  if (op==='createEnvironment') {
    if (app.environments.includes(body.name!)) return problem(409,'This environment already exists.');
    const target:Model['Environment']={name:body.name!,state:'unconfigured',evidence:[]};
    app.environments.push(target.name);
    w.deployments.environments.get(app.id)!.push(target);
    return ok(target,201);
  }
  const name=path.environment??app.environments[0]??'staging';
  if (path.environment&&!app.environments.includes(name)) return missing;
  const key=app.id+'/'+name;
  if (!settings.has(key)) {
    const record=appConfiguration(mode,app,name,sources.get(app.id));
    if (key==='product-engineering-field-notes/staging' && (mode==='applied' || mode.startsWith('optional-vault-'))) {
      const pin=w.deployments.environments.get(app.id)?.find(row=>row.name===name)?.applied;
      if (pin?.releaseId==='0.2.2') {
        includeAppliedSecret(record,mode.startsWith('optional-vault-'));
      }
    }
    if (w.enrollment && key==='product-engineering-workbench/staging') {
      if (w.enrollment.access==='invite') record.grants.push({
        id:'invited',address:'reviewer@example.test',role:'member',status:w.scenario==='enroll-projects'?'active':'pending',
      });
      if (w.enrollment.access==='public') record.access.mode='public';
    }
    settings.set(key,record);
  }
  const data=settings.get(key)!;
  const {definition,hosting,config,access,grants,scope,delegation}=data;
  const back=base+app.slug+'/environments/'+name+'/configuration';
  const current=request.headers.get('if-match')==='"'+w.revision+'"';
  const stale=problem(412,'This setting changed. Review the current value.');
  switch(op) {
    case 'getAppDeploymentDefinition':return ok(definition);
    case 'getAppComposeSource':return query.get('path')===definition.hostingDefaults?.filename?ok({source:definition.hostingDefaults,text:defaults}):ok({source:data.reference,text:data.text});
    case 'getAppReleaseRecipe':return ok({definitionDigest:definition.definitionDigest,releaseId:definition.releaseId!,version:definition.releaseId!,
      compose:data.text,inventory:'web, database',images:[{service:'web',reference:'registry.studio.example/web@'+digest('web')}]});
    case 'getHostingMappings':return ok(hosting);
    case 'setHostingMappings': {
      if (request.headers.get('if-match')!==hosting.revision) return stale;
      hosting.mappings=body as unknown as Model['HostingMappings'];
      hosting.revision=String(Number(hosting.revision)+1);
      hosting.issues=[];
      return ok(hosting);
    }
    case 'getConfiguration': {
      const grant=providerTask(w);
      if (!grant || !w.change || team.role!=='owner' || app.slug!==(grant.task==='server'?'starter-worker':'studio-web') || name!=='staging') return ok(config);
      const [reason,requirement]=grant.changes;
      const status=grant.phase==='needed'?'needed':grant.phase==='blocked'&&!w.change.approval?'blocked':
        grant.phase==='authorize'?'pending':'verified';
      return ok({...config,resourceRequirement:{task:grant.task,subject:grant.subject,resource:grant.resource,
        reason,requirement,status,planId:w.change.plan.id}});
    }
    case 'setConfiguration':
      if (!current) return stale;
      config.nonsecretValues=(body as unknown as Model['Configuration']).nonsecretValues;
      return ok(config);
    case 'placeSecret': {
      const secret=config.secrets.find(r=>r.name===path.name);
      if (!secret) return missing;
      if (!validAppSecret(w,{teamId:team.id,appId:app.id,environment:name,name:secret.name,
        requestKey:request.headers.get('Idempotency-Key')??''},body.value??'')) return denied;
      secret.status='set';
      secret.restartRequired=true;
      return empty;
    }
    case 'getAppAccess':return ok(access);
    case 'listAppAccessGrants':return ok({items:grants});
    case 'getAppRecoveryDelegation':return ok(delegation);
    case 'setAppRecoveryDelegation':
      if (body.action==='configure' && body.encryptedHandoff!=='example-recovery') return denied;
      if (Number(body.revision)!==delegation.revision) return stale;
      delegation.revision++;
      delegation.state=body.action==='configure'?'ready':'unconfigured';
      return ok(delegation);
    case 'inviteAppUser': {
      if (!access.roles.includes(body.role!)||access.mode==='closed') return denied;
      if (grants.some(row=>row.address===body.address&&row.status!=='revoked')) {
        const conflict=problem(409,'Invitation already exists');
        return {...conflict,data:{...conflict.data,detail:'This person already has access or a pending invitation.'}};
      }
      const jordan=w.scenario==='managed' && app.slug==='research-library' && name==='production' &&
        body.address==='jordan@example.test' && !grants.some(g=>g.id==='jordan');
      const firstGuest=w.scenario==='app-invite' && app.id==='product-engineering-workbench' && name==='staging' &&
        body.address==='guest@studio.example' && body.role==='member' && !grants.some(g=>g.id==='guest');
      const guest:Model['AppAccessGrant']={id:jordan?'jordan':firstGuest?'guest':'guest-'+w.revision,address:body.address!,role:body.role!,status:'pending',delivery:'sent'};
      grants.unshift(guest);
      return ok(guest,201);
    }
  }
  const action=body.action??'build_source';
  const environment=w.deployments.environments.get(app.id)?.find(row=>row.name===name);
  const grant=grants.find(g=>g.id===body.grantId);
  const administrator=w.scenario==='managed' && body.action==='deploy' ? body.firstAdministrator : undefined;
  const label=action==='apply_configuration'?'Apply configuration':action==='deploy'?'Deploy application':action==='build_source'?'Build images':
    action==='change_enrollment'?'Change enrollment':action==='revoke_app_grant'?'Remove app access':action==='recover_app_account'?'Recover sign-in':'Redeploy application';
  const description=config.nonsecretValues.find(v=>v.name===body.configurationName);
  const restart=action==='redeploy' && config.secrets.find(row=>row.name==='EXCHANGE_SECRET' && row.restartRequired);
  if (action==='redeploy' && body.expectedAppliedDigest && body.expectedAppliedDigest!==environment?.applied?.digest) {
    return problem(409,'The applied release changed. Review the new pin.');
  }
  // Only the scoped initial request may create the plan shown by direct entry.
  const mapping=hosting.mappings;
  const storage=mapping?.dependencies?.find(dep=>dep.id==='storage');
  const install=w.scenario==='managed' && !w.change && op==='planEnvironmentChange' &&
    action==='deploy' && administrator===researchDeployment.administrator &&
    app.slug==='research-library' && name==='production' && !environment?.applied &&
    definition.releaseId==='treeseed-0.1.0' && mapping?.connectionId==='railway' &&
    storage?.mode==='shared' && storage.serviceRequestId==='treedx' &&
    w.services.bindings.some(row=>row.id==='treedx' && row.state==='ready' && row.consumer.appId===app.id);
  const provider=w.scenario==='managed' && !w.change && op==='planEnvironmentChange' &&
    action==='deploy' && app.id==='product-engineering-treedx' && name==='production' &&
    definition.releaseId==='treedx-0.3.0' && mapping?.connectionId==='railway' && !administrator;
  const maintenanceReview=w.scenario==='managed' && name==='production' && op==='planEnvironmentChange' &&
    action==='redeploy' && environment?.applied && body.expectedAppliedDigest===environment.applied.digest
    ? app.slug==='team-keycloak' && body.service==='keycloak' && Number(body.memoryMiB)===1536 &&
      body.previousDeploymentId && !body.renewDependencyId ? 'managed-resize'
    : app.slug==='research-library' && body.renewDependencyId==='storage' && !body.service ? 'managed-renew'
    : undefined : undefined;
  // Subsequent reviews must not overwrite an existing approval.
  const firstReview=w.scenario==='managed' && app.slug==='research-library' && name==='production' &&
    op==='planAppAccessChange' && grant?.id==='alex' && grant.status==='active' &&
    (action==='recover_app_account' || action==='revoke_app_grant')
      ? action==='recover_app_account'?'managed-recover':'managed-remove' : maintenanceReview;
  const enrollment=w.scenario==='app-access' && app.id===teamId+'-workbench' && name==='staging' &&
    op==='planAppAccessChange' && action==='change_enrollment' && body.mode==='public';
  if (enrollment && (access.mode!=='invite_only' || access.enrollment!=='verified' ||
      !body.defaultRole || !access.roles.includes(body.defaultRole) || w.change)) return denied;
  const id=provider?treeDxDeployment.id:install ? researchDeployment.id : firstReview && w.change?.plan.id!==firstReview ? firstReview : restart?'field-notes-optional-vault':'app-'+w.revision+'-'+action;
  const change=submittedDecision(w.installation,time,{id,scope,action,back:op==='planAppAccessChange'?back+'?view=app-access':back,
    record:provider?{target:'TreeDX · Production',submit:treeDxDeployment.change,
      proof:'TreeDX · Production verified',changes:[treeDxDeployment.change,treeDxDeployment.hosting]}
    :install ? {target:'Research Library · Production',submit:researchDeployment.change,
      proof:'Research Library · Production verified',changes:[researchDeployment.change,researchDeployment.hosting]}
    : {target:app.displayName+' · '+name,submit:label,proof:label+' verified.',
      changes:[restart?'Apply '+restart.name+' to web on the verified release '+definition.releaseId:description?description.name+' → '+description.value:label+' · '+(body.mode??grant?.address??body.sourceTag??name),
        op==='planAppAccessChange'?'Restrict this change to this application and environment.':'Verify the health check and retain the existing data.']},
    complete:()=>{
      if (administrator && !grants.some(g=>g.address===administrator)) {
        grants.unshift({id:'first-admin',address:administrator,role:'admin',status:'pending',delivery:'sent'});
      }
      if (action==='change_enrollment') access.mode=body.mode as Model['AppRegistrationMode'];
      if (grant&&action==='revoke_app_grant') grant.status='revoked';
      if (environment&&['deploy','redeploy','apply_configuration'].includes(action)) {
        environment.state='healthy';
        if (action==='deploy' || !environment.applied) {
          environment.applied={kind:'release',releaseId:definition.releaseId??'local',digest:digest(key+time),recipeDigest:definition.definitionDigest};
        }
        if (action==='redeploy') for (const secret of config.secrets) secret.restartRequired=false;
      }
    }});
  if (enrollment) {
    const changes=[access.mode,'public',body.defaultRole!,'workbench-staging'];
    change.plan.changes=changes;
    change.plan.digest=digest(JSON.stringify([id,scope,action,changes]));
  }
  if (environment) change.environment=environment;
  if (action==='redeploy' && body.service && body.memoryMiB) {
    const memoryMiB = Number(body.memoryMiB);
    change.plan.serviceMemoryChange = {service:body.service,previousMemoryMiB:1024,memoryMiB};
    change.plan.changes[0] = body.service+' · 1024 MiB → '+memoryMiB+' MiB';
  }
  if (action==='redeploy' && body.renewDependencyId)
    change.plan.changes[0]='Renew credentials for '+body.renewDependencyId+' · '+app.displayName;
  if (w.scenario==='managed') {
    records.reviewRecipient = action==='recover_app_account' ? grant?.address : administrator;
    if (administrator) change.plan.firstAdministratorRequested=true;
  }
  if (!install && !provider && w.scenario==='managed' && action==='deploy')
    change.plan.changes[0]=[definition.releaseId,app.displayName,hosting.mappings?.connectionId,
      ...(hosting.mappings?.dependencies??[]).map(dep=>dep.serviceRequestId??dep.id)].filter(Boolean).join(' · ');
  if (action==='redeploy' && environment?.applied) change.plan.expected=environment.applied;
  w.change=change;
  if (op==='requestBuild') return ok(recordDecision(change,change.decision!,'applying'),202);
  return ok(change.plan,201);
}

export function includeAppliedSecret(record:ReturnType<typeof appConfiguration>,saved:boolean) {
  record.definition.releaseId='0.2.2';
  const field='EXCHANGE_SECRET';
  record.definition.services.find(row=>row.name==='web')!.inputs.push(field);
  record.hosting.mappings!.services.find(row=>row.service==='web')!.inputs.push({input:field,name:field,source:'secret'});
  for (const secret of record.config.secrets) secret.restartRequired=false;
  record.config.secrets.push({name:field,status:saved?'set':'missing',destination:'Railway · web',restartRequired:saved});
}
