import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { MarketplaceReleasePinSchema, type CustomerHostingCommand, type Store } from '@platfolio/contracts';
import type { components } from '@platfolio/api-contract/product-types';
import type { AppDraft } from '../../contracts/src/app-draft.ts';
import type { AppCheckpointJob } from '../../contracts/src/app-checkpoint-journal.ts';
import { AppRestoreCheckpointSchema } from '../../contracts/src/app-recovery.ts';
import { acquiredDeployment } from './acquired-release.ts';
import { switchEvidence } from './deployment-evidence.ts';
import type { DeploymentAddress, DeploymentReview } from './deployment-reviews.ts';
import { sameDeploymentRecipe } from './hosting-plan.ts';
import { rollbackDeployment } from './image-rollback.ts';

type Types = components['schemas'];
type RestoreCommand = Extract<CustomerHostingCommand, { action: 'hosting-recovery-apply' }>['body'];
export type AppRestore = Pick<RestoreCommand, 'previous' | 'checkpoint' | 'probe' | 'fallback'>;
type RestoreStore = Pick<Store, 'appCheckpoints' | 'latestAppDeployment' | 'readAppDeploymentEvidence' | 'readSpokeAcquisition' | 'readAppBuild'>;
export type CheckRestore = (review: DeploymentReview, personId: string) => Promise<Types['Issue'] | undefined>;
const digest = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex');

export async function restoreSelection(store: RestoreStore, address: DeploymentAddress, app: AppDraft, pointId: string, fallbackId?: string) {
  const { appId, teamId, environment } = address;
  const point = await store.appCheckpoints.read(pointId);
  if (!point || point.appId !== appId || point.teamId !== teamId || point.environment !== environment) return { status: 404 } as const;
  const current = await store.latestAppDeployment(address);
  const [selected, installed] = await Promise.all([
    rollbackDeployment(store, address, point.deploymentId), current && rollbackDeployment(store, address, current.id),
  ]);
  if (!selected || !installed || !['staging', 'production'].includes(environment) || !app.acquisition ||
      selected.record.projectId !== installed.record.projectId || selected.review.providerTarget !== installed.review.providerTarget ||
      selected.review.plan.targetConnection !== installed.review.plan.targetConnection) {
    return { status: 422, reason: 'Choose an acquired release checkpoint from the current Railway project and environment.' } as const;
  }
  const plan = selected.review.providerPlan;
  const recipe = plan.environments[0]!;
  const [db] = recipe.databases;
  const result = point.result;
  const volume = result?.volumes[0];
  const backup = volume?.backup;
  if (point.state !== 'succeeded' || !backup || !result?.data || result.projectId !== selected.record.projectId ||
      (backup.expiresAt && Date.parse(backup.expiresAt) <= Date.now()) || !db || db.kind !== 'postgres' || recipe.databases.length !== 1 ||
      recipe.volumes?.length || recipe.buckets.length || result.volumes.length !== 1 || volume.scope !== db.name ||
      !sameDeploymentRecipe(installed.review.providerPlan.environments[0], recipe)) {
    return { status: 422, reason: 'Choose a checkpoint with verified application data and the matching PostgreSQL placement.' } as const;
  }
  const read = (entry: typeof selected) => store.readSpokeAcquisition(teamId, entry.review.artifactReceiptId ?? app.acquisition!.receiptId);
  const [next, live] = await Promise.all([read(selected), read(installed)]);
  const acquired = next && acquiredDeployment(next);
  const bindingShape = (release: NonNullable<typeof acquired>) => [release.manifest.spec.capabilities, release.manifest.spec.provides,
    Object.entries(release.manifest.spec.services).map(([name, service]) => [name, service.dependsOn, service.dependencyConditions])];
  const applied = live && acquiredDeployment(live);
  const probe = acquired?.manifest.spec.dataRecovery;
  if (!next || !live || !acquired || !applied || !probe || probe.schema !== result.data.schema ||
      acquired.source.digest !== selected.pin.digest || applied.source.digest !== installed.pin.digest ||
      acquired.source.recipeDigest !== selected.pin.recipeDigest || applied.source.recipeDigest !== installed.pin.recipeDigest ||
      next.acquisition.release.platformId !== live.acquisition.release.platformId ||
      next.acquisition.variant !== live.acquisition.variant || !isDeepStrictEqual(bindingShape(acquired), bindingShape(applied))) {
    return { status: 422, reason: 'The checkpoint release, data schema, or required service connections could not be verified.' } as const;
  }
  const pin = (entry: typeof selected, receipt: typeof next) => {
    const { platformId, version, descriptorDigest } = receipt.acquisition.release;
    return MarketplaceReleasePinSchema.safeParse({ ...switchEvidence(entry.record, entry.review.providerPlan),
      release: { platformId, version, descriptorDigest }, receiptId: receipt.receipt.id }).data;
  };
  const previous = pin(installed, live);
  const checkpoint = AppRestoreCheckpointSchema.safeParse({
    id: point.id, pin: pin(selected, next), backup, writeCutoff: backup.createdAt, recordedAt: point.updatedAt, recordedBy: point.actorId,
    data: result.data, target: { projectId: result.projectId, environmentId: result.environmentId, database: db.name,
      databaseServiceId: volume.serviceId, volumeId: volume.volumeId, volumeInstanceId: volume.volumeInstanceId, mountPath: volume.mountPath },
  }).data;
  if (!previous || !checkpoint) return { status: 422, reason: 'The checkpoint lacks a verified deployment or volume reference.' } as const;

  if (environment === 'staging' && installed.review.stagingRecovery?.checkpoint.id === point.id) {
    // The upgrade verified the replacement volume attached by its reviewed predecessor.
    const earlier = installed.record.previous && await rollbackDeployment(store, address, installed.record.previous);
    if (!earlier || earlier.record.action !== 'restore' || !earlier.record.restoredVolume ||
        earlier.review.restore?.checkpoint.id !== point.id || earlier.pin.digest !== selected.pin.digest ||
        earlier.record.projectId !== installed.record.projectId || earlier.review.providerTarget !== installed.review.providerTarget) {
      return { status: 422, reason: 'The upgrade is missing evidence of the previously restored staging volume.' } as const;
    }
    previous.recovery = { checkpointId: point.id, volumeInstanceId: earlier.record.restoredVolume };
  }

  let fallback: AppRestore['fallback'];
  if (environment === 'production') {
    const fallbackOn = (row: AppCheckpointJob | undefined) => {
      const [saved] = row?.result?.volumes ?? [];
      const savedBackup = saved?.backup;
      if (!row || row.id === point.id || row.teamId !== teamId || row.appId !== appId || row.environment !== environment ||
          row.state !== 'succeeded' || row.deploymentId !== installed.record.id ||
          !applied.manifest.spec.dataRecovery || row.result?.data?.schema !== applied.manifest.spec.dataRecovery.schema ||
          row.result?.projectId !== result.projectId || row.result?.environmentId !== result.environmentId ||
          row.result?.volumes.length !== 1 || !saved || !savedBackup || savedBackup.id === backup.id ||
          Date.parse(savedBackup.createdAt) <= Date.parse(backup.createdAt) ||
          (savedBackup.expiresAt && Date.parse(savedBackup.expiresAt) <= Date.now())) return;
      const { backup: _backup, ...placement } = saved;
      const { backup: _selected, ...selectedPlacement } = volume;
      if (!isDeepStrictEqual(placement, selectedPlacement)) return;
      const { platformId, version, descriptorDigest, images } = live.acquisition.release;
      return { id: row.id, backup: savedBackup, artifact: { receiptId: live.receipt.id, selection: { platformId, version, descriptorDigest }, images } };
    };
    const candidates = fallbackId ? [await store.appCheckpoints.read(fallbackId)] : await store.appCheckpoints.list({ teamId, appId, environment }, 100);
    fallback = candidates.map(fallbackOn).find(Boolean);
    if (!fallback) return { status: 422, reason: 'Create a verified checkpoint of the currently applied production release before reviewing this restore.' } as const;
  }
  return { status: 200, selected, installed, artifactReceiptId: next.receipt.id,
    restore: { previous, checkpoint, probe, ...(fallback ? { fallback } : {}) } satisfies AppRestore } as const;
}

export async function reviewAppRestore(store: RestoreStore & Pick<Store, 'getTeam' | 'findWorkspaceReviewByRequest' | 'reserveWorkspaceReview'>,
  siteOrigin: string, installationId: string, address: DeploymentAddress, app: AppDraft, input: Types['LifecyclePlanInput'],
  requestKey: string, mappingRevision: string, check?: CheckRestore) {
  if (!input.restorePointId || input.candidateReleaseId || input.stagingDeploymentId || input.previousDeploymentId || input.service) {
    return { status: 422, reason: 'Select the verified checkpoint to restore in this environment.' } as const;
  }
  const intentDigest = digest(['restore', address, mappingRevision, input.restorePointId, input.expectedAppliedDigest, input.hostingConnectionId]);
  const { teamId, appId, environment, personId } = address;
  const respond = (plan: Types['Plan']) => ({ status: 201, body: plan, location: plan.review!.href } as const);
  const conflict = { status: 409, reason: 'This request key belongs to a different restore review.' } as const;
  const replay = await store.findWorkspaceReviewByRequest(teamId, personId, requestKey);
  if (replay) return replay.intentDigest === intentDigest ? respond((replay.document as DeploymentReview).plan) : conflict;
  const scope = await restoreSelection(store, address, app, input.restorePointId);
  if (scope.status !== 200) return scope;
  const { installed, selected, restore, artifactReceiptId } = scope;
  if (installed.review.mappingRevision !== mappingRevision ||
      (input.expectedAppliedDigest && input.expectedAppliedDigest !== installed.pin.digest)) {
    return { status: 412, reason: 'The applied release or hosting settings changed. Reopen Lifecycle to review the restore.' } as const;
  }
  const targetConnection = installed.review.plan.targetConnection;
  const providerTarget = installed.review.providerTarget;
  const team = await store.getTeam(teamId);
  if (!team.ok) return { status: 404 } as const;
  const id = randomUUID();
  const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
  const { checkpoint, probe } = restore;
  const envPath = '/dashboard/teams/' + encodeURIComponent(team.value.name) + '/apps/' + encodeURIComponent(app.slug) + '/environments/' + environment;
  const url = (path: string) => new URL(path, siteOrigin).href;
  const blockers: Types['Issue'][] = [];
  if (targetConnection !== 'railway' || !providerTarget || input.hostingConnectionId && input.hostingConnectionId !== targetConnection) {
    blockers.push({ code: 'provider_authorization_required', message: 'Reconnect the Railway workspace used by this environment.' });
  }
  const evidence: NonNullable<Types['Plan']['evidence']> = [{
    source: 'provider', result: 'verified', freshness: 'current', observedAt: checkpoint.backup.createdAt,
    reference: checkpoint.target.database + ' · ' + probe.schema, link: { rel: 'restore-point',
      href: url(envPath + '/lifecycle?point=' + encodeURIComponent(checkpoint.id)), label: checkpoint.pin.release.version },
  }, { source: 'provider', result: 'pending', freshness: 'unknown', reference: 'Reviewed Railway project and environment',
    link: { rel: 'railway-restore', href: 'https://railway.com/project/' + encodeURIComponent(checkpoint.target.projectId) +
      '?environmentId=' + encodeURIComponent(checkpoint.target.environmentId), label: 'Open Railway' } }];
  if (restore.fallback) evidence.push({ source: 'provider', result: 'verified', freshness: 'current', observedAt: restore.fallback.backup.createdAt,
    reference: 'Checkpoint of the current production release', link: { rel: 'safety-checkpoint',
      href: url(envPath + '/lifecycle?point=' + encodeURIComponent(restore.fallback.id)), label: 'View safety checkpoint' } });
  const plan: Types['Plan'] = { id, expiresAt, digest: 'sha256:' + digest([id, intentDigest, expiresAt, restore, selected.review.providerPlan.planHash]),
    action: 'restore', approval: 'human', scope: { installationId, teamId, appId, environment }, expected: installed.pin, proposed: selected.pin,
    ...(targetConnection ? { targetConnection } : {}), blockers, evidence,
    review: { rel: 'review', href: url('/dashboard/changes/' + id) },
    changes: [`Pause ${environment} writes and expect downtime until the restore verifies.`,
      'Approve the checkpoint volume replacement in Railway. Writes after the saved checkpoint will be absent from the restored volume.',
      'Redeploy the retained release and verify application data and health.'],
  };
  const review: DeploymentReview = { kind: 'deployment', plan, mappingRevision, restore,
    previousDeploymentId: installed.record.id, artifactReceiptId, providerPlan: selected.review.providerPlan,
    ...(providerTarget ? { providerTarget } : {}) };
  if (!blockers.length) {
    const blocker = check ? await check(review, personId) : { code: 'provider_unavailable' as const, message: 'The spoke worker could not prepare the restore.' };
    if (blocker) blockers.push(blocker);
    else evidence.push({ source: 'registry', freshness: 'current', result: 'verified', reference: 'Retained release images' });
  }
  const saved = await store.reserveWorkspaceReview({ id, teamId, actorId: personId, requestKey, intentDigest,
    digest: plan.digest, expiresAt, document: review });
  if (saved) return respond((saved.document as DeploymentReview).plan);
  return conflict;
}
