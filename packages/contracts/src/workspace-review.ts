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

export type StoredWorkspaceReview = WorkspaceReviewRef & { approvalId?: string };

export interface WorkspaceReviews {
  reserveWorkspaceReview(input: WorkspaceReviewRef): Promise<StoredWorkspaceReview | undefined>;
  readWorkspaceReview(id: string, actorId: string): Promise<StoredWorkspaceReview | undefined>;
  approveWorkspaceReview(id: string, actorId: string, digest: string, approvalId: string, now: string): Promise<StoredWorkspaceReview | undefined>;
}
