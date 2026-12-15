import { workspaceRailwayHostnames } from '../../contracts/src/railway-installation-addresses.ts';
import { createHash, createHmac } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { InstallationRecipePin, InstallationTarget } from '../../contracts/src/installation-provider.ts';

type SpokePackage = components['schemas']['SpokePackage'];
type SpokeLaunch = components['schemas']['SpokeLaunch'];
type SpokeUpdate = components['schemas']['SpokeUpdate'];
type UpdateDetails = components['schemas']['WorkspaceUpdateReviewDetails'];
type Plan = components['schemas']['Plan'];
type WorkspaceReviewInput = {
  id: string; installationId: string; teamId: string; actorId: string;
  release: SpokePackage; recipe?: InstallationRecipePin; workspaceName: string; createdAt: string;
} & ({ intent: SpokeLaunch; ownerAddressFingerprint: string; teamSlug?: string }
  | { intent: SpokeUpdate; target: InstallationTarget; expected: SpokePackage['pin']; hostingConnectionId: string; managedUpdate?: { details: UpdateDetails } });
export type WorkspaceReview = WorkspaceReviewInput & { digest: string; expiresAt: string };

export function reviewedWorkspaceAdditions(review: Extract<WorkspaceReview, { target: object }>) {
  const installed = review.expected.images;
  const next = review.release.pin.images;
  if (!installed?.length || !next?.length) return [];
  const installedNames = new Set(installed.map(({ service }) => service));
  return next.filter(({ service }) => !installedNames.has(service)).map(({ service }) => service);
}

const reviewLifetime = 30 * 60_000;
export const addressFingerprint = (secret: string, actorId: string, address: string) =>
  'sha256:' + createHmac('sha256', secret).update(JSON.stringify([actorId, address])).digest('hex');
const serviceKinds: Record<string, NonNullable<Plan['services']>[number]['kind']> = {
  api: 'web', site: 'web', identity: 'identity', database: 'storage', vault: 'storage', registry: 'storage', worker: 'worker',
};

export function createWorkspaceReview(input: WorkspaceReviewInput): WorkspaceReview {
  const { release, id, installationId, teamId, actorId, workspaceName } = input;
  if (release.id !== input.intent.packageReleaseId || release.pin.kind !== 'release' || !release.pin.recipeDigest || release.buildEvidence?.digest !== input.intent.packageEvidenceDigest) {
    throw new Error('The review needs the exact verified release');
  }
  const expiresAt = new Date(Date.parse(input.createdAt) + reviewLifetime).toISOString();
  let normalized: WorkspaceReviewInput;
  let placement: unknown[];
  if ('target' in input) {
    const { action, spokeId, expectedReleaseId, packageReleaseId, packageEvidenceDigest } = input.intent;
    const { id: targetId, projectId, workspaceId, name, requested } = input.target;
    if (spokeId !== targetId || expectedReleaseId !== input.expected.releaseId || packageReleaseId === expectedReleaseId ||
      requested.length !== 1 || requested[0] !== 'production') throw new Error('Review the original production workspace and its installed pin');
    normalized = { ...input, intent: { action, spokeId, expectedReleaseId, packageReleaseId, ...(packageEvidenceDigest ? { packageEvidenceDigest } : {}) } };
    placement = [targetId, projectId, workspaceId, name, requested, input.hostingConnectionId, input.expected, input.managedUpdate];
  } else {
    const { action, name, packageReleaseId, hostingConnectionId, providerWorkspace, packageEvidenceDigest } = input.intent;
    normalized = { ...input, intent: { action, name, packageReleaseId, hostingConnectionId, providerWorkspace, ...(packageEvidenceDigest ? { packageEvidenceDigest } : {}) } };
    placement = [input.ownerAddressFingerprint, input.teamSlug];
  }
  const binding = [id, installationId, teamId, actorId, expiresAt, workspaceName,
    normalized.intent, placement, release.pin.digest, release.pin.recipeDigest, release.pin.sourceCommit, release.pin.images];
  const digest = 'sha256:' + createHash('sha256').update(JSON.stringify(binding)).digest('hex');
  return { ...normalized, digest, expiresAt };
}

export function presentWorkspaceReview(review: WorkspaceReview, siteOrigin: string): Plan {
  const update = 'target' in review;
  const additions = update ? reviewedWorkspaceAdditions(review) : [];
  const hosts = !update && review.teamSlug && workspaceRailwayHostnames(review.teamSlug, review.intent.name, 'production');
  return {
    id: review.id, digest: review.digest,
    scope: { installationId: review.installationId, teamId: review.teamId, environment: 'production', ...(update ? { spokeId: review.target.id } : {}) },
    action: update ? 'update_private_workspace' : 'launch_private_workspace', approval: update && review.managedUpdate ? 'human_step_up' : 'human', expiresAt: review.expiresAt, blockers: [],
    changes: update ? [`Update ${review.target.name} in ${review.workspaceName}.`, 'Keep the existing production project, storage, and app deployments.',
      ...additions.map((service) => `Add ${service} as a private service.`)]
      : [`Create ${review.intent.name} in ${review.workspaceName}.`, 'Deploy one production environment.',
        ...Object.values(hosts || {}).map((host) => `Reserve ${host}.`)],
    ...(review.release.buildEvidence ? { spokePackage: review.release.buildEvidence } : {}),
    proposed: review.release.pin, ...(update ? { expected: review.expected } : {}),
    ...(update && review.managedUpdate ? { workspaceUpdate: review.managedUpdate.details } : {}),
    targetConnection: update ? review.hostingConnectionId : review.intent.hostingConnectionId,
    services: (review.release.pin.images ?? []).map(({ service, digest }) => ({ service, kind: serviceKinds[service] ?? 'worker',
      change: !update || additions.includes(service) ? 'create' : serviceKinds[service] === 'storage' ? 'reuse' : 'update',
      public: ['api', 'site', 'identity'].includes(service), imageDigest: digest })),
    review: { rel: 'review', href: new URL('/dashboard/changes/' + encodeURIComponent(review.id), siteOrigin).href },
  };
}
