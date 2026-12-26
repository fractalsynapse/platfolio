import { z } from 'zod';

const positive = z.number().int().positive().max(2_147_483_647);
const httpsLink = z.url().max(500).refine(value => {
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash;
});
const revision = z.number().int().min(0).max(2_147_483_647);
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const artifact = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const evidence = z.object({
  commit: sha,
  digest: artifact,
  checks: httpsLink,
  summary: z.string().trim().min(1).max(1000),
}).strict();

const release = z.object({
  kind: z.enum(['published', 'rehearsal']),
  version: z.string().regex(/^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/).max(100),
  notesUrl: httpsLink,
  commit: sha,
  digest: artifact,
  evidenceUrl: httpsLink,
}).strict();

export const ProposalDeliveryInputSchema = z.object({
  revision,
  id: z.uuid(),
  action: z.enum(['start', 'stage', 'request-changes', 'approve', 'publish']),
  pullRequest: positive.optional(),
  candidate: evidence.optional(),
  reason: z.string().trim().min(1).max(1000).optional(),
  release: release.optional(),
}).strict();
export type ProposalDeliveryInput = z.infer<typeof ProposalDeliveryInputSchema>;

const step = ProposalDeliveryInputSchema.extend({ at: z.iso.datetime() }).strict();
export const ProposalDeliverySchema = z.object({
  revision,
  issue: positive.optional(),
  history: z.array(step).max(100),
  syncedRevision: revision,
  rehearsalAllowed: z.boolean(),
}).strict();
export type ProposalDelivery = z.infer<typeof ProposalDeliverySchema>;
export type ProposalDeliveryStep = z.infer<typeof step>;

export const ProposalMilestoneSchema = z.object({
  id: z.uuid(),
  state: z.enum(['in-progress', 'delivered']),
  at: z.iso.datetime(),
  phase: z.enum(['implementing', 'staging']).optional(),
  phaseAt: z.iso.datetime().optional(),
  release: release.pick({ kind: true, version: true, notesUrl: true }).optional(),
}).strict();
export type ProposalMilestone = z.infer<typeof ProposalMilestoneSchema>;

export function publicMilestone(event: ProposalDeliveryStep): ProposalMilestone | undefined {
  if (event.action === 'start') return { id: event.id, state: 'in-progress', at: event.at };
  if (event.action === 'stage' || event.action === 'request-changes') return {
    id: event.id, state: 'in-progress', at: event.at, phase: event.action === 'stage' ? 'staging' : 'implementing', phaseAt: event.at,
  };
  if (event.action === 'publish' && event.release) {
    const { kind, version, notesUrl } = event.release;
    return { id: event.id, state: 'delivered', at: event.at, release: { kind, version, notesUrl } };
  }
}

export function deliveryIssue(input: ProposalDeliveryInput, history: ProposalDeliveryStep[], accepted: boolean, rehearsalAllowed: boolean): string | undefined {
  const previous = history.at(-1);
  const candidate = history.findLast(event => event.action === 'stage')?.candidate;
  const fields = [input.pullRequest !== undefined, input.candidate !== undefined, input.reason !== undefined, input.release !== undefined];
  const only = (index: number) => fields.every((value, i) => value === (i === index));
  if (previous?.action === 'publish') return 'This proposal has a published release.';
  switch (input.action) {
    case 'start':
      if (!accepted || previous || !only(0)) return 'Accept the technical review and enter its implementation PR number.';
      break;
    case 'stage':
      if ((previous?.action !== 'start' && previous?.action !== 'request-changes') || !only(1) ||
          history.some(event => event.candidate?.commit === input.candidate?.commit && event.candidate?.digest === input.candidate?.digest)) {
        return 'Record a new staging commit, image digest, and verification evidence after implementation starts or changes are requested.';
      }
      break;
    case 'request-changes':
      if ((previous?.action !== 'stage' && previous?.action !== 'approve') || !only(2)) return 'Select a staging candidate and describe the changes needed.';
      break;
    case 'approve':
      if (previous?.action !== 'stage' || fields.some(Boolean)) return 'Stage and verify a candidate before approving it.';
      break;
    case 'publish':
      if (previous?.action !== 'approve' || !only(3)) {
        return 'Approve the staging candidate before recording release publication evidence.';
      }
      if (input.release?.kind === 'rehearsal') {
        if (!rehearsalAllowed) return 'Simulated publication is only enabled for staging rehearsals.';
        if (input.release.commit !== candidate?.commit || input.release.digest !== candidate.digest) {
          return 'Use the approved staging commit and image digest for this rehearsal.';
        }
      }
      break;
  }
}

export const FeedbackCreditInputSchema = z.object({ credits: positive, teamId: z.string().min(1).max(100).optional() }).strict();
const reporter = z.string().regex(/^[a-f0-9]{64}$/);
export const FeedbackCreditCommandSchema = z.object({
  action: z.enum(['inspect', 'reserve', 'convert', 'release']),
  reporter,
  credits: positive.optional(),
  teamId: FeedbackCreditInputSchema.shape.teamId,
  proposalId: z.uuid().optional(),
}).strict();
export type FeedbackCreditCommand = z.infer<typeof FeedbackCreditCommandSchema>;

export const FeedbackCreditViewSchema = z.object({
  state: z.enum(['available', 'unavailable', 'reserved', 'converted', 'released', 'expired']),
  credits: positive.optional(),
  cycleStart: z.iso.datetime().optional(),
  accounts: z.array(z.object({ teamId: FeedbackCreditInputSchema.shape.teamId, title: z.string().min(1).max(100),
    available: z.number().int().nonnegative() }).strict()).optional(),
}).strict();
export type FeedbackCreditView = z.infer<typeof FeedbackCreditViewSchema>;

export type FeedbackCredit = {
  id: string; personId: string; actorKind: 'person' | 'team'; actorId: string; cycleStart: string; credits: number;
  proposalId?: string; released?: boolean;
};
export type SupportContact = { personId: string; hubAlias?: string };
export type ProposalNotice = {
  id: string; personId: string; proposalId: string; milestone: ProposalMilestone; link: string; attempts: number; leaseId: string;
};

export interface ProposalDeliveryStore {
  getSupportContact(projectId: string, reporter: string): Promise<SupportContact | undefined>;
  putSupportContact(projectId: string, reporter: string, value: SupportContact): Promise<void>;
  getFeedbackCredit(projectId: string, id: string): Promise<FeedbackCredit | undefined>;
  reserveFeedbackCredit(projectId: string, value: FeedbackCredit, now: string): Promise<boolean>;
  settleFeedbackCredit(projectId: string, id: string, now: string, proposalId?: string): Promise<FeedbackCredit | undefined>;
  trackFeedbackCredit(projectId: string, reportId: string): Promise<void>;
  listTrackedFeedbackCredits(projectId: string): Promise<string[]>;
  untrackFeedbackCredit(projectId: string, reportId: string): Promise<void>;
  listProposalReporters(projectId: string, id: string): Promise<string[]>;
  listProposalVoters(projectId: string, id: string): Promise<string[]>;
  listPendingProposalDelivery(projectId: string): Promise<{ proposalId: string; event: ProposalDeliveryStep }[]>;
  confirmProposalProjection(projectId: string, eventId: string): Promise<void>;
  listProposalDelivery(projectId: string, id: string): Promise<ProposalDeliveryStep[]>;
  confirmProposalNotices(projectId: string, milestoneId: string): Promise<void>;
  listProposalMilestones(projectId: string): Promise<{ proposalId: string; milestone: ProposalMilestone }[]>;
  latestProposalMilestone(projectId: string, id: string): Promise<ProposalMilestone | undefined>;
  saveProposalDelivery(projectId: string, id: string, event: ProposalDeliveryStep): Promise<boolean>;
  saveProposalMilestone(projectId: string, id: string, milestone: ProposalMilestone): Promise<boolean>;
  queueProposalNotice(value: Omit<ProposalNotice, 'attempts' | 'leaseId'>): Promise<void>;
  leaseProposalNotices(now: string): Promise<ProposalNotice[]>;
  settleProposalNotice(notice: ProposalNotice, retryAt?: string, sentAt?: string): Promise<void>;
}

export const ProposalNoticeRecipientsSchema = z.object({ milestoneId: z.uuid(), aliases: z.array(reporter).max(100) }).strict();
export const ProposalNoticeReceiptSchema = z.object({ accepted: z.array(reporter).max(100) }).strict();
