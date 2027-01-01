import type {World} from '../entities/world.ts';
export const sandboxMail=
{
  "sandbox-host": {
    "source": "dashboard-ee4d911e",
    "scenario": "domains-workspace-add",
    "destination": "dashboard-teams-fractalsynapse-spokes-studio-sandbox-domains-add-952fa5d4",
    "path": "/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains",
    "label": "Prepare the Studio Sandbox hostname",
    "record": "Studio Sandbox provisioned · studio.example.test requested · no records yet"
  },
  "sandbox-records": {
    "source": "dashboard-ee4d911e",
    "scenario": "domains-workspace-records",
    "destination": "dashboard-teams-fractalsynapse-spokes-studio-sandbox-domains-d3b10720",
    "path": "/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains",
    "label": "Inspect issued Studio Sandbox records",
    "record": "Studio Sandbox provisioned · provider issued CNAME and TXT for studio.example.test"
  },
  "sandbox-manual": {
    "source": "dashboard-ee4d911e",
    "scenario": "domains-workspace-manual",
    "destination": "dashboard-teams-fractalsynapse-spokes-product-engineering-domains-manual-dns-528079d5",
    "path": "/dashboard/teams/fractalsynapse/spokes/studio-sandbox/domains",
    "label": "Copy the manual Studio Sandbox DNS values",
    "record": "Studio Sandbox provisioned · manual zone handoff for example.test · verification pending"
  }
} as const;
type Event=keyof typeof sandboxMail;
export function sandboxNotice(k:string):k is Event {return Object.hasOwn(sandboxMail,k);}
export function sandboxViews(k:Event) {return k==='sandbox-host'?[sandboxMail[k].destination]:
  [sandboxMail['sandbox-manual'].destination,sandboxMail['sandbox-records'].destination];}
export function sandboxMessage(source:World,target:World,k:Event,base:string) {
  const {record,path,label,scenario}=sandboxMail[k];
  const reject=()=>new Response(null,{status:409});
  const row=target.spokes.find(s=>s.id==='studio-sandbox');
  const dns=target.domains;
  if (source.scenario!=='hub'||target.scenario!==scenario||[source,target].some(w=>
      w.installation.id!=='hub'||w.installation.role!=='hub'||w.writes.size||w.change||
      w.session.subjectId!=='adrian'||w.session.installationId!=='hub'||w.session.verifiedPrimaryEmail!=='adrian@studio.example'||
      !w.teams.some(t=>t.id==='fractalsynapse'&&t.role==='owner'))||
      row?.state!=='succeeded'||row.site!=='https://sandbox.studio.example'||
      !source.spokes.some(s=>s.id===row.id&&s.packageReleaseId===row.packageReleaseId)||
      !dns.workspace||dns.hostname!=='studio.example.test'||dns.items.length!==(k==='sandbox-host'?0:1)) return reject();
  for (const domain of dns.items) {
    if (domain.hostname!==dns.hostname||domain.service!=='site'||domain.dns!=='pending'||domain.endpoint!=='pending'||
        domain.https!=='pending'||domain.identityVerified!==false||domain.records?.length!==2||
        !domain.records.every(r=>r.zone==='example.test'&&r.status==='pending')||
        !domain.records.some(r=>r.type==='CNAME'&&r.fullName===dns.hostname&&r.value==='studio.host.example')||
        !domain.records.some(r=>r.type==='TXT'&&r.fullName==='_verify.'+dns.hostname&&r.value==='platfolio-verification-example')) return reject();
  }
  return new Response(`<!doctype html><html lang="en"><title>DNS</title><main>
    <h1>Fractal Synapse · Sandbox DNS</h1><p>To adrian@studio.example</p>
    <p>${record}</p><a href="${base+path}">${label}</a></main></html>`,{headers:{
    'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
