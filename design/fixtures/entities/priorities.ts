import type { Model } from '../../nav/src/server/contracts.ts';

const time='2026-12-26T15:24:00Z';
export const guided='guided-custom-domains';
export const alerts='dns-alert';
export const duplicate='keep-dns-verification-status';
type Proposal=Model['TeamPriorityProposalPage']['items'][number]['proposal'];

export function priorities(scenario:string, budget:Model['Credits']) {
  const mode=scenario.replace(/^priorities-/,'');
  const saved=['reallocated','saved','vote-saved','ballot-saved'].includes(mode);
  const fresh=mode==='empty' || !scenario.startsWith('priorities-');
  const merged=['merged','merge-result','combined'].includes(mode);
  const north=mode==='northstar';
  const allocations=new Map<string,number>();
  if (scenario==='report-review-paid') allocations.set(alerts,100);
  if (!fresh) {
    allocations.set(guided,saved?7:merged?9:north?2:5);
    allocations.set(alerts,saved?2:north?1:4);
    if (mode==='before-merge') allocations.set(duplicate,4);
  }
  const shortlist=new Set(allocations.keys());
  if (north) {budget.paidCredits=0;}
  budget.allocated=[...allocations.values()].reduce((sum,n)=>sum+n,0);
  budget.usable=budget.freeCredits+budget.paidCredits-budget.allocated;
  const editions:Model['PublicProposalEdition'][]=[
    {id:'current',revision:2,publishedAt:time,changeNote:'Include the HTTPS check in the acceptance criteria.'},
    {id:'original',revision:1,publishedAt:'2026-12-04T16:00:00Z',changeNote:'Initial public proposal.'},
  ];
  function proposal(id:string,title:string,summary:string,state:Model['ProposalState'],rank:number,topic='domains'):Proposal {
    const direct=allocations.get(id)??0;
    const totalCredits=100-rank*10+direct;
    return {id,projectId:'platfolio',title,summary,state,topic,topicLabel:topic==='domains'?'Domains':'Recovery',
      updatedAt:time,publishedAt:editions[1]!.publishedAt,priorityPeriodId:budget.periodId,priorityObservedAt:time,
      supporters:20-rank,rank,votingOpen:state==='voting',totalCredits,voteCredits:totalCredits-12,feedbackCredits:12};
  }
  const primary=proposal(guided,'Guide custom domain setup','Connect a domain, check the DNS records and verify HTTPS in one place.',scenario==='delivered'?'delivered':'voting',1);
  primary.edition=editions[0]!;
  primary.currentEditionId='current';
  primary.document='## Problem\n\nIt is difficult to see which DNS records still need attention.\n\n## Proposed outcome\n\nShow progress as the domain becomes available.\n\n## Acceptance criteria\n\n- Identify missing records.\n- Verify HTTPS before presenting a link.';
  const prior=proposal(duplicate,'Keep DNS verification status','Keep the last verification result visible during a DNS change.',merged?'merged':'voting',4);
  if (merged) {prior.canonicalProposalId=guided;prior.totalCredits=prior.feedbackCredits=prior.voteCredits=0;}
  const proposals=[
    primary,proposal(alerts,'Notify owners when a custom domain expires','Notify owners about upcoming domain expiry while DNS records are still active.','voting',2),
    proposal('restore-preview','Preview restore impact','Compare the current volume and selected checkpoint before approval.','accepted',3,'recovery'),
    prior,proposal('restore-diff','Compare backups before restoring','Review the changes between two verified restore points.','delivered',5,'recovery'),
  ];
  const personal=mode==='personal-saved'?1:0;
  if (personal) primary.totalCredits!++;
  return {proposals,allocations,shortlist,editions,personal};
}
