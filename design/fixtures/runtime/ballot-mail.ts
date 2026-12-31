import type {World} from '../entities/world.ts';
import {guided,alerts} from '../entities/priorities.ts';

export const teamPriorities='/dashboard/teams/harbor-studio/projects/platfolio/priorities';
const guide='/proposals/guided-custom-domains?ballot=';
export const ballotMail={
  harbor:{scenario:'priorities-compare',path:teamPriorities,label:'Open the Harbor Studio owner shortlist',
    destination:'dashboard-teams-harbor-studio-projects-platfolio-priorities-team-credits-draft-3749e2d8'},
  first:{scenario:'priorities-empty',path:teamPriorities,label:'Inspect the original Harbor Studio ballot before funding proposals',
    destination:'dashboard-teams-harbor-studio-projects-platfolio-priorities-team-credits-draft-first-use-77d6ddfa'},
  north:{scenario:'priorities-northstar',path:teamPriorities.replace('harbor-studio','northstar-studio'),label:'Open the free Northstar Studio owner ballot',
    destination:'dashboard-teams-northstar-studio-projects-platfolio-priorities-team-credits-draft-334bf3aa'},
  'personal-review':{scenario:'priorities-personal-review',path:guide+'personal-review',label:'Open the archived personal review link',
    destination:'proposals-guided-custom-domains-personal-review-a1f1fe8a'},
  'personal-saved':{scenario:'priorities-personal-saved',path:guide+'personal-saved',label:'Inspect the historical personal ballot receipt',
    destination:'proposals-guided-custom-domains-personal-saved-c6751067'},
  'reallocate':{scenario:'priorities-reallocate',path:guide+'reallocate',label:'Open the proposed redistribution of two credits',
    destination:'proposals-guided-custom-domains-reallocate-eced3036'},
  'reallocation-review':{scenario:'priorities-reallocation-review',path:guide+'reallocation-review',label:'Compare the proposed redistribution with both current allocations',
    destination:'proposals-guided-custom-domains-reallocation-review-846ef0b5'},
  'vote':{scenario:'priorities-vote',path:guide+'vote',label:'Read the current team allocation from the proposal',
    destination:'proposals-guided-custom-domains-vote-2994880d'},
  'vote-review':{scenario:'priorities-vote-review',path:guide+'vote-review',label:'Check both proposed votes before editing the team ballot',
    destination:'proposals-guided-custom-domains-vote-review-8bed9457'},
  'stale':{scenario:'priorities-stale',path:guide+'stale',label:'Read the stale proposal link before refreshing the team ballot',
    destination:'proposals-guided-custom-domains-stale-24264035'},
  'outdated':{scenario:'priorities-outdated',path:guide+'outdated',label:'Inspect the outdated allocation warning for Harbor Studio',
    destination:'proposals-guided-custom-domains-team-credits-draft-stale-1f7d0dc5'},
  'saved':{scenario:'priorities-saved',path:guide+'saved',label:'Read the saved Harbor Studio team ballot',
    destination:'proposals-guided-custom-domains-team-credits-draft-saved-c239beda'},
  'vote-saved':{scenario:'priorities-vote-saved',path:guide+'vote-saved',label:'Inspect the saved team vote receipt',
    destination:'proposals-guided-custom-domains-vote-saved-3f846b1e'},
  'reallocated':{scenario:'priorities-reallocated',path:guide+'reallocated',label:'Confirm the saved seven and two credit split',
    destination:'proposals-guided-custom-domains-saved-7cffe476'},
  'edit':{scenario:'priorities-edit',path:guide+'edit',label:'Inspect the team editor link from the proposal',
    destination:'proposals-guided-custom-domains-team-credits-draft-ballot-df19d67d'},
} as const;
export type BallotMail=keyof typeof ballotMail;

export function ownerLink(kind:BallotMail) {
  return kind==='harbor' || kind==='first' || kind==='north';
}
export function savedLink(kind:BallotMail) {
  return kind==='saved'||kind==='reallocated'||kind==='vote-saved';
}
export function ownerLedger(kind:BallotMail) {
  const empty=kind==='first',north=kind==='north';
  const name=north?'Northstar Studio':'Harbor Studio';
  const team=north?'northstar-studio':'harbor-studio';
  const guide=north?2:empty?0:savedLink(kind)?7:5,alert=north?1:empty?0:savedLink(kind)?2:4;
  const paid=north?0:50;
  const allocated=guide+alert;
  const usable=100+paid-allocated;
  const summary='December 2026 · Domain guide '+guide+' · Expiry alerts '+alert+' · Available '+usable;
  return {name,team,guide,alert,paid,allocated,usable,summary};
}

// Old personal links are evidence of closed ballots. None of the links grants
// eligibility or applies a draft to the current team.
export function ballotMessage(source:World,target:World,event:BallotMail,base:string) {
  const reject=()=>new Response(null,{status:409});
  if (!Object.hasOwn(ballotMail,event) || source.scenario!==(ownerLink(event)?'hub':savedLink(event)?'priorities-ballot-saved':'priorities-compare') ||
      target.scenario!==ballotMail[event].scenario || target.priorities.personal!==(event==='personal-saved'?1:0))
    return reject();
  const ledger=ownerLedger(event);
  for (const w of [source,target]) {
    const {budget,teamId}=w.commerce;
    const {allocations,proposals}=w.priorities;
    if (w.installation.role!=='hub' || w.installation.id!=='hub' || w.session.installationId!=='hub' ||
        w.session.subjectId!=='adrian' || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
        w.writes.size) return reject();
    if (w===source && ownerLink(event)) {
      if (w.teams.some(t=>t.id===ledger.team)) return reject();
      continue;
    }
    if (teamId!==ledger.team || !w.teams.some(t=>t.id===teamId && t.role==='owner') ||
        budget.periodId!=='december-2026' || budget.projectId!=='platfolio' || budget.allocated!==ledger.allocated || budget.paidCredits!==ledger.paid ||
        budget.usable!==ledger.usable || budget.reserved || budget.supportUsed || w.writes.size ||
        allocations.size!==(ledger.allocated?2:0) || (allocations.get(guided)??0)!==ledger.guide || (allocations.get(alerts)??0)!==ledger.alert ||
        ![guided,alerts].every(id=>proposals.some(p=>p.id===id && p.votingOpen && p.projectId==='platfolio')))
      return reject();
  }
  const {path,label}=ballotMail[event];
  return new Response(`<!doctype html><html lang="en"><title>Saved proposal links</title>
    <main><h1>${ledger.name} · Platfolio priorities</h1><p>To adrian@studio.example</p>
    <p>${ledger.summary}</p>
    <a href="${base+path}">${label}</a></main></html>`,{headers:{'content-type':'text/html;charset=utf-8',
      'cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
