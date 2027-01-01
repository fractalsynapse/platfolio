import type {World} from '../entities/world.ts';

// The first 100 credits are free. A reversal can affect this reservation
// only if the team had already allocated them before requesting the review.
export function paidReview(hub:World) {
  return hub.scenario==='report-review-paid' && hub.priorities.allocations.size===1 &&
    hub.priorities.shortlist.has('dns-alert') && hub.priorities.allocations.get('dns-alert')===100 &&
    hub.commerce.budget.paidCredits===50 && hub.commerce.budget.allocated===100;
}

export const outcomes={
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
      dock.reports!==hub.reports || !intent?.confirmed || intent.stale || intent.credits!==3 || intent.reportId!==r?.id ||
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
