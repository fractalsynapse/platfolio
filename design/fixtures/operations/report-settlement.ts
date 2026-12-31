import type {World} from '../entities/world.ts';

export const outcomes={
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
  const r=hub.reports.get('pf-1047');
  const credit=r?.priorityCredits;
  const intent=hub.intents.get('review-dns');
  if (dock.scenario!=='report-clarification' || dock.installation.role!=='spoke' ||
      hub.installation.role!=='hub' || hub.session.subjectId!==dock.session.subjectId ||
      teamId!=='fractalsynapse' || !hub.teams.some(t=>t.id===teamId && t.role==='owner') ||
      dock.reports!==hub.reports || !intent?.confirmed || intent.stale || intent.credits!==3 || intent.reportId!==r?.id ||
      r?.status!=='clarification_needed' || credit?.state!=='reserved' || credit.revision!==1 ||
      credit.activeCredits!==3 || credit.credits!==3 || credit.periodId!==budget.periodId ||
      budget.revision!==2 || budget.projectId!=='platfolio' || budget.usable!==147 || budget.reserved!==3 ||
      budget.allocated!==0 || budget.supportUsed!==0 || !Object.hasOwn(outcomes,event)) return;
  if (event==='expire' || event==='end') {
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
