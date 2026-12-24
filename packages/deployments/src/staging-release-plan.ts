import { randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { InfraPlan } from '@platfolio/contracts';
import type { AppDraft } from '../../contracts/src/app-draft.ts';
import type { AppEnvironmentDraft } from '../../contracts/src/app-environment.ts';
import type { DeploymentAddress, DeploymentReview, ReadConnection, ReviewStore } from './deployment-reviews.ts';
import { receiptEvidenceLink } from './deployment-evidence.ts';
import { imageReleaseCandidate, type CheckRetainedRelease } from './stage-release-review.ts';
import { stagingSchemaRecovery } from './staging-schema-recovery.ts';
import type { DependencyCapabilities } from './deployment-dependencies.ts';

type Plan = components['schemas']['Plan'];
type Intent = components['schemas']['LifecyclePlanInput'];
type Address = DeploymentAddress;
type ReviewResponse = { readonly status: 201; readonly body: Plan; readonly location: string };
export type ReviewReservation = (review: DeploymentReview, address: Address, requestKey: string, intentDigest: string) =>
  Promise<ReviewResponse | { readonly status: 409; readonly reason: string }>;

type Dependencies = {
  store: ReviewStore;
  siteOrigin: string;
  installationId: string;
  readConnection: ReadConnection;
  checkRetained: CheckRetainedRelease | undefined;
  dependencyCapabilities?: DependencyCapabilities | undefined;
  verifyVolumePins(plan: InfraPlan | undefined, workspace: string | undefined, appName: string, blockers: Plan['blockers']): Promise<void>;
  hash(value: unknown): string;
  projection(plan: InfraPlan, change: 'update'): NonNullable<Plan['services']>;
  reserve: ReviewReservation;
  response(review: DeploymentReview): ReviewResponse;
};

export async function planStagingRelease(address: Address, input: Intent, requestKey: string,
  app: AppDraft, settings: AppEnvironmentDraft,
  { store, siteOrigin, installationId, readConnection, checkRetained, dependencyCapabilities, verifyVolumePins, hash, projection, reserve, response }: Dependencies) {
  const { teamId, personId, appId, environment } = address;
  if (environment !== 'staging' || !input.candidateReleaseId || !input.expectedAppliedDigest || !app.acquisition ||
    input.stagingDeploymentId || input.previousDeploymentId || input.service) {
    return { status: 422, reason: 'Choose an acquired OCI release for this app’s staging environment.' } as const;
  }
  const intentDigest = hash(['stage_release', address, settings.revision, input.candidateReleaseId, input.expectedAppliedDigest, input.hostingConnectionId, ...(input.restorePointId ? [input.restorePointId] : [])]);
  const previous = await store.findWorkspaceReviewByRequest(teamId, personId, requestKey);
  if (previous) return previous.intentDigest === intentDigest ? response(previous.document as DeploymentReview)
    : { status: 409, reason: 'This request key already identifies another release review.' } as const;
  const current = await store.latestAppDeployment(address);
  const found = current && await store.readAppDeploymentEvidence({ ...address, id: current.id });
  const applied = found?.review as DeploymentReview | undefined;
  if (!current?.observed?.length || applied?.kind !== 'deployment' || !applied.plan.proposed) {
    return { status: 422, reason: 'Deploy the acquired app into staging and verify its initial release first.' } as const;
  }
  if (applied.plan.proposed.digest !== input.expectedAppliedDigest) {
    return { status: 412, reason: 'The staging pin changed. Open the current deployment and review it again.' } as const;
  }
  const candidate = await imageReleaseCandidate(store, address, app, settings, applied, current,
    { releaseId: input.candidateReleaseId, reviewSchemaChange: true }, dependencyCapabilities);
  if (candidate.status !== undefined) return candidate;
  const { acquisition, blockers, providerPlan, release } = candidate;
  const previousProbe = candidate.previousProbe;
  const nextProbe = release.manifest.spec.dataRecovery;
  const changesSchema = previousProbe?.schema !== nextProbe?.schema;
  if (!changesSchema && input.restorePointId) {
    return { status: 422, reason: 'Select a checkpoint only for a staging schema upgrade.' } as const;
  }
  const recovery = changesSchema && await stagingSchemaRecovery(
    store, address, app, current, applied, nextProbe, input.restorePointId,
  );
  if (recovery && 'reason' in recovery) blockers.unshift({ code: 'precondition_failed', message: recovery.reason });
  const stagingRecovery = recovery && 'checkpoint' in recovery ? recovery : undefined;
  const connection = await readConnection(address);
  const target = applied.providerTarget;
  if (!target || connection?.id !== applied.plan.targetConnection || connection?.status !== 'verified' ||
    !connection.allowedResources?.includes(target) || (input.hostingConnectionId ?? settings.mappings.connectionId ?? connection.id) !== connection.id) {
    blockers.unshift({ code: 'provider_authorization_required', message: 'Reconnect the Railway workspace used by the staging deployment.' });
  }
  if (!blockers.length) await verifyVolumePins(providerPlan, target, app.slug, blockers);
  const retained = !blockers.length && await checkRetained?.(address, acquisition.receiptId);
  if (!blockers.length && !retained) {
    blockers.push({ code: 'artifact_verification_failed', message: 'Sync the acquired release to your spoke registry before staging it.' });
  }
  const id = randomUUID();
  const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
  const team = await store.getTeam(teamId);
  if (!team.ok) return { status: 404 } as const;
  const plan: Plan = {
    id, expiresAt, digest: 'sha256:' + hash([id, intentDigest, expiresAt, current.id, release.source.digest, providerPlan?.planHash, stagingRecovery]),
    action: 'stage_release', approval: 'human', scope: { installationId, teamId, appId, environment },
    ...(applied.plan.targetConnection ? { targetConnection: applied.plan.targetConnection } : {}),
    expected: applied.plan.proposed, proposed: release.source, blockers: blockers.slice(0, 100),
    ...(stagingRecovery ? { restorePointId: stagingRecovery.checkpoint.id,
      stagingSchemaUpgrade: {
        currentSchema: stagingRecovery.probe.previousSchema,
        candidateSchema: stagingRecovery.probe.schema,
        checkpointCapturedAt: stagingRecovery.checkpoint.backup.createdAt,
        ...(stagingRecovery.checkpoint.backup.expiresAt ? { checkpointRetainedUntil: stagingRecovery.checkpoint.backup.expiresAt } : {}),
      } } : {}),
    review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href },
    evidence: [{ source: 'provider', freshness: 'current', observedAt: current.updatedAt, result: 'verified', reference: current.id,
      link: { rel: 'current-deployment', label: candidate.previousVersion, href: new URL(
        ['/dashboard/teams', team.value.name, 'apps', app.slug, 'environments', environment, 'deployments', current.id]
          .map((segment, index) => index ? encodeURIComponent(segment) : segment).join('/'), siteOrigin).href } },
      { source: 'registry', freshness: retained ? 'current' : 'unknown', result: retained ? 'verified' : 'pending',
      reference: release.manifest.metadata.version,
        link: receiptEvidenceLink(siteOrigin, team.value.name, acquisition.receiptId,
          'Open release ' + release.manifest.metadata.version + ' acquisition') }],
    changes: ['Switch the staging containers to the acquired ' + release.manifest.metadata.version + ' image digests.',
      'Keep the staging settings, bindings, domains, and attached data.',
      ...(changesSchema ? ['Pause staging writes before applying. Verification checks the restored volume, new schema, and original record.'] : []),
      'Production keeps its current release.'],
    ...(providerPlan ? { services: projection(providerPlan, 'update').slice(0, 100) } : {}),
  };
  return reserve({ kind: 'deployment', plan, mappingRevision: settings.revision, previousDeploymentId: current.id,
    ...(stagingRecovery ? { stagingRecovery } : {}), artifactReceiptId: acquisition.receiptId, ...(providerPlan ? { providerPlan } : {}), ...(target ? { providerTarget: target } : {}) },
  address, requestKey, intentDigest);
}
