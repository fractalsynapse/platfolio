import type {World} from '../entities/world.ts';

export function authorizedBinding(w:World,state:'requested'|'approved') {
  const {bindings,requests}=w.services;
  const [binding]=bindings;
  const [request]=requests;
  return w.installation.role==='spoke' && w.installation.id==='studio' &&
    w.session?.installationId===w.installation.id && w.session.verifiedPrimaryEmail==='adrian@studio.example' &&
    ['northline','product-engineering'].every(id=>w.teams.some(t=>t.id===id && t.role==='owner')) &&
    bindings.length===1 && requests.length===1 && request?.id==='workbench' && binding?.id==='access' &&
    request.callback==='https://workbench.studio.example/auth/callback' &&
    [binding,request].every(r=>r.state===state && r.serviceId==='identity' && r.contractVersion==='1.0.0' &&
      r.consumer.installationId===w.installation.id && r.consumer.teamId==='product-engineering' &&
      r.consumer.appId==='product-engineering-workbench' && r.consumer.environment==='staging');
}

export function accessNotification(w:World,prefix:string) {
  const app=w.apps.find(a=>a.id===w.services.bindings[0]?.consumer.appId);
  if (!authorizedBinding(w,'approved') || app?.teamId!=='product-engineering' ||
      app.slug!=='workbench' || !app.environments.includes('staging')) return new Response(null,{status:409});
  const href=prefix+'/dashboard/teams/'+app.teamId+'/apps/'+app.slug+'/environments/staging/dependencies?binding=access';
  return new Response(`<!doctype html><html lang="en"><title>Access approved</title>
    <main><h1>Northline Identity approved</h1><p>To adrian@studio.example</p>
    <p>Product Engineering · Workbench · Staging</p><a href="${href}">Review Workbench access</a></main></html>`,{
    headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"},
  });
}
