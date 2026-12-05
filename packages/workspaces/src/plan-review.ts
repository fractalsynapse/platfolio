import { createHash, createHmac } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';

type SpokePackage = components['schemas']['SpokePackage'];
type SpokeLaunch = components['schemas']['SpokeLaunch'];
type Plan = components['schemas']['Plan'];
type WorkspaceReviewInput = {
  id: string; installationId: string; teamId: string; actorId: string;
  intent: SpokeLaunch; release: SpokePackage; workspaceName: string;
  ownerAddressFingerprint: string; createdAt: string;
};
export type WorkspaceReview = WorkspaceReviewInput & { digest: string; expiresAt: string };

const reviewLifetime = 30 * 60_000;
export const addressFingerprint = (secret: string, actorId: string, address: string) =>
  'sha256:' + createHmac('sha256', secret).update(JSON.stringify([actorId, address])).digest('hex');
const serviceKinds: Record<string, NonNullable<Plan['services']>[number]['kind']> = {
  api: 'web', site: 'web', identity: 'identity', database: 'storage', vault: 'storage', worker: 'worker',
};

export function createWorkspaceReview(input: WorkspaceReviewInput): WorkspaceReview {
  const { action, name, packageReleaseId, hostingConnectionId, providerWorkspace } = input.intent;
  const intent = { action, name, packageReleaseId, hostingConnectionId, providerWorkspace };
  if (input.release.id !== intent.packageReleaseId || input.release.pin.kind !== 'release' || !input.release.pin.recipeDigest) {
    throw new Error('The review needs the exact verified release');
  }
  const expiresAt = new Date(Date.parse(input.createdAt) + reviewLifetime).toISOString();
  const { id, installationId, teamId, actorId, workspaceName, ownerAddressFingerprint, release } = input;
  const binding = [id, installationId, teamId, actorId, ownerAddressFingerprint, expiresAt, workspaceName,
    intent, release.pin.digest, release.pin.recipeDigest, release.pin.sourceCommit, release.pin.images];
  const digest = 'sha256:' + createHash('sha256').update(JSON.stringify(binding)).digest('hex');
  return { ...input, intent, digest, expiresAt };
}

export function presentWorkspaceReview(review: WorkspaceReview, siteOrigin: string): Plan {
  return {
    id: review.id, digest: review.digest,
    scope: { installationId: review.installationId, teamId: review.teamId, environment: 'production' },
    action: 'launch_private_workspace', approval: 'human', expiresAt: review.expiresAt, blockers: [],
    changes: [`Create ${review.intent.name} in ${review.workspaceName}.`, 'Deploy one production environment.'],
    proposed: review.release.pin, targetConnection: review.intent.hostingConnectionId,
    services: (review.release.pin.images ?? []).map(({ service, digest }) => ({ service, kind: serviceKinds[service] ?? 'worker',
      change: 'create', public: ['api', 'site', 'identity'].includes(service), imageDigest: digest })),
    review: { rel: 'review', href: new URL('/dashboard/changes/' + encodeURIComponent(review.id), siteOrigin).href },
  };
}
