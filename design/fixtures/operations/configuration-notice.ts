import {createHash} from 'node:crypto';
import type {World} from '../entities/world.ts';
import {appConfiguration,includeAppliedSecret} from './apps.ts';

const team='product-engineering';
const base='/dashboard/teams/'+team+'/apps/';
export const settingNotices={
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
  return {label,slug,environment,scenario,appId,record:appId+'/'+environment,
    path:base+slug+'/environments/'+environment+'/configuration'+query};
}

function observedApp(w:World,key:SettingNotice) {
  if (!Object.hasOwn(settingNotices,key) || w.scenario!=='app-variables' || w.installation.id!=='studio' ||
      w.installation.role!=='spoke' || w.session.installationId!=='studio' || w.session.subjectId!=='adrian' ||
      w.session.verifiedPrimaryEmail!=='adrian@studio.example' || !w.teams.some(t=>t.id===team && t.role==='owner')) return;
  const {appId,environment,slug}=settingDetails(key);
  const app=w.apps.find(a=>a.teamId===team && a.id===appId && a.slug===slug && a.environments.includes(environment));
  const env=w.deployments.environments.get(appId)?.find(e=>e.name===environment);
  if (!app || !env || (slug==='shared-identity' ? app.kind!=='shared_service' || app.state!=='ready' :
      app.state!=='running' || !env.applied || (slug==='field-notes' && env.applied.releaseId!=='0.2.2'))) return;
  return {app,env};
}

export function observeSetting(w:World,key:SettingNotice) {
  const item=observedApp(w,key);
  if (!item || w.writes.size || w.appRecords.notice) return false;
  const {slug,record,environment}=settingDetails(key);
  const {settings}=w.appRecords;
  if (slug==='workbench') {
    // Only the provider observation changes. No secret value is generated.
    const field=settings.get(record)?.config.secrets.find(row=>row.name==='SESSION_KEY');
    if (field?.status!=='set') return false;
    field.status=key==='vault-unreachable'?'unverifiable':'missing';
  } else {
    if (settings.has(record) || w.appRecords.sources.has(item.app.id)) return false;
    const data=appConfiguration(w.appRecords.mode,item.app,environment);
    if (key==='field-applied') includeAppliedSecret(data,false);
    settings.set(record,data);
  }
  w.appRecords.notice=key;
  return true;
}

export function settingReceipt(w:World,key:SettingNotice) {
  const item=observedApp(w,key);
  if (!item || w.appRecords.notice!==key) return;
  const {record,path,label,environment,appId,slug}=settingDetails(key);
  const data=w.appRecords.settings.get(record);
  if (!data || data.scope.teamId!==team || data.scope.appId!==appId || data.scope.environment!==environment ||
      data.definition.definitionDigest!==data.hosting.mappings?.definitionDigest) return;
  const session=data.config.secrets.find(s=>s.name==='SESSION_KEY');
  if (slug==='workbench' && session?.status!==(key==='vault-unreachable'?'unverifiable':'missing')) return;
  if (key==='field-applied' && !data.config.secrets.some(s=>s.name==='EXCHANGE_SECRET' && s.status==='missing')) return;
  const scope='Product Engineering · '+environment;
  const reference=record+' · '+data.definition.definitionDigest;
  const subject=item.app.displayName;
  const summary=slug==='workbench'?'SESSION_KEY · '+session!.status:'Hosting revision '+data.hosting.revision+' · '+item.app.state;
  const digest=createHash('sha256').update(JSON.stringify([key,data.scope,data.definition,data.hosting,data.config,item.env.applied])).digest('hex');
  return {path,label,scope,subject,reference,summary,digest};
}
