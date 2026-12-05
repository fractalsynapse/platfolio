import type { InstallationJournal } from './installation-journal.ts';

export interface WorkspaceReviewRef {
  id: string;
  teamId: string;
  actorId: string;
  requestKey: string;
  intentDigest: string;
  digest: string;
  expiresAt: string;
  // The workspace package owns the immutable, credential-free review document.
  document: object;
}

export type StoredWorkspaceReview = WorkspaceReviewRef & { approvalId?: string; operation?: InstallationJournal; completedAt?: string };

export interface WorkspaceReviews {
  reserveWorkspaceReview(input: WorkspaceReviewRef): Promise<StoredWorkspaceReview | undefined>;
  findWorkspaceReviewByRequest(teamId: string, actorId: string, requestKey: string): Promise<StoredWorkspaceReview | undefined>;
  workspaceReviewCompleted(teamId: string, id: string): Promise<boolean>;
  readWorkspaceReview(id: string, actorId: string): Promise<StoredWorkspaceReview | undefined>;
  approveWorkspaceReview(id: string, actorId: string, digest: string, approvalId: string, now: string): Promise<StoredWorkspaceReview | undefined>;
  completeWorkspaceReview(id: string, actorId: string, approvalId: string, now: string): Promise<StoredWorkspaceReview | undefined>;
}
