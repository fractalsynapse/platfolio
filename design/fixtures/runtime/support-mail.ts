import type {World} from '../entities/world.ts';

const root='/dashboard/teams/fractalsynapse/support/platfolio';
const draftPath=root+'/drafts/dp-014';
export const supportMail={
  'triage-released':{scenario:'triage-released',destination:'dashboard-teams-fractalsynapse-support-platfolio-reviews-guided-custom-domains-delivered-d5fb8476',
    path:root+'/reviews/review-dns',label:'Inspect the Studio delivery receipt for Field Notes 0.2.1',record:'Review DNS · Field Notes 0.2.1 delivered'},
  'triage-overlap':{scenario:'triage-overlap',destination:'dashboard-teams-fractalsynapse-support-platfolio-reviews-guided-custom-domains-merge-candidate-96af58a8',
    path:root+'/reviews/review-dns',label:'Compare overlapping DNS proposals in the Studio technical queue',record:'Review DNS · Overlap under review'},
  'triage-age':{scenario:'triage-age',destination:'dashboard-teams-fractalsynapse-support-platfolio-f7fd851e',
    path:root,label:'Review the original Studio publisher inbox by queue age',record:'PF-1047 · Queue age'},
  'triage-draft':{scenario:'triage-draft',destination:'dashboard-teams-fractalsynapse-support-platfolio-drafts-dp-014-team-credits-draft-71d33c05',
    path:draftPath,label:'Review the private DNS refresh draft before publication',record:'DP-014 · DNS refresh'},
  'triage-distinct':{scenario:'triage-distinct',destination:'dashboard-teams-fractalsynapse-support-platfolio-drafts-dp-015-074b94c1',
    path:draftPath,label:'Inspect the separate DNS expiry warning proposal',record:'DP-014 · DNS expiry warning'},
  'triage-compare':{scenario:'triage-compare',destination:'dashboard-teams-fractalsynapse-support-platfolio-drafts-dp-014-compare-f482a0c3',
    path:draftPath,label:'Compare the suggested duplicate with the canonical proposal',record:'DP-014 · guided-custom-domains'},
} as const;
export type SupportMail=keyof typeof supportMail;
export function supportNotice(value:string):value is SupportMail {
  return Object.hasOwn(supportMail,value);
}

export function supportMessage(hub:World,site:World,event:SupportMail,base:string) {
  const reject=()=>new Response(null,{status:409});
  if (hub.scenario!=='hub' || hub.installation.id!=='hub' || hub.installation.role!=='hub' ||
      site.installation.id!=='studio' || site.installation.role!=='spoke' || site.scenario!==event ||
      site.triage.mode!==event.slice(7) || site.support.embed.projectId!=='platfolio') return reject();
  for (const w of [hub,site]) {
    if (w.session.subjectId!=='adrian' || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
        w.session.installationId!==w.installation.id || w.writes.size || w.change ||
        !w.teams.some(t=>t.id==='fractalsynapse' && t.role==='owner') ||
        !w.spokes.some(s=>s.id==='fractal-studio' && s.site==='https://studio.example' && s.state==='succeeded')) return reject();
  }
  const [first]=site.triage.queue;
  const [draft]=site.support.drafts;
  const different=event==='triage-distinct';
  if (first?.report.id!=='0e256f54-b389-47fe-8920-9ceff2171001' || first.report.status!=='received' ||
      first.report.kind!=='issue' || first.priority?.reason!==(event==='triage-age'?'age':'team_boost') ||
      draft?.id!=='dp-014' || draft.revision!==1 || draft.status!=='draft' || draft.publicProposalId ||
      draft.content.feedbackIds?.join()!==first.report.id ||
      draft.content.title!==(different?'Warn before a DNS record expires':'Keep verified DNS status when reopening Domains') ||
      draft.content.duplicateOf!==(event==='triage-compare'?'guided-custom-domains':undefined)) return reject();
  if (event==='triage-overlap' || event==='triage-released') {
    const review=site.triage.reviews[0];
    if (review?.id!=='review-dns' || review.draftId!==draft.id || review.projectId!=='platfolio' ||
        review.rank!==1 || review.publicProposalId!=='guided-custom-domains') return reject();
    if (event==='triage-overlap') {
      if (review.state!=='under_review' || review.evidence?.length!==1 ||
          review.evidence[0]?.reference!=='Compare overlapping DNS proposals') return reject();
    } else if (review.state!=='delivered' || review.evidence?.length!==3 ||
        review.evidence[1]?.link?.rel!=='staging' || review.evidence[2]?.link?.rel!=='release' ||
        review.evidence[2].link.href!==site.installation.origin+'/marketplace/field-notes/releases/0.2.1') return reject();
  }
  const {label,record,path}=supportMail[event];
  return new Response(`<!doctype html><html lang="en"><title>Publisher activity</title>
    <main><p>To adrian@studio.example</p><h1>Fractal Synapse · Studio support</h1>
    <p>${record}</p><a href="${base+path}">${label}</a></main></html>`,
    {headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
