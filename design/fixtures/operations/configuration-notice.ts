import {createHash} from 'node:crypto';
import {journal} from '../entities/deployments.ts';
import {timestamp,type World} from '../entities/world.ts';
import {appConfiguration,includeAppliedSecret} from './apps.ts';

const team='product-engineering';
const base='/dashboard/teams/'+team+'/apps/';
export const studioImageViews=[
  'dashboard-teams-fractalsynapse-apps-treedx-environments-staging-configuration-compose-to-release-3508f7de',
  'dashboard-teams-product-engineering-apps-new-configure-compose-cee40263',
] as const;
export const studioDraftViews=[
  'dashboard-teams-product-engineering-apps-new-configure-studio-web-0e52c301',
  'dashboard-teams-product-engineering-apps-studio-web-source-ready-e306e4d1',
] as const;
export const settingNotices={
  'hosting-prepared':['Inspect the verified organization build workflow','studio-web','staging','','app-prepared'],
  'hosting-staging':['Inspect the Studio Web staging definition from Starter Web','studio-web','staging','','app-staging'],
  'hosting-recovered':['Inspect the applied Studio Web retry at 9c1f4c2','studio-web','staging','786bb67b-d5fd-4cce-ab06-129924ff26dd','source-applied'],
  'hosting-built':['Inspect the retained 88db17a build for Studio Web','studio-web','staging','build-88db17a','source-built'],
  'hosting-running':['Inspect the first healthy Studio Web deployment','studio-web','staging','ee34d84a-5a6e-45aa-bf16-a14e5f587727','source-running'],
  'hosting-inspection':['Inspect the Workbench repository definition','workbench','production','','app-inspect'],
  'hosting-document':['Inspect the Workbench Compose document','workbench','production','','app-inspect-file'],
  'hosting-defaults':['Inspect Studio Web maintainer defaults and staging overrides','studio-web','staging','?hosting=edit','app-defaults'],
  'hosting-image-source':['Check the Studio Web Compose image source and runtime inputs','studio-web','staging','?hosting=edit','app-image-source'],
  'hosting-missing':['Resolve the missing Studio Web database mapping','studio-web','staging','?hosting=edit','app-unmapped'],
  'hosting-blocked':['Inspect the unsupported database service','studio-web','staging','?hosting=edit','app-unsupported'],
  'hosting-expired':['Inspect lost Railway access for Studio Web','studio-web','staging','?hosting=edit','app-railway'],
  'hosting-target':['Review the Field Notes deployment target','field-notes','staging','?setup=target','app-market'],
  'vault-unreachable':['Workbench secret verification unavailable','workbench','staging','','app-unknown-secret'],
  'vault-missing':['Replace the missing Workbench session key','workbench','staging','?secret=SESSION_KEY','app-set-secret'],
  'studio-display':['Inspect Studio Web header settings','studio-web','staging','?view=app-settings','app-display'],
  'field-hosting':['Inspect Field Notes hosting mappings','field-notes','staging','?hosting=edit','app-hosting'],
  'identity-services':['Inspect Shared Identity production services','shared-identity','production','?setup=services','app-identity'],
  'field-applied':['Inspect the deployed Field Notes configuration','field-notes','staging','','app-applied'],
} as const;
export type SettingNotice=keyof typeof settingNotices;
export function settingDetails(key:SettingNotice) {
  const [label,slug,environment,query,scenario]=settingNotices[key];
  const appId=team+'-'+slug;
  const inspection=key==='hosting-prepared' || key==='hosting-staging' || key==='hosting-inspection' || key==='hosting-document';
  const history=key==='hosting-recovered' || key==='hosting-built' || key==='hosting-running';
  return {label,slug,environment,scenario,appId,inspection,history,source:key==='hosting-recovered'?'job-deploy-studio-web-retried':key==='hosting-prepared'?'job-starter-organization-created':key==='hosting-running'?'source-built':key.startsWith('hosting-')?'app-choose':'app-variables',record:appId+'/'+environment,
    path:history?base+slug+'/environments/'+environment+'/deployments/'+query:inspection?base+'new?draft='+appId:base+slug+'/environments/'+environment+'/configuration'+query} as const;
}

function observedApp(w:World,key:SettingNotice) {
  if (!Object.hasOwn(settingNotices,key) || w.scenario!==settingDetails(key).source || w.installation.id!=='studio' ||
      w.installation.role!=='spoke' || w.session.installationId!=='studio' || w.session.subjectId!=='adrian' ||
      w.session.verifiedPrimaryEmail!=='adrian@studio.example' || !w.teams.some(t=>t.id===team && t.role==='owner')) return;
  const {appId,environment,slug}=settingDetails(key);
  const app=w.apps.find(a=>a.teamId===team && a.id===appId && a.slug===slug && a.environments.includes(environment));
  const env=w.deployments.environments.get(appId)?.find(e=>e.name===environment);
  if (!app || !env || (slug==='shared-identity' ? app.kind!=='shared_service' || app.state!=='ready' :
      app.state!=='running' || (key!=='hosting-running' && !env.applied) || (slug==='field-notes' && env.applied?.releaseId!=='0.2.2'))) return;
  if (key==='hosting-recovered') {
    const {plan,approval,operation}=w.change??w.pastPromotions.get('deploy-studio-web-retried')??{};
    if (plan?.id!=='deploy-studio-web-retried' || plan.scope.teamId!==team || plan.scope.appId!==app.id ||
        plan.scope.environment!==environment || plan.scope.installationId!==w.installation.id ||
        plan.action!=='deploy' || approval?.planId!==plan.id || approval.digest!==plan.digest ||
        operation?.id!==plan.id || operation.state!=='succeeded' ||
        !operation.evidence.some(e=>e.result==='verified' && e.reference==='Use the image from the retried build at 9c1f4c2.') ||
        !operation.evidence.some(e=>e.result==='verified' && e.reference==='The running image matches the retried build.')) return;
  }
  if (key==='hosting-prepared') {
    const {plan,approval,operation}=w.change??{};
    if (plan?.id!=='starter-organization-review' || plan.scope.teamId!==team || plan.scope.appId!==app.id ||
        plan.scope.environment!==environment || plan.scope.installationId!==w.installation.id ||
        plan.action!=='prepare_starter' || approval?.planId!==plan.id || approval.digest!==plan.digest ||
        operation?.planId!==plan.id || operation.state!=='succeeded' ||
        !operation.evidence.some(e=>e.source==='provider' && e.result==='verified' &&
          e.reference==='Create the private repository in the selected GitHub organization.') ||
        !operation.evidence.some(e=>e.source==='platfolio' && e.result==='verified' &&
          e.reference==='Pin Starter Web and add the reviewed build workflow.') ||
        !operation.evidence.some(e=>e.source==='application' && e.result==='verified' &&
          e.reference==='The organization owns the new repository and its initial commit.')) return;
  }
  return {app,env};
}

export function observeSetting(w:World,key:SettingNotice) {
  const item=observedApp(w,key);
  if (!item || w.writes.size || w.appRecords.notice) return false;
  const {slug,record,environment}=settingDetails(key);
  const {settings}=w.appRecords;
  if (settingDetails(key).history && settings.has(record)) return false;
  if (key==='hosting-running') {
    // Only the original pre-deployment timeline can receive the first readiness event.
    const pending=w.deployments.entries.find(d=>d.id==='build-88db17a');
    const next=journal(w.installation,[item.app],timestamp,'source-running');
    const deployment=next.entries.find(d=>d.summary?.change==='deploy');
    const environmentUpdate=next.environments.get(item.app.id)?.find(e=>e.name===environment);
    if (item.env.applied || item.env.webUrl || pending?.state!=='succeeded' ||
        pending.desired?.sourceCommit!=='88db17a' || pending.desired.digest!==item.env.desired?.digest ||
        !pending.evidence.some(e=>e.source==='registry' && e.result==='verified') ||
        !deployment || !environmentUpdate || deployment.applied?.digest!==pending.desired.digest ||
        w.deployments.entries.some(r=>r.id===deployment.id)) return false;
    w.deployments.entries.unshift(deployment);
    Object.assign(item.env,environmentUpdate);
  } else if (key==='hosting-recovered') {
    const previous=journal(w.installation,[item.app],timestamp,'upload-retried');
    if (!w.change || w.pastPromotions.has(w.change.plan.id)) return false;
    if (previous.entries.length!==4 || previous.entries.some(d=>w.deployments.entries.some(r=>r.id===d.id)) ||
        item.env.applied?.sourceCommit!=='9c1f4c2') return false;
    // Archive the successful decision so environment reads use the verified deployment and endpoint.
    w.pastPromotions.set(w.change.plan.id,w.change);
    w.change=undefined;
    w.deployments.entries.push(...previous.entries);
    for (const [id,operation] of previous.operations) w.deployments.operations.set(id,operation);
  } else if (key==='hosting-built') {
    // Import only older immutable records. Never apply an old build over the running release.
    const records=journal(w.installation,[item.app],timestamp,'source-running').entries;
    if (records.length!==2 || records.some(d=>w.deployments.entries.some(r=>r.id===d.id)) ||
        item.env.applied?.sourceCommit!=='9c1f4c2') return false;
    w.deployments.entries.push(...records);
  } else if (settingDetails(key).inspection) {
    if (settings.has(record) || w.appRecords.sources.has(item.app.id) ||
        item.app.environments[0]!==environment) return false;
    const mode=key==='hosting-document'?'inspect-file':'inspect';
    const data=appConfiguration(mode,item.app,environment);
    if (data.reference.digest!==data.definition.definitionDigest || data.definition.issues.length) return false;
    if (key==='hosting-staging' || key==='hosting-prepared') {
      if (data.definition.sourceKind!=='starter') return false;
    } else if (key==='hosting-document') {
      w.appRecords.sources.set(item.app.id,{kind:'compose_document',filename:data.reference.filename,text:data.text});
    } else {
      if (!data.reference.repository || !data.reference.tag) return false;
      w.appRecords.sources.set(item.app.id,{kind:'compose',composePath:data.reference.filename,
        repository:data.reference.repository,tag:data.reference.tag});
    }
    settings.set(record,data);
  } else if (slug==='workbench') {
    // Only the provider observation changes. No secret value is generated.
    const field=settings.get(record)?.config.secrets.find(row=>row.name==='SESSION_KEY');
    if (field?.status!=='set') return false;
    field.status=key==='vault-unreachable'?'unverifiable':'missing';
  } else {
    if (settings.has(record) || w.appRecords.sources.has(item.app.id)) return false;
    const mode=key==='hosting-defaults'?'defaults':key==='hosting-image-source'?'image-source':key==='hosting-missing'?'unmapped':key==='hosting-blocked'?'unsupported':w.appRecords.mode;
    const data=appConfiguration(mode,item.app,environment);
    if (key==='hosting-expired') {
      const account=w.access.byTeam.get(team)?.find(a=>a.id==='railway');
      if (!account || account.status!=='verified') return false;
      account.status='expired';
    }
    if (key==='field-applied') includeAppliedSecret(data,false);
    settings.set(record,data);
  }
  w.appRecords.notice=key;
  return true;
}

export function settingReceipt(w:World,key:SettingNotice) {
  const item=observedApp(w,key);
  if (!item || w.appRecords.notice!==key) return;
  const {record,path,label,environment,appId,slug,history}=settingDetails(key);
  if (history) {
    const rows=w.deployments.entries.filter(d=>d.scope.installationId===w.installation.id && d.scope.teamId===team &&
      d.scope.appId===appId && d.scope.environment===environment && (d.state==='succeeded' || (key==='hosting-recovered' && d.id==='build-9c1f4c2' && d.state==='failed')));
    const build=rows.find(d=>d.id==='build-88db17a');
    const live=rows.find(d=>d.id==='ee34d84a-5a6e-45aa-bf16-a14e5f587727');
    const current=rows.find(d=>d.id==='786bb67b-d5fd-4cce-ab06-129924ff26dd');
    if (build?.summary?.change!=='build_source' || build.summary.origin!=='github_actions' ||
        build.desired?.sourceCommit!=='88db17a' || !build.desired.images?.length ||
        !['ci','registry'].every(source=>build.evidence.some(e=>e.source===source && e.result==='verified')) ||
        live?.summary?.change!=='deploy' || live.applied?.digest!==build.desired.digest ||
        live.applied?.images?.[0]?.digest!==build.desired.images[0]?.digest ||
        !live.evidence.some(e=>e.source==='application' && e.result==='verified') ||
        !(build.summary.updatedAt<live.summary.updatedAt)) return;
    if (key==='hosting-running') {
      if (current || rows.length!==2 || item.env.applied?.digest!==live.applied.digest ||
          item.env.webUrl!=='https://studio-web-staging.studio.example') return;
    } else if (current?.applied?.sourceCommit!=='9c1f4c2' || current.applied.digest!==item.env.applied?.digest ||
        !current.summary || !(live.summary.updatedAt<current.summary.updatedAt)) return;
    if (key==='hosting-recovered') {
      const failed=rows.find(d=>d.id==='build-9c1f4c2');
      const retry=rows.find(d=>d.id==='retry-9c1f4c2');
      if (rows.length!==5 || failed?.state!=='failed' || failed.applied?.digest!==live.applied.digest ||
          failed.desired?.sourceCommit!=='9c1f4c2' || !failed.evidence.some(e=>e.source==='registry' && e.result==='failed') ||
          retry?.state!=='succeeded' || retry.desired?.sourceCommit!=='9c1f4c2' || retry.desired.digest!==current?.applied?.digest ||
          !retry.evidence.some(e=>e.source==='registry' && e.result==='verified') ||
          !current?.evidence.some(e=>e.source==='application' && e.result==='verified') ||
          !failed.summary || !retry.summary || !current.summary || !(live.summary.updatedAt<failed.summary.updatedAt &&
            failed.summary.updatedAt<retry.summary.updatedAt && retry.summary.updatedAt<current.summary.updatedAt)) return;
      const digest=createHash('sha256').update(JSON.stringify([key,build,live,failed,retry,current,w.pastPromotions.get('deploy-studio-web-retried')?.operation])).digest('hex');
      return {path,label,scope:'Product Engineering · staging',subject:item.app.displayName,reference:current.id+' · 9c1f4c2',
        summary:'Retried upload verified and HTTPS readiness passed',digest};
    }
    const entry=key==='hosting-built'?build:live;
    if (!path.endsWith('/'+entry.id)) return;
    const reference=entry.id+' · 88db17a';
    const summary=key==='hosting-built'?'GitHub Actions and registry verified':'HTTPS readiness passed';
    const digest=createHash('sha256').update(JSON.stringify([key,build,live,current])).digest('hex');
    return {path,label,scope:'Product Engineering · staging',subject:item.app.displayName,reference,summary,digest};
  }
  const data=w.appRecords.settings.get(record);
  if (!data || data.scope.teamId!==team || data.scope.appId!==appId || data.scope.environment!==environment ||
      data.definition.definitionDigest!==data.hosting.mappings?.definitionDigest) return;
  const session=data.config.secrets.find(s=>s.name==='SESSION_KEY');
  const inspection=settingDetails(key).inspection;
  if (inspection && (data.definition.sourceKind!==((key==='hosting-staging' || key==='hosting-prepared')?'starter':key==='hosting-document'?'compose_document':'compose') ||
      data.definition.definitionDigest!==data.reference.digest || (key==='hosting-document'?
        !!data.reference.repository || !!data.reference.tag : !data.reference.repository || data.reference.tag!=='v0.1.0'))) return;
  if (key==='hosting-staging') {
    const pin=w.editions.receipts.find(r=>r.teamId===team && r.id==='starter-010' && r.platformTitle==='Starter Web')?.pin;
    if (item.app.environments.length!==1 || environment!=='staging' || data.reference.filename!=='compose.yaml' ||
        pin?.kind!=='source' || pin.sourceTag!=='v0.1.0' || pin.sourceCommit!==data.reference.commit ||
        data.reference.repository!=='fractalsynapse/platfolio-starter-web' ||
        !w.access.byTeam.get(team)?.some(c=>c.id==='github' && c.status==='verified' &&
          c.allowedResources?.includes('fractalsynapse/platfolio-starter-web'))) return;
  }
  if (!inspection && slug==='workbench' && session?.status!==(key==='vault-unreachable'?'unverifiable':'missing')) return;
  if (key==='hosting-defaults' || key==='hosting-image-source') {
    const mapped=data.hosting.mappings.services.find(s=>s.service==='web');
    const defaults=data.definition.hostingDefaults;
    if (data.definition.sourceKind!=='starter' || data.reference.repository!=='fractalsynapse/platfolio-starter-web' ||
        data.reference.tag!=='v0.1.0' || data.reference.filename!=='compose.yaml' ||
        data.definition.definitionDigest!==data.reference.digest || data.hosting.revision!=='1' ||
        mapped?.runtime!=='container' || mapped.containerPort!==3000 || mapped.imageSource ||
        !mapped.inputs?.some(input=>input.input==='SESSION_KEY' && input.source==='secret' && input.name==='SESSION_KEY') ||
        session?.status!=='set' || (key==='hosting-defaults'?
          defaults?.filename!=='platfolio/hosting.yaml' || defaults.digest!==appConfiguration('defaults',item.app,environment).definition.hostingDefaults?.digest:
          !!defaults)) return;
  }
  if (key==='field-applied' && !data.config.secrets.some(s=>s.name==='EXCHANGE_SECRET' && s.status==='missing')) return;
  if (key==='hosting-expired' && !w.access.byTeam.get(team)?.some(a=>a.id==='railway' && a.status==='expired')) return;
  if ((key==='hosting-missing' || key==='hosting-blocked') &&
      (data.hosting.issues.length!==1 || data.hosting.issues[0]?.code!=='precondition_failed' ||
       !data.hosting.issues[0].message.includes(key==='hosting-blocked'?'cannot run':'Choose a database'))) return;
  const scope='Product Engineering · '+environment;
  if (key==='hosting-prepared') {
    const {plan,operation}=w.change!;
    const reference=record+' · CI · '+data.definition.definitionDigest;
    const summary='Organization repository verified · '+data.reference.tag+' · '+data.reference.commit;
    const digest=createHash('sha256').update(JSON.stringify([key,plan.digest,operation?.evidence,data.definition])).digest('hex');
    return {path,label,scope,subject:item.app.displayName,reference,summary,digest};
  }
  const reference=record+' · '+data.definition.definitionDigest;
  const subject=item.app.displayName;
  const summary=inspection?data.reference.filename+' · '+(data.reference.tag??'Uploaded document'):data.hosting.issues[0]?.message??(slug==='workbench'?'SESSION_KEY · '+session!.status:'Hosting revision '+data.hosting.revision+' · '+item.app.state);
  const digest=createHash('sha256').update(JSON.stringify([key,data.scope,data.definition,data.hosting,data.config,item.env.applied])).digest('hex');
  return {path,label,scope,subject,reference,summary,digest};
}
