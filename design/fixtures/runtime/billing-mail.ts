import type {World} from '../entities/world.ts';

// Independent owner statements. Opening a statement never performs a
// purchase, changes renewal, or publishes a contributor profile.
const statements={
  'development-new':['First monthly purchase','new',0,0],
  'development-change-capacity':['Saved request for 100 credits','active',50,50],
  'development-changed':['Next renewal set to 100 credits','active',50,100],
  'development-contributor':['Private contributor preference','active',50,50],
  'development-contributor-published':['Public contributor preference','active',50,50],
  'development-ending':['Renewal stopped after December','ending',50,0],
  'development-scheduled':['Pending subscription for 50 credits','pending',0,50],
  'development-credits':['December allocation available','active',50,50],
  'development-credits-quantity':['Saved quote for 25 credits','new',0,0],
  'development-credits-ending':['Final funded period before expiry','ending',50,0],
  'development-credits-payment-due':['Outstanding December payment','past_due',0,50],
} as const;
export type Statement=keyof typeof statements;
export function billingNotice(key:string):key is Statement {return Object.hasOwn(statements,key);}
export function statement(key:Statement) {
  const [subject,status,paid,next]=statements[key];
  const buyer=key.startsWith('development-credits');
  const team=buyer?'harbor-studio':'fractalsynapse';
  const heading=(buyer?'Harbor Studio':'Fractal Synapse')+' · Priority credits';
  const record='December 2026 · '+subject+' · Available '+(100+paid);
  return {status,paid,next,team,heading,record};
}
export const billingMail={
  'development-new':{"label": "Fractal Synapse · First monthly purchase", "path": "/dashboard/teams/fractalsynapse/development", "destination": "dashboard-teams-fractalsynapse-development-new-8a0c3b47", "scenario": "commerce-development-new"},
  'development-change-capacity':{"label": "Fractal Synapse · Saved request for 100 credits", "path": "/dashboard/teams/fractalsynapse/development?quantity=100", "destination": "dashboard-teams-fractalsynapse-development-change-capacity-8c3dd3db", "scenario": "commerce-development-change-capacity"},
  'development-changed':{"label": "Fractal Synapse · Next renewal set to 100 credits", "path": "/dashboard/teams/fractalsynapse/development", "destination": "dashboard-teams-fractalsynapse-development-changed-6f7f4c4f", "scenario": "commerce-development-changed"},
  'development-contributor':{"label": "Fractal Synapse · Private contributor preference", "path": "/dashboard/teams/fractalsynapse/development", "destination": "dashboard-teams-fractalsynapse-development-contributor-020eba3b", "scenario": "commerce-development-contributor"},
  'development-contributor-published':{"label": "Fractal Synapse · Public contributor preference", "path": "/dashboard/teams/fractalsynapse/development", "destination": "dashboard-teams-fractalsynapse-development-contributor-published-fdcbc461", "scenario": "commerce-development-contributor-published"},
  'development-ending':{"label": "Fractal Synapse · Renewal stopped after December", "path": "/dashboard/teams/fractalsynapse/development", "destination": "dashboard-teams-fractalsynapse-development-ending-df161937", "scenario": "commerce-development-ending"},
  'development-scheduled':{"label": "Fractal Synapse · Pending subscription for 50 credits", "path": "/dashboard/teams/fractalsynapse/development", "destination": "dashboard-teams-fractalsynapse-development-scheduled-16ac5fdd", "scenario": "commerce-development-scheduled"},
  'development-credits':{"label": "Harbor Studio · December allocation available", "path": "/dashboard/teams/harbor-studio/development", "destination": "dashboard-teams-harbor-studio-development-team-credits-draft-d75c5de5", "scenario": "commerce-development-credits"},
  'development-credits-quantity':{"label": "Harbor Studio · Saved quote for 25 credits", "path": "/dashboard/teams/harbor-studio/development?quantity=25", "destination": "dashboard-teams-harbor-studio-development-team-credits-draft-quantity-6ffcc8b9", "scenario": "commerce-development-credits-quantity"},
  'development-credits-ending':{"label": "Harbor Studio · Final funded period before expiry", "path": "/dashboard/teams/harbor-studio/development", "destination": "dashboard-teams-harbor-studio-development-team-credits-draft-ending-8a1ca25c", "scenario": "commerce-development-credits-ending"},
  'development-credits-payment-due':{"label": "Harbor Studio · Outstanding December payment", "path": "/dashboard/teams/harbor-studio/development", "destination": "dashboard-teams-harbor-studio-development-team-credits-draft-payment-due-f2b7d544", "scenario": "commerce-development-credits-payment-due"},

} as const;

export function billingMessage(source:World,target:World,event:Statement,base:string) {
  const reject=()=>new Response(null,{status:409});
  const {team,status,paid,next,record,heading}=statement(event);
  const {subscriptions,teamId,mode,budget,contributor}=target.commerce;
  if (source.scenario!=='hub' || target.scenario!=='commerce-'+event || mode!==event || teamId!==team ||
      !target.teams.some(t=>t.id===team && t.role==='owner') ||
      (team==='harbor-studio' && source.teams.some(t=>t.id===team)) ||
      contributor.listed!==(event==='development-contributor-published') ||
      contributor.profile?.handle!==team || budget.periodId!=='december-2026' || budget.projectId!=='platfolio' ||
      budget.freeCredits!==100 || budget.paidCredits!==paid || budget.usable!==100+paid ||
      budget.allocated || budget.supportUsed || budget.reserved) return reject();
  for (const w of [source,target]) {
    if (w.installation.id!=='hub' || w.installation.role!=='hub' || w.session.installationId!=='hub' ||
        w.session.subjectId!=='adrian' || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
        !w.teams.some(t=>t.id==='fractalsynapse' && t.role==='owner') || w.writes.size || w.change) return reject();
  }
  const sub=subscriptions[0];
  if (status==='new'?subscriptions.length!==0:
      subscriptions.length!==1 || !sub || sub.id!=='development' || sub.projectId!=='platfolio' ||
      sub.status!==status || sub.cycleId!==budget.periodId || sub.capacity!==paid || sub.nextCapacity!==next ||
      sub.revision!==1 || sub.renewsAt!==budget.endsAt || !!sub.outstandingInvoice!==(status==='past_due')) return reject();
  if (status==='past_due' && (sub?.outstandingInvoice?.state!=='open' ||
      sub.outstandingInvoice.amount.amountMinor!==2500 || sub.outstandingInvoice.amount.currency!=='usd')) return reject();
  const {path,label}=billingMail[event];
  return new Response(`<!doctype html><html lang="en"><title>Owner statements</title>
    <main><h1>${heading}</h1><p>To adrian@studio.example</p><p>${record}</p>
    <a href="${base+path}">${label}</a></main></html>`,{headers:{'content-type':'text/html;charset=utf-8',
      'cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
