import { isDeepStrictEqual } from 'node:util';
import { type InfraPlan, type MarketplaceRecoveryDeclaration, type Store } from '@platfolio/contracts';
import type { components } from '@platfolio/api-contract/product-types';
import type { AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import type { AppDraft } from '../../contracts/src/app-draft.ts';
import { buildImagesMatchPlan } from '../../contracts/src/spoke-registry-key.ts';
import { acquiredDeployment } from './acquired-release.ts';
import type { DeploymentAddress, DeploymentReview } from './deployment-reviews.ts';
import { sameDeploymentRecipe } from './hosting-plan.ts';
import { verifiedBuildPin } from './verified-build.ts';

type Issue = components['schemas']['Issue'];
type Reads = Pick<Store, 'readAppDeploymentEvidence' | 'readSpokeAcquisition' | 'readAppBuild'>;
export const needsCheckpoint = 'The current data must be compatible with the earlier images. Select a verified recovery checkpoint in Lifecycle.';

type Matched = { record: AppDeploymentRecord; review: DeploymentReview & { providerPlan: InfraPlan }; pin: NonNullable<DeploymentReview['plan']['proposed']> };
export async function verifiedDeployment(store: Reads, address: DeploymentAddress, id: string) {
  const found = await store.readAppDeploymentEvidence({ ...address, id });
  const review = found?.review as DeploymentReview | undefined;
  const providerPlan = review?.providerPlan;
  if (!found?.record.projectId || found.record.state !== 'succeeded' || !found.record.observed?.length || !providerPlan ||
    providerPlan.teamId !== address.teamId || providerPlan.instanceId !== address.appId ||
    providerPlan.environments.length !== 1 || providerPlan.environments[0]?.name !== address.environment ||
    review?.kind !== 'deployment') return;
  const planned = providerPlan.environments[0].services;
  if (found.record.observed.length !== planned.length || !planned.every(({ name, digest }) =>
    found.record.observed!.some(({ service, digest: observed }) => service === name && observed === digest))) return;
  return { record: found.record, review: { ...review, providerPlan } };
}

export async function rollbackDeployment(store: Reads, address: DeploymentAddress, id: string): Promise<Matched | undefined> {
  const matched = await verifiedDeployment(store, address, id);
  const pin = matched?.review.plan.proposed;
  if (matched && pin) return { ...matched, pin };
}

export async function rollbackCompatibility(store: Reads, app: AppDraft, installed: Matched, candidate: Matched) {
  const blockers: Issue[] = [];
  let currentLabel = installed.pin.sourceCommit?.slice(0, 12) ?? 'Current release';
  let candidateLabel = candidate.pin.sourceCommit?.slice(0, 12) ?? 'Previous release';
  let probe: MarketplaceRecoveryDeclaration | undefined;
  const current = installed.review.providerPlan.environments[0]!;
  const earlier = candidate.review.providerPlan.environments[0]!;
  if (!sameDeploymentRecipe(current, earlier)) {
    blockers.push({ code: 'precondition_failed', message: 'The previous deployment used different settings, services, or storage. Review Lifecycle before applying the earlier images.' });
  }
  const stateful = Boolean(earlier.databases.length || earlier.buckets.length || earlier.volumes?.length);
  if (app.acquisition) {
    const receipt = (entry: Matched) => store.readSpokeAcquisition(app.teamId, entry.review.artifactReceiptId ?? app.acquisition!.receiptId);
    const [live, prior] = await Promise.all([receipt(installed), receipt(candidate)]);
    const from = live && acquiredDeployment(live);
    const to = prior && acquiredDeployment(prior);
    if (!from || !to || !prior || !live || from.source.digest !== installed.pin.digest || to.source.digest !== candidate.pin.digest ||
      live.acquisition.release.platformId !== prior.acquisition.release.platformId || live.acquisition.variant !== prior.acquisition.variant) {
      blockers.push({ code: 'artifact_verification_failed', message: 'Verify both immutable release receipts from this app before rolling back.' });
    } else {
      currentLabel = from.manifest.metadata.version;
      candidateLabel = to.manifest.metadata.version;
      const before = from.manifest.spec;
      const after = to.manifest.spec;
      const inputs = (spec: typeof before) => [spec.capabilities, spec.provides, Object.entries(spec.services)
        .map(([name, service]) => [name, service.dependsOn, service.dependencyConditions])];
      if (!isDeepStrictEqual(inputs(before), inputs(after))) {
        blockers.push({ code: 'precondition_failed', message: 'The previous release used different dependencies. Review Lifecycle before rolling back.' });
      }
      const compatible = before.dataRecovery?.schema === after.dataRecovery?.schema;
      if (!compatible || ((stateful || before.dataRecovery || after.dataRecovery) &&
        (!before.dataRecovery || !after.dataRecovery || before.dataRecovery.service !== after.dataRecovery.service ||
          before.dataRecovery.path !== after.dataRecovery.path))) {
        blockers.push({ code: 'precondition_failed', message: needsCheckpoint });
      } else probe = after.dataRecovery;
    }
  } else {
    const build = candidate.review.buildId && await store.readAppBuild(candidate.review.buildId);
    const verified = build ? verifiedBuildPin(build) : undefined;
    if (!build || !verified || build.teamId !== app.teamId || build.appId !== app.id ||
      build.source.repository !== app.compose?.repositorySource?.repository || verified.digest !== candidate.pin.digest ||
      !buildImagesMatchPlan(candidate.review.providerPlan, earlier.name, verified.images)) {
      blockers.push({ code: 'artifact_verification_failed', message: 'Verify the previous source build and its retained images before rolling back.' });
    }
    if (stateful) blockers.push({ code: 'precondition_failed', message: needsCheckpoint });
  }
  return { blockers, probe, currentLabel, candidateLabel };
}
