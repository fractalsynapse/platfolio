import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { developmentCycle } from './development-subscription.ts';
import { proposalOpen, type RankedProposal } from './proposal-voting.ts';

type Cycle = ReturnType<typeof developmentCycle>;
type Allocation = { proposalId: string; credits: number };
type Scope = { projectId: string; teamId: string; personId: string; now: string };
export type TeamPriorityDraft = {
  periodId: string;
  allocations: Allocation[];
  shortlistChanges?: { proposalId: string; shortlisted: boolean }[];
};

type Budget = {
  periodId: string; projectId: string; freeCredits: 100; paidCredits: number; usable: number;
  allocated: number; reserved: number; supportUsed: number; revision: number; startsAt: string; endsAt: string;
};

export type TeamPriorityBallot = { budget: Budget; allocations: Allocation[]; shortlistedCount: number };
export type TeamPriorityState = { ballot: TeamPriorityBallot; shortlisted: string[]; convertedAllocations?: TeamPriorityBallot['allocations'] };
export type TeamPriorityFailure = { status: 404 | 409 | 412 | 422; reason?: string };
export type TeamPriorityWrite = { revision: string; key: string; draft: TeamPriorityDraft };

export interface TeamPriorityStore {
  listTeamProposalRanking(projectId: string, cycleStart: string): Promise<RankedProposal[]>;
  readTeamPriority(scope: Scope): Promise<TeamPriorityState | undefined>;
  writeTeamPriority(scope: Scope, write: TeamPriorityWrite): Promise<TeamPriorityBallot | TeamPriorityFailure>;
}

export function teamPriorityETag(budget: Budget, teamId: string) {
  const digest = createHash('sha256').update(JSON.stringify([teamId, budget.projectId, budget.periodId, budget.revision, budget.paidCredits]));
  return '"' + digest.digest('base64url') + '"';
}

export function teamPriorityState(projectId: string, cycle: Cycle, revision: number, allocations: Allocation[], shortlisted: string[]): TeamPriorityState {
  return fundedTeamPriorityState(projectId, cycle, revision, allocations, shortlisted,
    { reserved: 0, supportUsed: 0, converted: 0 }, 0);
}

export function fundedTeamPriorityState(projectId: string, cycle: Cycle, revision: number, allocations: Allocation[], shortlisted: string[],
  support: { reserved: number; supportUsed: number; converted: number }, paidCredits: number): TeamPriorityState {
  const allocated = allocations.reduce((sum, entry) => sum + entry.credits, 0);
  const budget: Budget = {
    projectId, periodId: cycle.cycleStart.slice(0, 7), freeCredits: 100, paidCredits, allocated: allocated + support.converted,
    usable: 100 + paidCredits - allocated - support.converted - support.reserved - support.supportUsed,
    reserved: support.reserved, supportUsed: support.supportUsed, revision, startsAt: cycle.cycleStart, endsAt: cycle.cycleEnd,
  };
  return { ballot: { budget, allocations, shortlistedCount: shortlisted.length }, shortlisted, convertedAllocations: [] };
}

export function planTeamPriority(state: TeamPriorityState, write: TeamPriorityWrite, proposals: RankedProposal[], teamId: string): TeamPriorityState | TeamPriorityFailure {
  const { ballot } = state;
  if (write.draft.periodId !== ballot.budget.periodId || write.revision !== teamPriorityETag(ballot.budget, teamId)) {
    return { status: 412, reason: 'The ballot or credit month changed. Reload before saving.' };
  }
  const targets = new Map(proposals.map(row => [row.id, row]));
  const shortlist = new Set(state.shortlisted);
  const changed = new Set<string>();
  for (const row of write.draft.shortlistChanges ?? []) {
    const id = row.proposalId.toLowerCase();
    if (changed.has(id) || !targets.has(id)) return { status: 422, reason: 'Choose each proposal in this project once.' };
    changed.add(id);
    if (row.shortlisted) shortlist.add(id);
    else shortlist.delete(id);
  }

  const prior = new Map(ballot.allocations.map(({ proposalId, credits }) => [proposalId, credits]));
  const chosen = new Set<string>();
  const allocations = [];
  let allocated = 0;
  for (const row of write.draft.allocations) {
    const proposalId = row.proposalId.toLowerCase();
    const proposal = targets.get(proposalId);
    if (!proposal || chosen.has(proposalId) || !shortlist.has(proposalId)) {
      return { status: 422, reason: 'Allocate credits to each shortlisted proposal at most once.' };
    }
    if (!proposalOpen(proposal.reviewStatus) && row.credits > (prior.get(proposalId) ?? 0)) {
      return { status: 422, reason: 'This proposal is closed to additional credits.' };
    }
    chosen.add(proposalId);
    allocated += row.credits;
    allocations.push({ proposalId, credits: row.credits });
  }
  const priorDirect = ballot.allocations.reduce((sum, row) => sum + row.credits, 0);
  const usable = ballot.budget.usable + priorDirect - allocated;
  if (usable < 0) return { status: 422, reason: 'The ballot exceeds the available credits.' };
  allocations.sort((a, b) => a.proposalId.localeCompare(b.proposalId));
  const shortlisted = Array.from(shortlist).sort();
  const modified = !isDeepStrictEqual(allocations, ballot.allocations) || !isDeepStrictEqual(shortlisted, state.shortlisted);
  return { ...state, shortlisted, ballot: {
    budget: { ...ballot.budget, usable, allocated: allocated + ballot.budget.allocated - priorDirect, revision: ballot.budget.revision + Number(modified) },
    allocations, shortlistedCount: shortlisted.length,
  } };
}


export type FundedVote = { proposalId: string; units: number; at: string };

export function fundTeamVotes(before: Allocation[], after: Allocation[], priorFunding: FundedVote[], freeOutsideBallot: number,
  now: string): FundedVote[] {
  const credits = new Map(before.map(vote => [vote.proposalId, vote.credits]));
  const funding = new Map(priorFunding.map(entry => [entry.proposalId, entry]));
  const rows = after.map(vote => {
    const previous = funding.get(vote.proposalId);
    const beforeCredits = credits.get(vote.proposalId) ?? 0;
    const retained = Math.max(0, (previous?.units ?? 0) - Math.max(0, beforeCredits - vote.credits));
    return { proposalId: vote.proposalId, retained, at: previous?.at ?? now,
      free: Math.min(vote.credits, beforeCredits) - retained, added: Math.max(0, vote.credits - beforeCredits) };
  });
  let free = Math.max(0, 100 - freeOutsideBallot - rows.reduce((sum, entry) => sum + entry.free, 0));
  return rows.flatMap(row => {
    const useFree = Math.min(free, row.added);
    free -= useFree;
    const newPaid = row.added - useFree;
    const units = row.retained + newPaid;
    return units ? [{ proposalId: row.proposalId, units, at: newPaid ? now : row.at }] : [];
  });
}
