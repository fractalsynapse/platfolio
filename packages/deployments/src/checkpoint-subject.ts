import type { HostingTarget, Store } from '@platfolio/contracts';
import { buildImagesMatchPlan } from '../../contracts/src/spoke-registry-key.ts';
import type { AppCheckpointAddress } from '../../contracts/src/app-checkpoint-journal.ts';
import { acquiredDeployment } from './acquired-release.ts';
import { switchEvidence } from './deployment-evidence.ts';
import type { ReadConnection } from './deployment-reviews.ts';
import { rollbackDeployment } from './image-rollback.ts';
import { verifiedBuildPin } from './verified-build.ts';

type Reads = Pick<Store, 'findAppDraft' | 'latestAppDeployment' | 'readAppDeploymentEvidence' | 'readAppBuild' | 'readSpokeAcquisition'>;

export async function checkpointSubject(store: Reads, hosting: ReadConnection, scope: AppCheckpointAddress, personId: string, deploymentId: string) {
  const { teamId, appId, environment } = scope;
  const [app, current, matched, connection] = await Promise.all([
    store.findAppDraft(teamId, { id: appId }),
    store.latestAppDeployment(scope),
    rollbackDeployment(store, { ...scope, personId }, deploymentId),
    hosting({ teamId, personId }),
  ]);
  if (!app || current?.id !== deploymentId || !matched) return { reason: 'pin' as const };
  const { review } = matched;
  const workspaceId = review.providerTarget;
  if (!workspaceId || connection?.integrationId !== review.providerPlan.provider || connection.id !== review.plan.targetConnection || connection?.status !== 'verified' ||
      !connection.allowedResources?.includes(workspaceId)) return { reason: 'provider' as const };
  const plan = review.providerPlan;
  const pin = switchEvidence(current, plan);
  if (!pin) return { reason: 'pin' as const };
  const target: HostingTarget = { id: app.id, teamId, name: app.slug, provider: plan.provider, workspaceId };
  if (app.acquisition) {
    const acquired = await store.readSpokeAcquisition(teamId, review.artifactReceiptId ?? app.acquisition.receiptId);
    const release = acquired && acquiredDeployment(acquired);
    if (!acquired || !release || release.source.digest !== matched.pin.digest || release.source.recipeDigest !== matched.pin.recipeDigest ||
      release.source.releaseId !== matched.pin.releaseId) return { reason: 'artifact' as const };
    const { platformId, version, descriptorDigest, images } = acquired.acquisition.release;
    target.artifact = { selection: { platformId, version, descriptorDigest }, images, receiptId: acquired.receipt.id };
    return { target, plan, pin, probe: release.manifest.spec.dataRecovery, app, matched, acquired };
  }
  const build = review.buildId && await store.readAppBuild(review.buildId);
  const verified = build && verifiedBuildPin(build);
  if (!build || !verified || build.teamId !== teamId || build.appId !== appId ||
      !['production', 'staging'].includes(build.environment) || verified.digest !== matched.pin.digest ||
      !buildImagesMatchPlan(plan, environment, verified.images)) return { reason: 'artifact' as const };
  target.build = { id: build.id, environment: build.environment as 'staging' | 'production', images: verified.images };
  return { target, plan, pin, probe: undefined, app, matched };
}
