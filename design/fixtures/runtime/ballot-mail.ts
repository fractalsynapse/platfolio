import type {World} from '../entities/world.ts';
import {guided,alerts,duplicate} from '../entities/priorities.ts';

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
  'converted':{scenario:'priorities-converted',path:'/proposals/guided-custom-domains?ballot=converted',label:'Compare the public feedback total with available Harbor Studio team credits',
    destination:'proposals-guided-custom-domains-converted-761a54b9'},
  'delivered':{scenario:'priorities-delivered',path:'/proposals/restore-diff',label:'Read the delivered backup comparison proposal',
    destination:'proposals-restore-diff-team-credits-draft-c5dbd1c3'},
  'before-merge':{scenario:'priorities-before-merge',path:'/proposals/keep-dns-verification-status?ballot=before-merge',label:'Open the December ballot snapshot with four credits on Keep DNS verification status',
    destination:'proposals-keep-dns-verification-status-duplicate-vote-6e88b909'},
  'merge-result':{scenario:'priorities-merge-result',path:'/proposals/keep-dns-verification-status',label:'Read the owner receipt for four transferred credits',
    destination:'proposals-guided-custom-domains-merge-result-3a0866ac'},
  'merged':{scenario:'priorities-merged',path:'/proposals/keep-dns-verification-status',label:'Follow the original bookmarked proposal after consolidation',
    destination:'proposals-guided-custom-domains-team-credits-draft-merged-4af67d64'},
  'guide-opening':{scenario:'public',path:'/proposals/guided-custom-domains',label:'Read the public voting announcement for domain setup',
    destination:'proposals-guided-custom-domains-4fb34af6'},
  'guide-delivery':{scenario:'delivered',path:'/proposals/guided-custom-domains',label:'Read the public delivery announcement for domain setup',
    destination:'proposals-guided-custom-domains-delivered-a2530bbf'},
  'directory':{scenario:'contributors',path:'/contributors',label:'Open the public Platfolio contributor directory',
    destination:'contributors-5725bafd'},
  'recognition':{scenario:'credit-tiers',path:'/contributors',label:'Compare the public credit tiers for four participating teams',
    destination:'contributors-team-credits-draft-cf3782fc'},
  'edit':{scenario:'priorities-edit',path:guide+'edit',label:'Inspect the team editor link from the proposal',
    destination:'proposals-guided-custom-domains-team-credits-draft-ballot-df19d67d'},
} as const;
export type BallotMail=keyof typeof ballotMail;

export function ownerLink(kind:BallotMail) {
  return kind==='harbor' || kind==='first' || kind==='north';
}
export function merger(kind:BallotMail) {
  return kind==='merged'||kind==='merge-result';
}
export function recognition(kind:BallotMail) {
  return kind==='directory'||kind==='recognition';
}
export function publicNotice(kind:BallotMail) {
  return merger(kind)||kind==='delivered'||guideNotice(kind)||recognition(kind);
}
export function guideNotice(kind:BallotMail) {
  return kind==='guide-opening'||kind==='guide-delivery';
}
export function proposalNotice(kind:BallotMail) {
  if (kind==='directory') return 'Platfolio · Ten listed teams · Four public tiers';
  if (kind==='recognition') return 'Platfolio · Priority credit recognition · One team per tier';
  if (kind==='guide-opening') return 'Guide custom domain setup · Voting open · Public edition 2';
  if (kind==='guide-delivery') return 'Guide custom domain setup · Delivered · Public edition 2';
  if (kind==='delivered') return 'Compare backups before restoring · Delivered';
  return mergeReceipt(kind);
}
export function mergeReceipt(kind:BallotMail) {
  if (kind==='merged') return 'Saved address · Keep DNS verification status · Now merged into Guide custom domain setup';
  if (kind==='merge-result') return 'Allocation receipt · 4 transferred · Guide custom domain setup 5 → 9 · Expiry alerts 4 · Available 137';
  return '';
}
export function savedLink(kind:BallotMail) {
  return kind==='saved'||kind==='reallocated'||kind==='vote-saved';
}
export function ownerLedger(kind:BallotMail) {
  if (merger(kind)||kind==='before-merge') {
    const merged=merger(kind);
    return {name:'Harbor Studio',team:'harbor-studio',guide:merged?9:5,alert:4,paid:50,allocated:13,usable:137,
      summary:'December 2026 · Domain guide '+(merged?9:5)+' · DNS status '+(merged?0:4)+' · Expiry alerts 4 · Available 137'};
  }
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
  if (!Object.hasOwn(ballotMail,event) || source.scenario!==(ownerLink(event)?'hub':merger(event)?'priorities-before-merge':savedLink(event)?'priorities-ballot-saved':'priorities-compare') ||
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
    // The archived announcement opens a separate public visitor document.
    // It cannot inherit or modify the recipient's private team ballot.
    if (w===target && recognition(event)) {
      const expected=event==='directory'?['northstar,harbor','meridian,daybreak,signalgrove','openfield,paperline','fern,blueoak,copperline']:
        ['northstar','harbor','meridian','fern'];
      if (w.teams.some(t=>t.id===ledger.team) || allocations.size ||
          w.contributors.length!==(event==='directory'?10:4) ||
          expected.some((handles,i)=>w.contributors.filter(t=>t.tier===i+1).map(t=>t.team).join()!==handles) ||
          w.contributors.some(t=>!t.profile.public || t.profile.handle!==t.team ||
            t.profile.website!=='https://'+t.team+'.example')) return reject();
      continue;
    }
    if (w===target && guideNotice(event)) {
      const guide=proposals.find(p=>p.id===guided);
      const active=event==='guide-opening';
      if (w.teams.some(t=>t.id===ledger.team) || allocations.size || !guide ||
          guide.projectId!=='platfolio' || guide.currentEditionId!=='current' || guide.edition?.revision!==2 ||
          guide.title!=='Guide custom domain setup' || guide.totalCredits!==90 || guide.votingOpen!==active ||
          guide.state!==(active?'voting':'delivered')) return reject();
      continue;
    }
    const snapshot=w===source && event==='before-merge'?ownerLedger('harbor'):
      w===source && merger(event)?ownerLedger('before-merge'):ledger;
    const before=w.scenario==='priorities-before-merge';
    if (before || merger(event)) {
      const old=proposals.find(p=>p.id===duplicate);
      const guide=proposals.find(p=>p.id===guided);
      if (!old || !guide || old.projectId!=='platfolio' || old.votingOpen!==before ||
          old.state!==(before?'voting':'merged') || old.canonicalProposalId!==(before?undefined:guided) ||
          old.totalCredits!==(before?64:0) || guide.totalCredits!==(before?95:99) ||
          allocations.get(duplicate)!==(before?4:undefined)) return reject();
    }
    if (event==='converted' && (w.priorities.personal!==0 ||
        !proposals.some(p=>p.id===guided && p.feedbackCredits===12 && p.totalCredits===95))) return reject();
    if (event==='delivered' && !proposals.some(p=>p.id==='restore-diff' && p.state==='delivered' && !p.votingOpen)) return reject();
    if (teamId!==ledger.team || !w.teams.some(t=>t.id===teamId && t.role==='owner') ||
        budget.periodId!=='december-2026' || budget.projectId!=='platfolio' || budget.allocated!==snapshot.allocated || budget.paidCredits!==ledger.paid ||
        budget.usable!==snapshot.usable || budget.reserved || budget.supportUsed || w.writes.size ||
        allocations.size!==(before?3:snapshot.allocated?2:0) || (allocations.get(guided)??0)!==snapshot.guide || (allocations.get(alerts)??0)!==ledger.alert ||
        ![guided,alerts].every(id=>proposals.some(p=>p.id===id && p.votingOpen && p.projectId==='platfolio')))
      return reject();
  }
  const {path,label}=ballotMail[event];
  return new Response(`<!doctype html><html lang="en"><title>Saved proposal links</title>
    <main><h1>${ledger.name} · Platfolio priorities</h1><p>To adrian@studio.example</p>
    <p>${ledger.summary}</p>${publicNotice(event)?'<p>'+proposalNotice(event)+'</p>':''}
    <a href="${base+path}">${label}</a></main></html>`,{headers:{'content-type':'text/html;charset=utf-8',
      'cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
