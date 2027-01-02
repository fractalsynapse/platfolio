import type {World} from '../entities/world.ts';

export const eligibilityMail={
  'proposal-onboarding':{
    scenario:'newcomer',destination:'dashboard-create-team-team-credits-draft-06a700bf',
    path:'/dashboard/create-team?next=/proposals/guided-custom-domains',
    label:'Resume the guided domains proposal before joining a team',
    record:'First session · Guided custom domains · No memberships',
  },
  'funding-invitation':{
    scenario:'report-no-team',destination:'priority-credits-feedback-pf-1047-credit-review-team-credits-draft-no-team-3f02f1f0',
    path:'/priority-credits/feedback/review-dns',
    label:'Review PF-1047 funding while the team invitation is pending',
    record:'PF-1047 · 3 credits · Invitation pending',
  },
} as const;

type Notice=keyof typeof eligibilityMail;
export function eligibilityNotice(kind:string):kind is Notice {
  return Object.hasOwn(eligibilityMail,kind);
}

// Open an earlier, isolated owner history. A pending invitation confers no voting rights.
export function eligibilityMessage(source:World,prior:World,kind:Notice,base:string) {
  const reject=()=>new Response(null,{status:409});
  const {scenario,label,record,path}=eligibilityMail[kind];
  if (source.scenario!=='hub' || prior.scenario!==scenario || prior.teams.length ||
      !source.teams.some(t=>t.id==='fractalsynapse' && t.role==='owner')) return reject();
  for (const w of [source,prior])
    if (w.installation.id!=='hub' || w.installation.role!=='hub' || w.session.installationId!=='hub' ||
        w.session.subjectId!=='adrian' || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
        w.writes.size || w.change) return reject();
  if (kind==='funding-invitation') {
    const [invitation]=prior.invitations;
    const intent=prior.intents.get('review-dns');
    if (prior.invitations.length!==1 || invitation?.status!=='pending' ||
        invitation.address!==prior.session.verifiedPrimaryEmail || intent?.reportId!=='pf-1047' ||
        intent.confirmed || intent.stale || intent.credits!==3 ||
        prior.reports.get(intent.reportId)?.status!=='clarification_needed') return reject();
  } else if (prior.invitations.length || prior.intents.size ||
      !prior.priorities.proposals.some(row=>row.id==='guided-custom-domains' && row.votingOpen)) return reject();
  return new Response(`<!doctype html><html lang="en"><title>Team eligibility</title>
    <main><p>To adrian@studio.example</p><h1>Hub · Before team membership</h1>
    <p>${record}</p><a href="${base+path}">${label}</a></main></html>`,
    {headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
