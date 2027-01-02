import type {World} from '../entities/world.ts';
import {dnsPath} from '../operations/dns-choice.ts';

// These are independent observations from the owning team's DNS history.
// Reading one cannot change delegation, release pins, or the active endpoint.
export const domainMail={
  'domain-railway':{scenario:'domains-railway',path:dnsPath,
    destination:'dashboard-teams-product-engineering-apps-studio-workbench-environments-staging-domains-579a752a',
    label:'Inspect Studio Workbench before attaching a hostname',summary:'Railway address only',state:'absent'},
  'domain-records':{scenario:'domains-records',path:dnsPath,
    destination:'dashboard-teams-product-engineering-apps-studio-workbench-environments-staging-domains-dns-pending-e6dd2f30',
    label:'Copy the issued Studio Workbench DNS records',summary:'Waiting for routing and ownership records',state:'pending'},
  'domain-starter':{scenario:'domains-starter',path:'/dashboard/teams/product-engineering/apps/starter-web/environments/production/domains',
    destination:'dashboard-teams-product-engineering-apps-starter-web-environments-production-domains-integration-dns-verified-7a542645',
    label:'Check the Starter Web production endpoint',summary:'Verified production address',state:'verified'},
  'domain-missing':{scenario:'domains-missing',path:dnsPath,
    destination:'dashboard-teams-product-engineering-apps-starter-web-environments-production-domains-integration-connection-needed-a603d3c6',
    label:'Inspect the first Cloudflare connection request',summary:'No zone access or existing records',state:'absent'},
  'domain-wrong-zone':{scenario:'domains-wrong-zone',path:dnsPath,
    destination:'dashboard-teams-product-engineering-apps-starter-web-environments-production-domains-integration-connect-review-68289b14',
    label:'Investigate the rejected Cloudflare zone',summary:'Zone outside the requested hostname',state:'failed'},
  'domain-needed':{scenario:'domains-needed',path:dnsPath,
    destination:'dashboard-teams-workspace-apps-starter-web-environments-staging-domains-integration-cloudflare-zone-5bb72acf',
    label:'Inspect the outstanding Cloudflare access request',summary:'Matching zone permission required',state:'pending'},
  'domain-failed':{scenario:'domains-failed',path:dnsPath,
    destination:'dashboard-teams-workspace-apps-starter-web-environments-staging-domains-integration-managed-dns-failed-55e4f73c',
    label:'Inspect the failed Cloudflare record check',summary:'Record verification failed',state:'failed'},
  'domain-verified':{scenario:'domains-verified',path:dnsPath,
    destination:'dashboard-teams-workspace-apps-starter-web-environments-staging-domains-integration-cloudflare-verified-36bf0411',
    label:'Inspect the existing verified Cloudflare address',summary:'Existing zone and endpoint verified',state:'verified'},
} as const;
type DomainNotice=keyof typeof domainMail;
export function domainNotice(key:string):key is DomainNotice {return Object.hasOwn(domainMail,key);}
export const domainSource='dashboard-teams-product-engineering-d91ac6c7';

export function domainContext(key:DomainNotice) {
  const starter=key==='domain-starter';
  const app=starter?'starter-web':'studio-workbench';
  const environment=starter?'production':'staging';
  const hostname=starter?'starter.studio.example':'preview.studio.example';
  const heading=starter?'Starter Web · Production':'Studio Workbench · Staging';
  return {app,environment,hostname,heading,...domainMail[key]};
}

export function domainMessage(source:World,target:World,key:DomainNotice,origin:string) {
  const {scenario,state,hostname,heading,app,environment,label,path,summary}=domainContext(key);
  const team='product-engineering';
  const id=team+'-'+app;
  const reject=()=>new Response(null,{status:409});
  if (source.scenario!=='spoke' || target.scenario!==scenario ||
      [source,target].some(w=>w.installation.role!=='spoke' || w.installation.id!=='studio' ||
        w.session.subjectId!=='adrian' || w.session.installationId!==w.installation.id ||
        w.session.verifiedPrimaryEmail!=='adrian@studio.example' || w.writes.size ||
        !w.teams.some(t=>t.id===team && t.role==='owner')) ||
      !target.apps.some(a=>a.id===id && a.slug===app && a.teamId===team && a.environments.includes(environment)) ||
      !target.deployments.environments.get(id)?.some(e=>e.name===environment)) return reject();

  const dns=target.domains;
  if (dns.workspace || dns.hostname!==hostname || dns.service!=='web' || dns.provider!=='Cloudflare' ||
      'domains-'+dns.mode!==scenario || dns.history.length || dns.pending || dns.observation ||
      dns.items.length!==(state==='absent'?0:1)) return reject();
  if (state!=='absent') {
    const row=dns.items[0];
    const ready=state==='verified';
    const [route,proof]=row?.records??[];
    if (row?.id!=='record-'+hostname || row.hostname!==hostname || row.service!=='web' ||
        row.dns!==state || row.https!==(ready?'ready':'pending') || row.endpoint!==(ready?'verified':'pending') ||
        row.evidence?.[0]?.source!=='provider' || row.evidence[0].result!==state ||
        row.evidence[0].freshness!=='current' || row.records.length!==2 ||
        route?.type!=='CNAME' || route.fullName!==hostname || route.value!=='studio.host.example' ||
        proof?.type!=='TXT' || proof.fullName!=='_verify.'+hostname || proof.value!=='platfolio-verification-example' ||
        row.records.some(r=>r.zone!=='studio.example' || r.status!==(state==='failed'?'action_needed':state))) return reject();
  }
  return new Response(`<!doctype html><html lang="en"><title>Team domain history</title>
    <main><h1>${heading}</h1><p>To adrian@studio.example</p><p>${hostname} · ${summary}</p>
    <a href="${origin+path}">${label}</a></main></html>`,{headers:{
    'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'"}});
}
