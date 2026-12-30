import type {World} from '../entities/world.ts';

export const serviceEvents={
  'realm-unconfigured':['identity-setup','configure-services','Workspace services'],
  'identity-renamed':['dependencies','resize-service','Edit hosting settings'],
  'storage-withdrawn':['install','storage-missing','Workspace services'],
  'archives-published':['install','storage-choice','Workspace services'],
  'identity-withdrawn':['install','identity-blocked','Workspace services'],
  'grant-expired':['configure-services','hosting-blocked','App and target'],
  'grant-restored':['hosting-blocked','configure-services','Workspace services'],
  'storage-connected':['storage-choice','configure-services','Workspace services'],
  'alternative-connected':['storage-wait','configure-services','Workspace services'],
} as const;
export type ServiceEvent=keyof typeof serviceEvents;

// A provider observation changes the existing acquisition in place. Never
// replace the review world, approve an outstanding request or mutate its plan.
export function observeService(w:World,event:ServiceEvent) {
  if (event==='realm-unconfigured') {
    const team='product-engineering';
    const id=team+'-team-keycloak';
    const env=w.deployments.environments.get(id)?.find(e=>e.name==='production');
    const evidence=env?.evidence?.[0];
    const offer=w.services.unavailableIdentity;
    if (w.scenario!=='managed' || w.installation.role!=='spoke' || w.services.realm ||
        !w.teams.some(t=>t.id===team && t.role==='owner') ||
        w.services.catalog.some(c=>c.capability==='identity' && c.publicationState==='published') ||
        env?.state!=='healthy' || env.applied?.kind!=='release' ||
        env.applied.releaseId!=='shared-identity-0.1.0' || evidence?.result!=='verified' ||
        offer?.id!=='team-keycloak' || offer.publicationState!=='published') return false;
    // A replacement deployment has no configured application realm yet.
    const deploymentId='10000000-0000-4000-a000-000000000035';
    evidence.reference=deploymentId;
    w.services.realm={state:'unconfigured',deploymentId,canProvision:true,origin:'https://identity.studio.example'};
    return true;
  }
  if (event==='identity-renamed') {
    const team='product-engineering';
    const id=team+'-team-keycloak';
    const app=w.apps.find(a=>a.id===id && a.teamId===team && a.kind==='shared_service');
    const env=w.deployments.environments.get(id)?.find(e=>e.name==='production');
    const settings=w.appRecords.settings.get(id+'/production');
    const brand=settings?.config.nonsecretValues.find(v=>v.name==='UI_BRAND');
    if (w.scenario!=='managed' || w.installation.role!=='spoke' ||
        !w.teams.some(t=>t.id===team && t.role==='owner') ||
        app?.displayName!=='Team Keycloak' || brand?.value!==app.displayName ||
        env?.state!=='healthy' || env.applied?.kind!=='release' ||
        env.applied.releaseId!=='shared-identity-0.1.0' ||
        settings?.definition.services[0]?.name!=='keycloak') return false;
    // The service owner saved the new name and its matching public label.
    app.displayName=brand.value='Shared Identity Smoke';
    return true;
  }
  const appId='product-engineering-research-library';
  const item=w.appRecords.sources.get(appId);
  const env=w.deployments.environments.get(appId)?.find(row=>row.name==='production');
  const settings=w.appRecords.settings.get(appId+'/production');
  if (w.scenario!=='managed' || w.installation.role!=='spoke' || !settings ||
      settings.scope.teamId!=='product-engineering' || item?.kind!=='acquisition' ||
      item.releaseId!=='treeseed-0.1.0' || env?.state!=='unconfigured' || env.applied ||
      !w.teams.some(t=>t.id==='product-engineering' && t.role==='owner')) return false;
  const {catalog,bindings}=w.services;
  const railway=w.access.byTeam.get('product-engineering')?.find(c=>c.id==='railway');
  if (!railway || railway.status!==(event==='grant-restored'?'expired':'verified')) return false;
  if (event==='grant-expired'||event==='grant-restored') {
    railway.status=event==='grant-expired'?'expired':'verified';
    return true;
  }
  const id=event==='identity-withdrawn'?'team-keycloak':
    event==='storage-connected'||event==='alternative-connected'?'archives':'treedx';
  const service=catalog.find(c=>c.id===id && c.publicationState==='published');
  if (!service) return false;
  const binding=bindings.find(b=>b.serviceId===id && b.consumer.appId===appId && b.consumer.environment==='production');
  if (id==='treedx') {
    if (binding?.state!=='ready') return false;
    binding.state='revoked';
  }
  if (id==='archives') {
    if (event==='alternative-connected'?binding?.state!=='requested':!!binding) return false;
    if (bindings.some(b=>b.serviceId==='treedx')) return false;
    bindings.push({id:'treedx',consumer:settings.scope,serviceId:'treedx',contractVersion:service.version,state:'ready'});
    catalog.push({...service,id:'treedx',name:'TreeDX'});
  }
  if (event==='archives-published') catalog.push({...service,id:'archives',name:'Archives'});
  if (event==='identity-withdrawn') {
    w.services.unavailableIdentity=service;
    catalog.splice(catalog.indexOf(service),1);
  } else service.publicationState='retired';
  return true;
}
