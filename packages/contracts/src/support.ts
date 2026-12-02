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
});
export const SupportMaintainerReportSchema = SupportReportSchema.extend({
  issueNumber: z.number().int().positive().optional(),
  agentEnabled: z.literal(true).optional(),
});
export const SupportProposalTextSchema = z.object({
  title: z.string().min(1).max(160),
  summary: z.string().min(1).max(2000),
}).strict();
export const SupportProposalApprovalSchema = SupportProposalTextSchema.extend({
  issueNumber: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  distinct: z.literal(true).optional(),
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

export interface SupportCase {
  projectId: string;
  id: string;
  repositoryId: number;
  marker: string;
  type: SupportReportRecord['type'];
  terms: string[];
  approved: z.infer<typeof SupportProposalTextSchema>;
  issue: { state: 'unstarted' | 'creating' } | { state: 'linked'; number: number };
  publishedAt?: string;
}

export interface SupportStore {
  saveSupportGrant(grant: SupportGrant, now: string): Promise<void>;
  readSupportGrant(scope: Pick<SupportGrant, 'digest' | 'projectId' | 'purpose'>, now: string,
    consumeFromOrigin?: string): Promise<SupportGrant | undefined>;
  saveSupportReport(report: SupportReportRecord, previousRevision: number | null): Promise<boolean>;
  getSupportReport(projectId: string, reportId: string): Promise<SupportReportRecord | undefined>;
  listSupportReports(projectId: string, reporter?: string): Promise<SupportReportRecord[]>;
  saveSupportProposal(projectId: string, proposal: SupportProposal): Promise<SupportProposal>;
  listSupportProposals(projectId: string): Promise<SupportProposal[]>;
}

export interface SupportAgentStore extends SupportStore {
  listSupportCases(projectId: string): Promise<SupportCase[]>;
  saveSupportCase(record: SupportCase): Promise<void>;
  withSupportExecution<T>(projectId: string, execute: () => Promise<T>): Promise<T | undefined>;
}
