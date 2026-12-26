import type { PublicProposalEditionInput } from './public-proposal-edition.ts';
import type { StagedSupportFile, SupportFileScope, SupportFileUpload } from './support-attachment.ts';
import { ProposalMilestoneSchema } from './proposal-delivery.ts';
import { z } from 'zod';

/** Private support records. The hub stores only approved proposals and handoff hashes. */
export const SupportCodeSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const SupportStatusSchema = z.enum(['received', 'under-review', 'needs-clarification', 'proposed', 'closed']);
export const SupportProjectSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  role: z.enum(['hub', 'private']),
  title: z.string().min(1).max(100),
  intakeOrigin: z.url(),
  hubOrigin: z.url(),
  allowedOrigins: z.array(z.url()).min(1).max(24),
}).strict();
export const SupportHandoffSchema = z.object({
  origin: z.url().max(256),
  projectId: z.string().min(1).max(63),
  frameNonce: z.string().regex(/^[A-Za-z0-9_-]{16,120}$/).optional(),
}).strict();
export const SupportAttachmentSummarySchema = z.object({
  name: z.string().min(1).max(100),
  type: z.enum(['image/png', 'image/jpeg', 'text/plain']),
}).strict();
export const SupportAttachmentSchema = SupportAttachmentSummarySchema.extend({
  data: z.string().min(4).max(393216).regex(/^[A-Za-z0-9+/]+={0,2}$/),
});
export const SupportEntrySchema = z.object({
  id: z.uuid(),
  by: z.enum(['submitter', 'maintainer']),
  automated: z.literal(true).optional(),
  at: z.iso.datetime({ offset: true }),
  status: SupportStatusSchema.optional(),
  message: z.string().min(1).max(4000).optional(),
}).strict();
export const SupportSubmissionSchema = z.object({
  id: z.uuid(),
  type: z.enum(['idea', 'issue', 'question', 'general-feedback']),
  message: z.string().min(1).max(8000),
  path: z.string().min(1).max(512).regex(/^\/[^?#]*$/),
  attachments: z.array(SupportAttachmentSchema).max(2),
}).strict();
export const SupportReportSchema = SupportSubmissionSchema.extend({
  attachments: z.array(SupportAttachmentSummarySchema).max(2),
  site: z.url(),
  submittedAt: z.iso.datetime({ offset: true }),
  status: SupportStatusSchema,
  history: z.array(SupportEntrySchema),
  proposalId: z.uuid().optional(),
  milestone: ProposalMilestoneSchema.optional(),
});
export const SupportDraftSchema = z.object({
  id: z.uuid(),
  revision: z.number().int().nonnegative(),
  state: z.enum(['review', 'approved', 'publishing', 'published', 'blocked']),
  kind: z.enum(['bug', 'feature', 'refactor']),
  priority: z.enum(['urgent', 'high', 'normal', 'low']),
  rationale: z.string().min(1).max(1000),
  title: z.string().min(1).max(160),
  summary: z.string().min(1).max(2000),
  issueTitle: z.string().min(1).max(160),
  issueBody: z.string().min(1).max(4000),
  issueNumber: z.number().int().positive().optional(),
  relatedCount: z.number().int().positive(),
  problem: z.string().max(400).optional(),
}).strict();
export const SupportMaintainerReportSchema = SupportReportSchema.extend({
  issueNumber: z.number().int().positive().optional(),
  agentEnabled: z.literal(true).optional(),
  draft: SupportDraftSchema.optional(),
});
export const SupportProposalTextSchema = z.object({
  title: z.string().min(1).max(160),
  summary: z.string().min(1).max(2000),
}).strict();
export const SupportProposalApprovalSchema = SupportProposalTextSchema.extend({
  issueNumber: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  distinct: z.literal(true).optional(),
  draftId: z.uuid().optional(),
  draftRevision: z.number().int().nonnegative().optional(),
  issueTitle: z.string().min(1).max(160).optional(),
  issueBody: z.string().min(1).max(4000).optional(),
});
export const SupportProposalSchema = SupportProposalTextSchema.extend({
  id: z.uuid(),
  status: z.enum(['proposed']),
  publishedAt: z.iso.datetime({ offset: true }),
});

export interface SupportReportRecord extends z.infer<typeof SupportSubmissionSchema> {
  projectId: string;
  reporter: string;
  site: string;
  submittedAt: string;
  status: z.infer<typeof SupportStatusSchema>;
  history: z.infer<typeof SupportEntrySchema>[];
  revision: number;
  proposalRef: string;
  stagedAttachments?: StagedSupportFile[];
  productKind?: 'refactor';
  reportRequestHash?: string;
  triageNote?: string;
  triageActions?: Record<string, string>;
  duplicateOfReportId?: string;
  priorityIntentId?: string;
  priorityPreviousIntentId?: string;
  severity?: 'critical' | 'high' | 'normal' | 'low';
  verifiedPriority?: { credits: number; validUntil: string };

  proposal?: z.infer<typeof SupportProposalTextSchema>;
  published?: boolean;
}

export interface SupportGrant {
  digest: string;
  projectId: string;
  purpose: 'handoff' | 'session';
  reporter: string;
  origin: string;
  expiresAt: string;
}

export type SupportProposal = z.infer<typeof SupportProposalSchema>;

export const SupportRepositoryReviewSchema = z.object({
  issueNumber: z.number().int().positive(),
  title: z.string().min(1).max(180),
  open: z.boolean(),
  priority: z.enum(['urgent', 'high', 'normal', 'low']),
  rationale: z.string().min(1).max(1000),
}).strict();
export const SupportTemplateDraftSchema = z.object({
  kind: z.enum(['issue', 'pull-request']),
  reason: z.string().min(1).max(1000),
  markdown: z.string().min(1).max(5000),
}).strict();
export const SupportWorkerStatusSchema = z.object({
  state: z.enum(['disconnected', 'idle', 'working', 'degraded']),
  lastRunAt: z.iso.datetime({ offset: true }).optional(),
  repositoryReviews: z.array(SupportRepositoryReviewSchema).max(20).optional(),
  templateDrafts: z.array(SupportTemplateDraftSchema).max(2).optional(),
}).strict();
export const SupportWorkerLoginSchema = z.object({
  verificationUrl: z.url(),
  userCode: z.string().min(1),
}).strict();

export interface SupportWorkInput {
  reportId: string;
  entryId: string;
}

export interface SupportWork {
  projectId: string;
  id: string;
  revision: number;
  inputs: SupportWorkInput[];
  distinct?: true;
  approval?: { personId: string; at: string; draftRevision: number };
  draft?: Omit<z.infer<typeof SupportDraftSchema>, 'id' | 'revision' | 'relatedCount'>;
  productDraft?: {
    title: string; problem: string; outcome: string; evidenceIds: string[]; feedbackIds: string[];
    questions?: string[]; existingIssue?: string; duplicateOf?: string;
  };
  decision?: { id: string; state: 'approved_local' | 'deferred' | 'closed' | 'published' };
  draftRequests?: Record<string, string>;
  publishEdition?: PublicProposalEditionInput;
  conversation?: { id: string; reportId: string; message: string; question: boolean; at: string };
  repositoryReview?: { fingerprint: string; repositoryId: number; review: z.infer<typeof SupportRepositoryReviewSchema> };
  templateDraft?: z.infer<typeof SupportTemplateDraftSchema>;
}

const supportSeverityOrder = { critical: 0, high: 1, normal: 2, low: 3 };

export function compareSupportQueue(a: SupportReportRecord, b: SupportReportRecord, at: string) {
  const ready = (report: SupportReportRecord) => {
    const evidence = report.verifiedPriority;
    const boost = evidence && evidence.validUntil > at ? Math.min(100, evidence.credits) * 60_000 : 0;
    return Date.parse(report.submittedAt) - boost;
  };
  return supportSeverityOrder[a.severity ?? 'normal'] - supportSeverityOrder[b.severity ?? 'normal'] ||
    ready(a) - ready(b) || a.submittedAt.localeCompare(b.submittedAt) || a.id.localeCompare(b.id);
}

export function supportInputId(report: SupportReportRecord) {
  return report.history.findLast(entry => entry.by === 'submitter')?.id;
}

export interface SupportCase {
  projectId: string;
  id: string;
  repositoryId: number;
  repository?: string;
  marker: string;
  type: SupportReportRecord['type'];
  terms: string[];
  approved: z.infer<typeof SupportProposalTextSchema>;
  issueTitle?: string;
  issueBody?: string;
  issue: { state: 'unstarted' | 'creating' } | { state: 'linked'; number: number };
  publishedAt?: string;
}

export interface SupportStore {
  getSupportEmbedOrigins(projectId: string): Promise<{ revision: number; origins: string[] } | undefined>;
  saveSupportEmbedOrigins(projectId: string, revision: number, origins: string[]): Promise<boolean>;
  saveSupportGrant(grant: SupportGrant, now: string): Promise<void>;
  readSupportGrant(scope: Pick<SupportGrant, 'digest' | 'projectId' | 'purpose'>, now: string,
    consumeFromOrigin?: string): Promise<SupportGrant | undefined>;
  saveSupportReport(report: SupportReportRecord, previousRevision: number | null): Promise<boolean>;
  stageSupportFile(scope: SupportFileScope, upload: SupportFileUpload): Promise<StagedSupportFile | 'quota' | 'conflict'>;
  attachSupportFiles(report: SupportReportRecord, ids: string[]): Promise<SupportReportRecord | 'missing' | 'conflict'>;
  getSupportFile(projectId: string, reportId: string, attachmentId: string): Promise<{ metadata: StagedSupportFile; content: Uint8Array } | undefined>;
  getSupportReport(projectId: string, reportId: string): Promise<SupportReportRecord | undefined>;
  listSupportReports(projectId: string, reporter?: string): Promise<SupportReportRecord[]>;
  saveSupportProposal(projectId: string, proposal: SupportProposal): Promise<SupportProposal>;
  listSupportProposals(projectId: string): Promise<SupportProposal[]>;
}

export interface SupportAgentStore extends SupportStore {
  listSupportCases(projectId: string): Promise<SupportCase[]>;
  saveSupportCase(record: SupportCase): Promise<void>;
  withSupportExecution<T>(projectId: string, execute: () => Promise<T>): Promise<T | undefined>;
  listSupportWork(projectId: string): Promise<SupportWork[]>;
  saveSupportWork(work: SupportWork, previousRevision: number | null): Promise<boolean>;
  listSupportInputs(projectId: string): Promise<SupportReportRecord[]>;
  listSupportInputs(projectId: string, type?: string): Promise<SupportReportRecord[]>;
}
