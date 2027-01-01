import type {World} from '../entities/world.ts';

// The first 100 credits are free. A reversal can affect this reservation
// only if the team had already allocated them before requesting the review.
export function paidReview(hub:World) {
  return hub.scenario==='report-review-paid' && hub.priorities.allocations.size===1 &&
    hub.priorities.shortlist.has('dns-alert') && hub.priorities.allocations.get('dns-alert')===100 &&
    hub.commerce.budget.paidCredits===50 && hub.commerce.budget.allocated===100;
}

export const responseMessage='We reproduced the stale DNS status. Reopen Domains and select Check DNS now to refresh verification while we fix the cached result.';
export const respondedAt='2026-12-26T15:25:00Z';
export const allocationEvents={
  use:['reserved','used','Confirm the maintainer response and support use'],
  convert:['used','converted','Follow the funded report into the public proposal'],
  count:['tracking','counted','Track the proposal allocation'],
  dockCount:['dock-reserved','dock-counted','Inspect the proposal allocation in the reopened dock'],
  merge:['converted','merged','Follow the merged DNS proposal'],
  link:['converted','linked','Inspect the public proposal link beside the private thread'],
  deliver:['converted','delivered','Follow the published delivery evidence'],
  one:['confirmed','personal','Reopen the report after confirming one team credit'],
} as const;
export const ledgerHistory={
  use:['use'],convert:['use','convert'],count:['use','count'],dockCount:['use','dockCount'],
  merge:['use','convert','merge'],link:['use','convert','link'],deliver:['use','convert','deliver'],one:['one'],
} as const;
export type Allocation=keyof typeof allocationEvents;
export function allocation(k:string):k is Allocation {return Object.hasOwn(allocationEvents,k);}

export const outcomes={
  ...allocationEvents,
  reverse:['reserved','reversed','Review PF-1047 after reversal of the paid credit invoice'],
  dock:['reserved','dock-reserved','Reopen the dock without losing the reservation'],
  close:['dock-reserved','dock-returned','Refresh the dock after the report closes'],
  expire:['reserved','expired','Verify the reservation expires at the January boundary'],
  end:['tracking','expired-end','Track the reservation across month end'],

  track:['reserved','tracking','Track the confirmed reservation'],
  release:['reserved','released','Verify closure releases the unused reservation'],
  returned:['tracking','returned','Track the returned credits'],
} as const;
export type Outcome=keyof typeof outcomes;

export function settleReport(dock:World,hub:World,event:Outcome) {
  const {budget,teamId}=hub.commerce;
  const reversed=event==='reverse';
  const r=hub.reports.get('pf-1047');
  const credit=r?.priorityCredits;
  const intent=hub.intents.get('review-dns');
  if (dock.scenario!=='report-clarification' || dock.installation.role!=='spoke' ||
      hub.installation.role!=='hub' || hub.session.subjectId!==dock.session.subjectId ||
      teamId!=='fractalsynapse' || !hub.teams.some(t=>t.id===teamId && t.role==='owner') ||
      dock.reports!==hub.reports || !intent?.confirmed || intent.stale || !r || intent.reportId!==r.id || !Object.hasOwn(outcomes,event)) return;
  if (allocation(event)) {
    const thread=dock.messages.get('pf-1047');
    const n=event==='one'?1:3;
    if (!thread||thread[0]?.id!=='question'||intent.credits!==n||credit?.credits!==n||
        credit.id!=='reservation-dns'||credit.activeCredits!==n||credit.periodId!=='december-2026'||
        credit.periodId!==budget.periodId||budget.usable!==150-n||budget.projectId!=='platfolio'||
        budget.paidCredits!==50||budget.freeCredits!==100||budget.endsAt!=='2027-01-01T00:00:00Z') return;
    if (event==='use'||event==='one') {
      if (thread.length!==1||r.status!=='clarification_needed'||credit.state!=='reserved'||credit.revision!==1||
          budget.reserved!==n||budget.revision!==2||budget.allocated||budget.supportUsed||
          credit.reservedAt>=respondedAt||respondedAt>=budget.endsAt||r.proposalId) return;
      if (event==='use') {
        thread.push({id:'dns-response',authorKind:'maintainer',createdAt:respondedAt,message:responseMessage});
        r.status='under_review';
        Object.assign(credit,{state:'support_used',revision:2,supportUsedAt:respondedAt,observedAt:respondedAt});
        budget.supportUsed=n;
        budget.reserved=0;
        budget.revision++;
      }
    } else {
      const reply=thread[1];
      if (thread.length!==2||reply?.authorKind!=='maintainer'||reply.id!=='dns-response'||reply.message!==responseMessage||
          reply.createdAt!==respondedAt||credit.supportUsedAt!==respondedAt||budget.reserved) return;
      if (event==='convert'||event==='count'||event==='dockCount') {
        if (r.status!=='under_review'||credit.state!=='support_used'||credit.revision!==2||budget.revision!==3||
            budget.allocated||budget.supportUsed!==3||r.proposalId||credit.proposalId) return;
        r.status='proposed';
        r.proposalId='guided-custom-domains';
        Object.assign(credit,{state:'converted',revision:3,proposalId:r.proposalId});
        budget.supportUsed=0;
        budget.allocated=n;
        budget.revision++;
      } else {
        if (r.status!=='proposed'||r.proposalId!=='guided-custom-domains'||credit.state!=='converted'||
            credit.proposalId!==r.proposalId||credit.revision!==3||budget.revision!==4||
            budget.allocated!==3||budget.supportUsed) return;
        if (event==='deliver') r.status='delivered';
        if (event==='merge') r.proposalId='keep-dns-verification-status';
      }
    }
    return [teamId,budget.periodId,budget.usable,budget.reserved,budget.allocated,budget.supportUsed,budget.revision].join('/');
  }
  if (intent.credits!==3 ||
      r?.status!=='clarification_needed' || credit?.state!=='reserved' || credit.revision!==1 ||
      credit.activeCredits!==3 || credit.credits!==3 || credit.periodId!==budget.periodId ||
      budget.revision!==2 || budget.projectId!=='platfolio' || budget.usable!==(reversed?47:147) || budget.reserved!==3 ||
      budget.allocated!==(reversed?100:0) || budget.supportUsed!==0 || !Object.hasOwn(outcomes,event)) return;
  if (reversed) {
    if (!paidReview(hub) || budget.periodId!=='december-2026' || budget.freeCredits!==100) return;
    // A full invoice refund removes the 47 unused paid units and the
    // three still reserved. It leaves the free ballot intact.
    budget.paidCredits=0;
    budget.reserved=0;
    budget.usable=0;
    budget.revision++;
    credit.state='funding_reversed';
    credit.activeCredits=0;
    credit.revision++;
  } else if (event==='expire' || event==='end') {
    if (budget.endsAt!=='2027-01-01T00:00:00Z') return;
    // Preserve the December allocation ledger. The new cycle cannot spend its units.
    credit.observedAt=budget.endsAt;
    credit.state='expired';
    credit.activeCredits=0;
  } else if (event==='release' || event==='returned' || event==='close') {
    budget.reserved-=3;
    budget.revision++;
    credit.activeCredits=0;
    credit.revision++;
    r.status='closed';
    credit.state='released';
    budget.usable+=3;
  }
  return [teamId,budget.periodId,budget.usable,budget.reserved,budget.allocated,budget.supportUsed,budget.revision].join('/');
}
