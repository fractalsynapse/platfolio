import type { InstallationJournal } from './installation-journal.ts';
import type { AppDomainExecution } from './app-domain.ts';
import type { AppHealthExecution } from './app-health.ts';
import type { AppDeploymentScope } from './app-deployment.ts';
import type { AppAccessExecution } from './app-access-authority.ts';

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

export interface ManagedUpdateSubmission {
  submittedAt: string;
  intentDigest: string;
  actorRef?: string;
  rejectedAt?: string;
}

export type StoredWorkspaceReview = WorkspaceReviewRef & {
  approvalId?: string; approvedAt?: string; managedUpdateSubmission?: ManagedUpdateSubmission; operation?: InstallationJournal; completedAt?: string; appDomainExecution?: AppDomainExecution; appHealthExecution?: AppHealthExecution;
  appAccessExecution?: AppAccessExecution;
};

export interface WorkspaceReviews {
  reserveWorkspaceReview(input: WorkspaceReviewRef): Promise<StoredWorkspaceReview | undefined>;
  findWorkspaceReviewByRequest(teamId: string, actorId: string, requestKey: string): Promise<StoredWorkspaceReview | undefined>;
  workspaceReviewCompleted(teamId: string, id: string): Promise<boolean>;
  readWorkspaceReview(id: string, actorId: string): Promise<StoredWorkspaceReview | undefined>;
  approveWorkspaceReview(id: string, actorId: string, digest: string, approvalId: string, now: string): Promise<StoredWorkspaceReview | undefined>;
  submitManagedWorkspaceUpdate(id: string, actorId: string, approvalId: string,
    submission: ManagedUpdateSubmission): Promise<StoredWorkspaceReview | undefined>;
  finishManagedWorkspaceUpdate(id: string, actorId: string, approvalId: string, now: string): Promise<StoredWorkspaceReview | undefined>;
  rejectLocalWorkspaceUpdate(id: string, actorId: string, now: string): Promise<void>;
  latestLocalWorkspaceUpdate(teamId: string, actorId: string): Promise<StoredWorkspaceReview | undefined>;
  completeWorkspaceReview(id: string, actorId: string, approvalId: string, now: string): Promise<StoredWorkspaceReview | undefined>;
  recordAppDomainExecution(id: string, actorId: string, approvalId: string | undefined, execution: AppDomainExecution): Promise<StoredWorkspaceReview | undefined>;
  recordAppHealthExecution(id: string, actorId: string, execution: AppHealthExecution): Promise<StoredWorkspaceReview | undefined>;
  recordAppAccessExecution(id: string, actorId: string, approvalId: string, execution: AppAccessExecution): Promise<StoredWorkspaceReview | undefined>;
  latestAppHealthExecution(scope: AppDeploymentScope, deploymentId: string): Promise<AppHealthExecution | undefined>;
}
