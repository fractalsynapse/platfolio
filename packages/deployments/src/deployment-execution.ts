import { MarketplaceReleasePinSchema, physicalServiceName, type ApplyResult, type HostingTarget, type InfraPlan,
  type MarketplaceReleasePin, type StateSnapshot, type Store } from '@platfolio/contracts';
import type { components } from '@platfolio/api-contract/product-types';
import type { AppDeploymentAddress, AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import type { StoredWorkspaceReview } from '../../contracts/src/workspace-review.ts';
import type { ReviewedRedeploy, ReviewedRedeployResult } from '../../contracts/src/customer-hosting-commands.ts';
import { acquiredDeployment } from './acquired-release.ts';
import type { DeploymentReview, ReadConnection } from './deployment-reviews.ts';
import { operationQueue } from './operation-queue.ts';
import { appSourcePin } from './app-drafts.ts';
import { verifiedBuildPin } from './verified-build.ts';

type Operation = components['schemas']['Operation'];
type Record = AppDeploymentRecord;
type Result = Pick<Record, 'state' | 'reason' | 'observed' | 'attempts' | 'projectId'>;
type DeploymentStore = Pick<Store, 'reserveAppDeployment' | 'readAppDeployment' | 'readAppDeploymentEvidence' | 'pendingAppDeployments' |
  'writeAppDeployment' | 'withAppDeploymentExecution' | 'readWorkspaceReview' | 'findAppDraft' |
  'listAppEnvironments' | 'readSpokeAcquisition' | 'readAppBuild' | 'getTeamMember' | 'latestAppDeployment'>;
export type DeploymentWorker = {
  apply(target: HostingTarget, plan: InfraPlan): Promise<ApplyResult | undefined>;
  observe(target: HostingTarget): Promise<StateSnapshot | false | undefined>;
  redeploy(input: ReviewedRedeploy): Promise<ReviewedRedeployResult | undefined>;
  stage(target: HostingTarget, plan: InfraPlan, previous: MarketplaceReleasePin): Promise<StateSnapshot | 'stale' | 'registry' | undefined>;
};

const messages = {
  settings_changed: 'The source or saved hosting settings changed. Review the current configuration before applying.',
  connection_changed: 'Reconnect the reviewed Railway workspace before resuming this deployment.',
  unconfirmed: 'Railway has not confirmed the result. Refresh or retry the saved operation to check provider state.',
  runtime: 'Railway did not confirm every planned service running on its exact image. Check the services and retry.',
  pin_changed: 'The applied deployment changed. Review the current pin before requesting another change.',
  registry: 'The registry could not supply the pinned images. Restore access to those digests and retry.',
};
const evidence = (record: Record): Operation['evidence'] => (record.observed ?? []).map(({ service, digest }) => ({
  source: 'provider', freshness: 'current', observedAt: record.updatedAt, result: 'verified', reference: service + ' · ' + digest,
}));

function serviceEvidence(plan: InfraPlan, result: StateSnapshot): Record['observed'] {
  if (result.instanceId !== plan.instanceId) return;
  const observed = plan.environments.flatMap(({ name, services }) => services.map(({ name: service, digest }) => {
    const expected = physicalServiceName(service, name);
    const actual = result.services.find((entry) => entry.name === expected && entry.environment === name);
    if (actual?.status === 'live' && actual.numReplicas > 0 && actual.deployedDigest === digest && actual.deploymentId) {
      return { service, digest, deploymentId: actual.deploymentId };
    }
  }));
  if (observed.length && observed.length <= 100 && observed.every((entry) => entry !== undefined)) return observed;
}

export function deploymentExecution(store: DeploymentStore, siteOrigin: string, teamId: string,
  readConnection: ReadConnection, worker: DeploymentWorker) {
  const now = () => new Date().toISOString();
  const write = (record: Record, update: Result) => store.writeAppDeployment({
    ...record, ...update, updatedAt: now(), revision: record.revision + 1,
  });

  function operation(record: Record, review: DeploymentReview) {
    const { id, state, reason, createdAt, updatedAt } = record;
    const href = new URL('/dashboard/operations/' + id, siteOrigin).href;
    const body: Operation = {
      id, scope: review.plan.scope, action: record.action, state, createdAt, updatedAt, planId: id,
      link: { rel: 'operation', href },
      blockers: reason ? [{ code: reason === 'settings_changed' || reason === 'pin_changed' ? 'precondition_failed'
        : reason === 'connection_changed' ? 'provider_authorization_required' : reason === 'registry' ? 'artifact_verification_failed' : 'provider_unavailable',
        message: messages[reason] }] : [],
      evidence: evidence(record),
      ...(review.plan.expected ? { before: review.plan.expected } : {}),
      retryable: (state === 'failed' || state === 'uncertain') && reason !== 'settings_changed' && reason !== 'pin_changed',
      ...(state === 'succeeded' && review.plan.proposed ? { observed: review.plan.proposed } : {}),
    };
    return { status: 202, body, location: href } as const;
  }

  async function resolve(review: DeploymentReview, actorId: string): Promise<
    { target: HostingTarget; prior?: Record; previousRelease?: MarketplaceReleasePin } | 'settings_changed' | 'connection_changed' | 'pin_changed'> {
    const { action, scope, targetConnection, blockers } = review.plan;
    const plan = review.providerPlan;
    if (scope.teamId !== teamId || !scope.appId || !scope.environment || blockers.length || !plan ||
      plan.teamId !== teamId || plan.instanceId !== scope.appId || plan.provider !== 'railway' ||
      plan.environments.length !== 1 || plan.environments[0]?.name !== scope.environment) return 'settings_changed';
    const owner = await store.getTeamMember(teamId, actorId);
    if (!owner.ok || owner.value.role !== 'owner') return 'settings_changed';
    const app = await store.findAppDraft(teamId, { id: scope.appId });
    const settings = (await store.listAppEnvironments(teamId, scope.appId)).find(({ name }) => name === scope.environment);
    if (!app || settings?.revision !== review.mappingRevision) return 'settings_changed';
    const prior = action !== 'deploy' ? await store.latestAppDeployment({ teamId, appId: scope.appId, environment: scope.environment }) : undefined;
    if (action !== 'deploy' && (!prior?.observed?.length || prior.id !== review.previousDeploymentId)) return 'pin_changed';
    const connection = await readConnection({ teamId, personId: actorId });
    const workspace = review.providerTarget;
    if (!workspace || targetConnection !== 'railway' || connection?.id !== targetConnection || connection.status !== 'verified' ||
      !connection.allowedResources?.includes(workspace)) return 'connection_changed';
    const target: HostingTarget = { id: app.id, name: app.slug, teamId, provider: 'railway', workspaceId: workspace };
    if (review.buildId) {
      const build = await store.readAppBuild(review.buildId);
      const verified = verifiedBuildPin(build);
      if (build?.teamId !== teamId || build.appId !== scope.appId || build.environment !== scope.environment ||
        build.pinDigest !== appSourcePin(app.compose)?.digest || verified?.digest !== review.plan.proposed?.digest ||
        !verified || (build.environment !== 'staging' && build.environment !== 'production') || app.acquisition) return 'settings_changed';
      target.build = { id: build.id, environment: build.environment, images: verified.images };
    }
    let previousRelease: MarketplaceReleasePin | undefined;
    if (app.acquisition) {
      const acquired = await store.readSpokeAcquisition(teamId, review.artifactReceiptId ?? app.acquisition.receiptId);
      const receipt = acquired && acquiredDeployment(acquired);
      if (!acquired || receipt?.source.digest !== review.plan.proposed?.digest ||
        receipt?.source.recipeDigest !== review.plan.proposed?.recipeDigest ||
        receipt?.source.releaseId !== review.plan.proposed?.releaseId) return 'settings_changed';
      const { platformId, version, descriptorDigest, images } = acquired.acquisition.release;
      target.artifact = { selection: { platformId, version, descriptorDigest }, images, receiptId: acquired.receipt.id };
      if (action === 'stage_release') {
        if (scope.environment !== 'staging' || !prior?.projectId || !review.artifactReceiptId) return 'pin_changed';
        const found = await store.readAppDeploymentEvidence({ teamId, appId: app.id, environment: 'staging', id: prior.id, personId: actorId });
        const applied = found?.review as DeploymentReview | undefined;
        const earlier = await store.readSpokeAcquisition(teamId, applied?.artifactReceiptId ?? app.acquisition.receiptId);
        if (!earlier || earlier.receipt.pin.digest !== review.plan.expected?.digest ||
          earlier.acquisition.release.platformId !== platformId || earlier.acquisition.variant !== acquired.acquisition.variant) return 'pin_changed';
        const release = earlier.acquisition.release;
        previousRelease = MarketplaceReleasePinSchema.safeParse({
          environment: 'staging', projectId: prior.projectId, planHash: applied?.providerPlan?.planHash,
          release: { platformId, version: release.version, descriptorDigest: release.descriptorDigest },
          receiptId: earlier.receipt.id, verifiedAt: prior.updatedAt,
          services: prior.observed?.map(({ service: name, digest, deploymentId }) => ({ name, digest, deploymentId })),
        }).data;
        if (!previousRelease) return 'pin_changed';
      }
    }
    if (action === 'stage_release' && !previousRelease) return 'settings_changed';
    return { target, ...(prior ? { prior } : {}), ...(previousRelease ? { previousRelease } : {}) };
  }

  async function redeploy(current: Record, review: DeploymentReview, target: HostingTarget, prior: Record) {
    const previous = prior.observed!;
    const service = review.redeployService;
    const reconcile = async (record: Record) => {
      const snapshot = await worker.observe(target);
      const observed = snapshot ? serviceEvidence(review.providerPlan!, snapshot) : undefined;
      const ready = snapshot && (!prior.projectId || snapshot.projectExternalId === prior.projectId) &&
        observed?.length === previous.length && previous.every((before) => {
        const after = observed.find(({ service: name }) => name === before.service);
        return after?.digest === before.digest &&
          (service && service !== before.service ? after.deploymentId === before.deploymentId : after.deploymentId !== before.deploymentId);
      });
      await write(record, ready ? { state: 'succeeded', attempts: record.attempts, observed, projectId: snapshot.projectExternalId }
        : { state: 'uncertain', attempts: record.attempts, reason: 'unconfirmed' });
    };
    if (current.attempts) { await reconcile(current); return; }
    const applying = await write(current, { state: 'applying', attempts: 1 });
    if (!applying) return;
    const result = await worker.redeploy({ target, environment: current.environment, previous, ...(service ? { service } : {}) });
    if (result === 'registry' || result === 'stale') {
      await write(applying, { state: 'failed', attempts: 0, reason: result === 'stale' ? 'pin_changed' : 'registry' });
      return;
    }
    await reconcile(applying);
  }

  async function stage(current: Record, plan: InfraPlan, target: HostingTarget, previous: MarketplaceReleasePin) {
    const applying = current.attempts ? current : await write(current, { state: 'applying', attempts: 1 });
    if (!applying) return;
    const switched = current.attempts ? undefined : await worker.stage(target, plan, previous);
    if (switched === 'stale' || switched === 'registry') {
      await write(applying, { state: 'failed', attempts: 0, reason: switched === 'stale' ? 'pin_changed' : 'registry' });
      return;
    }
    const snapshot = switched ?? await worker.observe(target);
    const observed = snapshot && snapshot.projectExternalId === previous.projectId ? serviceEvidence(plan, snapshot) : undefined;
    const verified = observed?.length === previous.services.length && previous.services.every(({ name, deploymentId }) =>
      observed.some((service) => service.service === name && service.deploymentId !== deploymentId));
    await write(applying, verified ? { state: 'succeeded', attempts: applying.attempts, projectId: previous.projectId, observed }
      : { state: 'uncertain', attempts: applying.attempts, reason: 'unconfirmed' });
  }

  async function execute(id: string) {
    const current = await store.readAppDeployment(id);
    if (!current || (current.state !== 'queued' && current.state !== 'applying')) return;
    const saved = await store.readWorkspaceReview(id, current.actorId);
    const review = saved?.document as DeploymentReview | undefined;
    if (review?.kind !== 'deployment') {
      await write(current, { state: current.attempts ? 'uncertain' : 'cancelled', attempts: current.attempts, reason: 'settings_changed' });
      return;
    }
    const resolved = await resolve(review, current.actorId);
    if (typeof resolved === 'string') {
      await write(current, { state: current.attempts && current.action !== 'deploy' ? 'uncertain'
        : resolved === 'settings_changed' && !current.attempts ? 'cancelled' : 'failed',
        attempts: current.attempts, reason: resolved });
      return;
    }
    const { target, prior, previousRelease } = resolved;
    const plan = review.providerPlan!;
    if (current.action === 'redeploy' && prior) { await redeploy(current, review, target, prior); return; }
    if (current.action === 'stage_release' && previousRelease) { await stage(current, plan, target, previousRelease); return; }
    if (current.attempts) {
      const resumed = await worker.observe(target);
      if (resumed === false || resumed?.services.some(({ environment, status }) => environment === current.environment &&
        ['pending', 'building', 'deploying'].includes(status))) {
        await write(current, { state: 'uncertain', attempts: current.attempts, reason: 'unconfirmed' });
        return;
      }
    }
    const applying = await write(current, { state: 'applying', attempts: current.attempts + 1 });
    if (!applying) return;
    const result = await worker.apply(target, plan);
    const accepted = result?.verified && !result.failures.length && result.instanceId === target.id && result.planHash === plan.planHash;
    const snapshot = accepted ? await worker.observe(target) : undefined;
    const observed = snapshot ? serviceEvidence(plan, snapshot) : undefined;
    const refused = result && (!accepted || snapshot);
    await write(applying, observed && snapshot ? { state: 'succeeded', attempts: applying.attempts, observed, projectId: snapshot.projectExternalId }
      : { state: refused ? 'failed' : 'uncertain', attempts: applying.attempts, reason: refused ? 'runtime' : 'unconfirmed' });
  }

  const { kick, close } = operationQueue({
    pending: () => store.pendingAppDeployments(teamId),
    run: (entry) => store.withAppDeploymentExecution(entry.appId, () => execute(entry.id)),
    reportFailure: () => console.warn('The spoke could not reconcile a queued deployment.'),
  });

  return {
    async previewRedeploy(review: DeploymentReview, personId: string): Promise<NonNullable<Operation['blockers']>[number] | undefined> {
      const resolved = await resolve(review, personId);
      if (typeof resolved === 'string') return { code: 'precondition_failed', message: messages[resolved] };
      const environment = review.plan.scope.environment;
      if (!environment || !resolved.prior?.observed) return { code: 'precondition_failed', message: messages.pin_changed };
      const service = review.redeployService;
      const status = await worker.redeploy({ target: resolved.target, environment, previous: resolved.prior.observed,
        ...(service ? { service } : {}), checkOnly: true });
      if (status === 'ready') return;
      return status === 'registry' ? { code: 'artifact_verification_failed', message: messages.registry }
        : status === 'stale' ? { code: 'precondition_failed', message: messages.pin_changed }
        : { code: 'provider_unavailable', message: 'Platfolio could not check the deployed images. Check the worker and request a fresh review.' };
    },
    async apply(review: DeploymentReview, saved: StoredWorkspaceReview, approvalId: string) {
      if (saved.teamId !== teamId) return { status: 404 } as const;
      const previous = await store.readAppDeployment(saved.id);
      if (previous) return operation(previous, review);
      if (Date.parse(saved.expiresAt) <= Date.now()) return { status: 412, reason: 'Review and approve the current deployment again' } as const;
      if (review.plan.blockers.length) return { status: 422, reason: 'Resolve the deployment blockers' } as const;
      const resolved = await resolve(review, saved.actorId);
      if (typeof resolved === 'string') return { status: 412, reason: messages[resolved] } as const;
      const action = review.plan.action;
      if (action !== 'deploy' && action !== 'redeploy' && action !== 'stage_release') return { status: 422, reason: 'Choose a supported deployment action.' } as const;
      const queued = await store.reserveAppDeployment({ id: saved.id, teamId, actorId: saved.actorId, approvalId,
        appId: resolved.target.id, environment: review.plan.scope.environment!, createdAt: now(), mappingRevision: review.mappingRevision, action,
        ...(review.previousDeploymentId ? { previous: review.previousDeploymentId } : {}) });
      if (!queued) return { status: 409, reason: 'Check the current settings and existing deployment before applying again' } as const;
      kick();
      return operation(queued, review);
    },
    async read(review: DeploymentReview, id: string) {
      const record = await store.readAppDeployment(id);
      return record?.teamId === teamId ? operation(record, review) : undefined;
    },
    async deployment(address: AppDeploymentAddress): Promise<components['schemas']['Deployment'] | undefined> {
      if (address.teamId !== teamId) return;
      const found = await store.readAppDeploymentEvidence(address);
      if (!found) return;
      const { record, review } = found;
      const { scope, proposed } = (review as DeploymentReview).plan;
      return { id: record.id, scope, state: record.state, evidence: evidence(record),
        ...(address.personId === record.actorId ? { operationId: record.id } : {}),
        ...(proposed ? { desired: proposed, ...(record.state === 'succeeded' ? { applied: proposed } : {}) } : {}) };
    },
    async retry(review: DeploymentReview, saved: StoredWorkspaceReview) {
      const record = await store.readAppDeployment(saved.id);
      if (!record || record.teamId !== teamId) return { status: 404 } as const;
      if (record.state !== 'failed' && record.state !== 'uncertain') return operation(record, review);
      if (record.reason === 'pin_changed') return { status: 409, reason: messages.pin_changed } as const;
      const target = await resolve(review, saved.actorId);
      if (typeof target === 'string') return { status: 409, reason: messages[target] } as const;
      const queued = await write(record, { state: 'queued', attempts: record.attempts, reason: undefined });
      if (!queued) return { status: 409, reason: 'Reload the deployment to confirm its current state' } as const;
      kick();
      return operation(queued, review);
    },
    close,
  };
}
