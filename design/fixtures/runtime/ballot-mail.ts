import type {World} from '../entities/world.ts';
import {guided,alerts} from '../entities/priorities.ts';

export const teamPriorities='/dashboard/teams/harbor-studio/projects/platfolio/priorities';
const guide='/proposals/guided-custom-domains?ballot=';
export const ballotMail={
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
  'edit':{scenario:'priorities-edit',path:guide+'edit',label:'Inspect the team editor link from the proposal',
    destination:'proposals-guided-custom-domains-team-credits-draft-ballot-df19d67d'},
} as const;
export type BallotMail=keyof typeof ballotMail;

// Old personal links are evidence of closed ballots. None of the links grants
// eligibility or applies a draft to the current team.
export function ballotMessage(source:World,target:World,event:BallotMail,base:string) {
  const reject=()=>new Response(null,{status:409});
  if (!Object.hasOwn(ballotMail,event) || source.scenario!=='priorities-compare' ||
      target.scenario!==ballotMail[event].scenario || target.priorities.personal!==(event==='personal-saved'?1:0))
    return reject();
  for (const w of [source,target]) {
    const {budget,teamId}=w.commerce;
    const {allocations,proposals}=w.priorities;
    if (w.installation.role!=='hub' || w.installation.id!=='hub' || w.session.installationId!=='hub' ||
        w.session.subjectId!=='adrian' || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
        teamId!=='harbor-studio' || !w.teams.some(t=>t.id===teamId && t.role==='owner') ||
        budget.periodId!=='december-2026' || budget.projectId!=='platfolio' || budget.allocated!==9 ||
        budget.usable!==141 || budget.reserved || budget.supportUsed || w.writes.size ||
        allocations.size!==2 || allocations.get(guided)!==5 || allocations.get(alerts)!==4 ||
        ![guided,alerts].every(id=>proposals.some(p=>p.id===id && p.votingOpen && p.projectId==='platfolio')))
      return reject();
  }
  const {path,label}=ballotMail[event];
  return new Response(`<!doctype html><html lang="en"><title>Saved proposal links</title>
    <main><h1>Harbor Studio · Platfolio priorities</h1><p>To adrian@studio.example</p>
    <p>December 2026 · Domain guide 5 · Expiry alerts 4 · Available 141</p>
    <a href="${base+path}">${label}</a></main></html>`,{headers:{'content-type':'text/html;charset=utf-8',
      'cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
