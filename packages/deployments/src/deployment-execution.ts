import { physicalServiceName, type ApplyResult, type HostingTarget, type InfraPlan, type StateSnapshot, type Store } from '@platfolio/contracts';
import type { components } from '@platfolio/api-contract/product-types';
import type { AppDeploymentAddress, AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import type { StoredWorkspaceReview } from '../../contracts/src/workspace-review.ts';
import { acquiredDeployment } from './acquired-release.ts';
import type { DeploymentReview, ReadConnection } from './deployment-reviews.ts';
import { operationQueue } from './operation-queue.ts';
import { appSourcePin } from './app-drafts.ts';
import { verifiedBuildPin } from './verified-build.ts';

type Operation = components['schemas']['Operation'];
type Record = AppDeploymentRecord;
type Result = Pick<Record, 'state' | 'reason' | 'observed' | 'attempts'>;
type DeploymentStore = Pick<Store, 'reserveAppDeployment' | 'readAppDeployment' | 'readAppDeploymentEvidence' | 'pendingAppDeployments' |
  'writeAppDeployment' | 'withAppDeploymentExecution' | 'readWorkspaceReview' | 'findAppDraft' |
  'listAppEnvironments' | 'readSpokeAcquisition' | 'readAppBuild' | 'getTeamMember'>;
export type DeploymentWorker = {
  apply(target: HostingTarget, plan: InfraPlan): Promise<ApplyResult | undefined>;
  observe(target: HostingTarget): Promise<StateSnapshot | false | undefined>;
};

const messages = {
  settings_changed: 'The source or saved hosting settings changed. Review the current configuration before applying.',
  connection_changed: 'Reconnect the reviewed Railway workspace before resuming this deployment.',
  unconfirmed: 'Railway has not confirmed the result. Refresh or retry the saved operation to check provider state.',
  runtime: 'Railway did not confirm every planned service running on its exact image. Check the services and retry.',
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
      id, scope: review.plan.scope, action: 'deploy', state, createdAt, updatedAt, planId: id,
      link: { rel: 'operation', href },
      blockers: reason ? [{ code: reason === 'settings_changed' ? 'precondition_failed'
        : reason === 'connection_changed' ? 'provider_authorization_required' : 'provider_unavailable', message: messages[reason] }] : [],
      evidence: evidence(record),
      retryable: (state === 'failed' || state === 'uncertain') && reason !== 'settings_changed',
      ...(state === 'succeeded' && review.plan.proposed ? { observed: review.plan.proposed } : {}),
    };
    return { status: 202, body, location: href } as const;
  }

  async function resolve(review: DeploymentReview, actorId: string): Promise<HostingTarget | 'settings_changed' | 'connection_changed'> {
    const { scope, targetConnection, blockers } = review.plan;
    const plan = review.providerPlan;
    if (scope.teamId !== teamId || !scope.appId || !scope.environment || blockers.length || !plan ||
      plan.teamId !== teamId || plan.instanceId !== scope.appId || plan.provider !== 'railway' ||
      plan.environments.length !== 1 || plan.environments[0]?.name !== scope.environment) return 'settings_changed';
    const owner = await store.getTeamMember(teamId, actorId);
    if (!owner.ok || owner.value.role !== 'owner') return 'settings_changed';
    const app = await store.findAppDraft(teamId, { id: scope.appId });
    const settings = (await store.listAppEnvironments(teamId, scope.appId)).find(({ name }) => name === scope.environment);
    if (!app || settings?.revision !== review.mappingRevision) return 'settings_changed';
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
    if (app.acquisition) {
      const acquired = await store.readSpokeAcquisition(teamId, app.acquisition.receiptId);
      const receipt = acquired && acquiredDeployment(acquired);
      if (!acquired || receipt?.source.digest !== review.plan.proposed?.digest ||
        receipt?.source.recipeDigest !== app.acquisition.recipeDigest ||
        receipt?.source.releaseId !== review.plan.proposed?.releaseId) return 'settings_changed';
      const { platformId, version, descriptorDigest, images } = acquired.acquisition.release;
      target.artifact = { selection: { platformId, version, descriptorDigest }, images, receiptId: acquired.receipt.id };
    }
    return target;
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
    const target = await resolve(review, current.actorId);
    if (typeof target === 'string') {
      await write(current, { state: target === 'settings_changed' && !current.attempts ? 'cancelled' : 'failed',
        attempts: current.attempts, reason: target });
      return;
    }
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
    const plan = review.providerPlan!;
    const result = await worker.apply(target, plan);
    const accepted = result?.verified && !result.failures.length && result.instanceId === target.id && result.planHash === plan.planHash;
    const snapshot = accepted ? await worker.observe(target) : undefined;
    const observed = snapshot ? serviceEvidence(plan, snapshot) : undefined;
    const refused = result && (!accepted || snapshot);
    await write(applying, observed ? { state: 'succeeded', attempts: applying.attempts, observed }
      : { state: refused ? 'failed' : 'uncertain', attempts: applying.attempts, reason: refused ? 'runtime' : 'unconfirmed' });
  }

  const { kick, close } = operationQueue({
    pending: () => store.pendingAppDeployments(teamId),
    run: (entry) => store.withAppDeploymentExecution(entry.appId, () => execute(entry.id)),
    reportFailure: () => console.warn('The spoke could not reconcile a queued deployment.'),
  });

  return {
    async apply(review: DeploymentReview, saved: StoredWorkspaceReview, approvalId: string) {
      if (saved.teamId !== teamId) return { status: 404 } as const;
      const previous = await store.readAppDeployment(saved.id);
      if (previous) return operation(previous, review);
      if (Date.parse(saved.expiresAt) <= Date.now()) return { status: 412, reason: 'Review and approve the current deployment again' } as const;
      if (review.plan.blockers.length) return { status: 422, reason: 'Resolve the deployment blockers' } as const;
      const target = await resolve(review, saved.actorId);
      if (typeof target === 'string') return { status: 412, reason: messages[target] } as const;
      const queued = await store.reserveAppDeployment({ id: saved.id, teamId, actorId: saved.actorId, approvalId,
        appId: target.id, environment: review.plan.scope.environment!, createdAt: now(), mappingRevision: review.mappingRevision });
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
