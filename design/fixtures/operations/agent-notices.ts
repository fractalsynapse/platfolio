import {timestamp,type World} from '../entities/world.ts';
import {decisionFor} from './decisions.ts';
import {decisionScenarios} from '../scenarios/decisions.ts';

const team='product-engineering';
const app=team+'-studio-web';
const id='mcp-redeploy-studio-web-staging';
const plan='/dashboard/changes/'+id;
const job='/dashboard/operations/'+id;
const verified='dashboard-operations-mcp-redeploy-studio-web-staging-verified-f9a480ad';
export const notices={
  stale:{source:'dashboard-teams-product-engineering-activity-studio-web-staging-cbece8d2',
    label:'Review the staging pin conflict',path:plan,scenario:'review-mcp-redeploy-studio-web-staging-stale'},
  member:{source:'dashboard-changes-mcp-redeploy-studio-web-staging-8444ba3f',
    label:'Inspect the pending request after ownership transfer',path:plan,scenario:'review-mcp-redeploy-studio-web-staging-member'},
  activity:{source:verified,label:'Inspect the staging Activity receipt',path:job,scenario:'job-mcp-redeploy-studio-web-staging-from-activity'},
  references:{source:verified,label:'Compare the MCP operation references',path:job,scenario:'job-mcp-redeploy-studio-web-staging-mcp-references'},
} as const;
export type AgentNotice=keyof typeof notices;

function authorized(w:World,role:'owner'|'member') {
  const grant=w.admin.grants.find(g=>g.id==='gr-061');
  return w.installation.id==='studio' && w.installation.role==='spoke' &&
    w.session?.installationId==='studio' && w.session.verifiedPrimaryEmail==='adrian@studio.example' &&
    w.teams.some(t=>t.id===team && t.role===role) &&
    grant?.state==='active' && grant.scope.installationId==='studio' && grant.scope.teamId===team &&
    grant.scope.appId===app && grant.scope.environment==='staging' && grant.capabilities.includes('getOperation');
}

function successful(w:World) {
  const c=w.change;
  return c?.plan.id===id && c.plan.action==='redeploy' && c.plan.scope.teamId===team &&
    c.plan.scope.installationId==='studio' && c.plan.scope.appId===app && c.plan.scope.environment==='staging' &&
    c.approval?.planId===id && c.approval.digest===c.plan.digest && !c.plan.blockers.length &&
    c.operation?.id===id && c.operation.planId===id && c.operation.state==='succeeded' &&
    c.operation.evidence.some(e=>e.source==='provider' && e.result==='verified' && e.reference?.includes('9c1f4c2'));
}

// Never issue a grant, approve a digest or execute a deploy from a notice.
export function observeAgent(w:World,event:AgentNotice) {
  if (!Object.hasOwn(notices,event) || !authorized(w,'owner')) return false;
  const scenario=notices[event].scenario;
  const seed=decisionScenarios[scenario];
  if (event==='stale') {
    if (w.scenario!=='redeploy-verified' || w.incidentPlans.has(id) ||
        w.change?.plan.id!=='redeploy-studio-web-staging' || w.change.operation?.state!=='succeeded' ||
        !w.apps.some(a=>a.id===app && a.teamId===team && a.environments.includes('staging'))) return false;
    const incoming=decisionFor(scenario,w.installation,timestamp);
    if (!incoming || incoming.plan.id!==id || incoming.approval || incoming.operation ||
        incoming.plan.blockers[0]?.message!==seed.note || !seed.note.includes('pin changed')) return false;
    w.incidentPlans.set(id,incoming);
  } else if (event==='member') {
    const c=w.change;
    const owner=w.teams.find(t=>t.id===team)!;
    const roster=w.members.get(team);
    const current=roster?.find(m=>m.id===w.session!.subjectId);
    const sam=roster?.find(m=>m.id==='sam');
    if (w.scenario!=='review-mcp-redeploy-studio-web-staging' || c?.plan.id!==id ||
        c.plan.scope.teamId!==team || c.plan.scope.appId!==app || c.plan.scope.environment!=='staging' ||
        c.approval || c.operation || c.plan.blockers.length || current?.role!=='owner' || sam?.role!=='member') return false;
    sam.role='owner';
    owner.role=current.role='member';
    c.decision=seed;
  } else {
    // Reconcile the existing verified observation against a second ledger.
    // Preserve the operation, its approval and the actual provider evidence.
    if (w.scenario!=='job-mcp-redeploy-studio-web-staging-verified' || !successful(w)) return false;
    const c=w.change!;
    const result=c.operation!.evidence.find(e=>e.source==='application' && e.result==='verified');
    if (!result || result.reference!==decisionScenarios['job-mcp-redeploy-studio-web-staging-verified'].note ||
        !c.operation!.evidence.some(e=>e.source==='platfolio' && e.reference?.includes('GR-061'))) return false;
    result.reference=seed.note;
    c.decision=seed;
  }
  return true;
}

export function agentMessage(w:World,event:AgentNotice,prefix:string) {
  const {scenario,label,path}=notices[event];
  const c=event==='stale'?w.incidentPlans.get(id):w.change;
  if (!authorized(w,event==='member'?'member':'owner') || c?.plan.id!==id ||
      c.decision!==decisionScenarios[scenario] || (path===job?!successful(w):!!c.approval || !!c.operation))
    return new Response(null,{status:409});
  return new Response(`<!doctype html><html lang="en"><title>Deployment assistant</title><main>
    <h1>Product Engineering</h1><p>To adrian@studio.example</p><p>Studio Web · Staging · GR-061</p>
    <p>${decisionScenarios[scenario].note}</p><a href="${prefix+path}">${label}</a></main></html>`,{
    headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}

export const activeGrant={
  scenario:'admin-granted',path:'/dashboard/teams/product-engineering/settings?agent=granted',
  destination:'dashboard-teams-product-engineering-settings-agent-access-grant-active-de00eefc',
  label:'Read the original Studio Web staging access receipt',
  record:'gr-061 · Deployment assistant · Studio Web staging',
} as const;
export function grantReceipt(source:World,target:World,base:string) {
  const reject=()=>new Response(null,{status:409});
  if (source.scenario!=='admin-access' || target.scenario!==activeGrant.scenario) return reject();
  for (const w of [source,target]) {
    const [grant]=w.admin.grants;
    if (!authorized(w,'owner') || w.session.subjectId!=='adrian' || w.change || w.writes.size ||
        w.admin.grants.length!==1 || w.admin.keys.length || grant?.clientId!=='assistant' ||
        grant.authentication!=='api_key' || grant.name!=='Deployment assistant' ||
        grant.capabilities.join()!=='listDeployments,getOperation' || grant.expiresAt!=='2027-01-25T15:24:00Z')
      return reject();
  }
  return new Response(`<!doctype html><html lang="en"><title>Grant receipt</title>
    <main><p>To adrian@studio.example</p><h1>Product Engineering · Agent access</h1>
    <p>${activeGrant.record}</p><a href="${base+activeGrant.path}">${activeGrant.label}</a></main></html>`,
    {headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
