import { ProposalMilestoneSchema } from './proposal-delivery.ts';
import { z } from 'zod';
import { SupportProposalSchema } from './support.ts';
import type { StoreResult } from './persistence.ts';

const credits = z.number().int().min(0).max(2_147_483_647);
const revision = z.number().int().min(0).max(2_147_483_647);
const allocation = z.object({ proposalId: z.uuid(), credits: credits.min(1) }).strict();

export const ProposalBallotInputSchema = z.object({
  cycleStart: z.iso.datetime(),
  revision,
  allocations: z.array(allocation).max(100),
}).strict().refine(value => new Set(value.allocations.map(item => item.proposalId.toLowerCase())).size === value.allocations.length,
  'List each proposal once');
export type ProposalBallotInput = z.infer<typeof ProposalBallotInputSchema>;

export const ProposalBallotSchema = z.object({
  cycleStart: z.iso.datetime(),
  cycleEnd: z.iso.datetime(),
  revision,
  allocations: z.array(allocation).max(100),
  capacity: credits,
  available: credits,
}).strict();
export type ProposalBallot = z.infer<typeof ProposalBallotSchema>;
export type ProposalBallotActor = { kind: 'person' | 'team'; id: string };

export const ProposalStatusSchema = z.object({
  revision: revision.min(1),
  decision: z.enum(['clarification-requested', 'accepted', 'deferred', 'declined', 'changes-requested']),
  explanation: z.string().trim().min(1).max(500).optional(),
}).strict();
export type ProposalStatus = z.infer<typeof ProposalStatusSchema>;

export const RankedProposalSchema = SupportProposalSchema.extend({
  credits: z.number().int().nonnegative(),
  supporters: z.number().int().nonnegative(),
  reviewStatus: ProposalStatusSchema.optional(),
  feedbackCredits: z.number().int().nonnegative().optional(),
  milestone: ProposalMilestoneSchema.optional(),
}).strict();
export type RankedProposal = z.infer<typeof RankedProposalSchema>;
export const ProposalRankingSchema = z.object({
  cycleStart: z.iso.datetime(),
  cycleEnd: z.iso.datetime(),
  proposals: z.array(RankedProposalSchema),
}).strict();

const note = z.string().trim().min(1).max(2000);
const reviewSnapshot = z.object({
  cycleStart: z.iso.datetime(),
  credits: RankedProposalSchema.shape.credits,
  supporters: RankedProposalSchema.shape.supporters,
  rank: z.number().int().positive(),
}).strict();
export const ProposalReviewInputSchema = z.object({
  revision,
  decision: ProposalStatusSchema.shape.decision,
  explanation: ProposalStatusSchema.shape.explanation,
  feasibility: note,
  cost: note,
  risk: note,
  scope: note,
  snapshot: reviewSnapshot,
}).strict();
export type ProposalReviewInput = z.infer<typeof ProposalReviewInputSchema>;

export const ProposalReviewSchema = ProposalReviewInputSchema.extend({
  reviewedAt: z.iso.datetime(),
}).strict();
export type ProposalReview = z.infer<typeof ProposalReviewSchema>;
export const ProposalReviewQueueSchema = ProposalRankingSchema.extend({
  proposals: z.array(RankedProposalSchema.extend({ localReview: ProposalReviewSchema.optional() })),
}).strict();

export function proposalOpen(status?: ProposalStatus) {
  return status?.decision !== 'accepted' && status?.decision !== 'declined';
}

export function sortProposals(proposals: RankedProposal[]) {
  return proposals.sort((a, b) => Number(proposalOpen(b.reviewStatus)) - Number(proposalOpen(a.reviewStatus)) ||
    b.credits - a.credits || b.supporters - a.supporters || a.publishedAt.localeCompare(b.publishedAt) || a.id.localeCompare(b.id));
}

export function ballotValue(cycle: Pick<ProposalBallot, 'cycleStart' | 'cycleEnd'>, capacity: number,
  otherCredits: number, prior?: ProposalBallotInput): ProposalBallot {
  const allocations = capacity > 0 ? prior?.allocations ?? [] : [];
  const voted = allocations.reduce((sum, row) => sum + row.credits, 0);
  return { ...cycle, revision: prior?.revision ?? 0, allocations, capacity, available: Math.max(0, capacity - voted - otherCredits) };
}

export interface ProposalVotingStore {
  getProposalBallot(projectId: string, actor: ProposalBallotActor, now: string): Promise<ProposalBallot>;
  putProposalBallot(projectId: string, actor: ProposalBallotActor, now: string, input: ProposalBallotInput): Promise<StoreResult<ProposalBallot>>;
  putAttributedProposalBallot(projectId: string, actor: ProposalBallotActor, now: string, input: ProposalBallotInput, castBy?: string): Promise<StoreResult<ProposalBallot>>;
  listProposalRanking(projectId: string, cycleStart: string): Promise<RankedProposal[]>;
  projectProposalStatus(projectId: string, proposalId: string, status: ProposalStatus): Promise<StoreResult<ProposalStatus>>;
  getProposalReview(projectId: string, proposalId: string): Promise<ProposalReview | undefined>;
  saveProposalReview(projectId: string, proposalId: string, actorId: string, review: ProposalReview): Promise<boolean>;
}

export function checkProposalBallot(input: ProposalBallotInput, current: ProposalBallot, proposals: RankedProposal[]): StoreResult<ProposalBallot> {
  if (input.cycleStart !== current.cycleStart) return { ok: false, code: 'conflict', reason: 'The credit month changed. Reload your ballot.' };
  const allocations = input.allocations.map(row => ({ ...row, proposalId: row.proposalId.toLowerCase() }))
    .sort((a, b) => a.proposalId.localeCompare(b.proposalId));
  const existing = current.allocations.reduce((sum, row) => sum + row.credits, 0);
  const total = allocations.reduce((sum, row) => sum + row.credits, 0);
  if (current.capacity === 0) return { ok: false, code: 'conflict', reason: 'This team has no paid credit budget for the current month.' };
  const unchanged = allocations.length === current.allocations.length && allocations.every((item, index) =>
    item.proposalId === current.allocations[index]?.proposalId && item.credits === current.allocations[index]?.credits);
  if (unchanged && input.revision <= current.revision) return { ok: true, value: current };
  if (input.revision !== current.revision) return { ok: false, code: 'conflict', reason: 'Your ballot changed. Reload before voting again.' };
  if (total > current.available + existing) return { ok: false, code: 'conflict', reason: 'This ballot exceeds the available credits.' };
  for (const item of allocations) {
    const proposal = proposals.find(row => row.id === item.proposalId);
    if (!proposal) return { ok: false, code: 'not-found', what: 'proposal', id: item.proposalId };
    const before = current.allocations.find(row => row.proposalId === item.proposalId)?.credits ?? 0;
    if (item.credits > before && !proposalOpen(proposal.reviewStatus)) {
      return { ok: false, code: 'conflict', reason: 'This proposal is closed to additional votes.' };
    }
  }
  return { ok: true, value: { ...current, allocations, revision: current.revision + 1, available: current.available + existing - total } };
}
