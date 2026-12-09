import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import type { ServiceBindingConsumerCommand } from '../../contracts/src/customer-hosting-commands.ts';
import { sameServiceEnvironment, type ServiceAddress } from '../../contracts/src/service-drafts.ts';
import type { ServiceBindingConsumerResult } from '../../contracts/src/service-binding-peer.ts';
import type { ConsumerBindingAction, ConsumerBindingWork, SpokeServiceRequest } from '../../contracts/src/spoke-service-requests.ts';
import type { StoredWorkspaceReview } from '../../contracts/src/workspace-review.ts';
import { bindingHostingTarget } from './service-binding-target.ts';

type DTO = components['schemas'];
type Plan = DTO['Plan'];
type Target = NonNullable<Awaited<ReturnType<typeof bindingHostingTarget>>>;
export type ServiceBindingReview = { kind: 'service-binding'; bindingId: string; intent: ConsumerBindingAction; plan: Plan;
  selection: Target; approval: string; providerOrigin: string; details: string[] };
type Worker = (command: ServiceBindingConsumerCommand) => Promise<ServiceBindingConsumerResult | undefined>;
export type BindingReviewStore = Pick<Store, 'serviceRequests' | 'getTeamMember' | 'findAppDraft' | 'listAppEnvironments' | 'latestAppDeployment' |
  'readAppDeploymentEvidence' | 'readSpokeAcquisition' | 'readAppBuild' | 'hasAppRemovalFence' | 'findWorkspaceReviewByRequest' |
  'reserveWorkspaceReview' | 'withAppDeploymentExecution' | 'readWorkspaceReview' | 'readTeamDirectory' | 'writeAppDeployment'>;
export const bindingReviewDigest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const conflict = { status: 409, reason: 'This binding or its deployment changed. Review the environment again.' } as const;
const unreachable = { code: 'integration_unverified', message: 'Verify that Shared Identity and its provider spoke are reachable, and that Railway still serves the approved consumer deployment.' } as const;
const actions = { bind: 'bind_service', revoke: 'revoke_service_binding' } as const;

export async function bindingReviewOwner(store: Pick<BindingReviewStore, 'getTeamMember'>, installationId: string, teamId: string, address: ServiceAddress) {
  if (address.installationId !== installationId || address.teamId !== teamId) return 404;
  const membership = await store.getTeamMember(teamId, address.personId);
  if (!membership.ok) return 404;
  return membership.value.role === 'owner' ? 200 : 403;
}

export function serviceBindingChanges(store: BindingReviewStore, installationId: string, teamId: string, siteOrigin: string, issuer: string,
  worker: Worker, now = Date.now, executeSuccessor?: (record: SpokeServiceRequest) => Promise<void>) {
  const records = store.serviceRequests;
  const currentTime = () => new Date(now()).toISOString();
  let pending: Promise<void> | undefined;

  const owner = (address: ServiceAddress) => bindingReviewOwner(store, installationId, teamId, address);

  function fromReview(review: ServiceBindingReview, record: SpokeServiceRequest, action: ServiceBindingConsumerCommand['action']): ServiceBindingConsumerCommand {
    const scope = review.plan.scope;
    return { action, requestId: record.requestId, approvalId: review.approval, installationId, providerApiOrigin: review.providerOrigin,
      operationKey: bindingReviewDigest(['service-binding-execution', review.plan.id, record.id, review.approval, action]),
      callback: review.selection.callback, controlPlaneIssuer: issuer, target: review.selection.target,
      environment: scope.environment as ServiceBindingConsumerCommand['environment'] };
  }

  function operation(review: ServiceBindingReview, work: ConsumerBindingWork): DTO['Operation'] {
    const { plan } = review;
    const verified = work.state === 'succeeded';
    const link = { rel: 'operation', href: new URL('/dashboard/operations/' + plan.id, siteOrigin).href };
    const observedAt = work.observedAt ?? work.startedAt;
    const evidence: DTO['Observation'][] = !verified ? [] : review.intent === 'revoke'
      ? [{ source: 'worker', freshness: 'current', observedAt, result: 'verified', reference: 'Client revoked and credential removed' }]
      : [
        { source: 'worker', freshness: 'current', observedAt, result: 'verified', reference: 'Client registered for the exact callback' },
        { source: 'provider', freshness: 'current', observedAt, result: 'verified', reference: 'Credentials placed on the reviewed web service' },
        { source: 'application', freshness: 'current', observedAt, result: 'verified', reference: 'Issuer discovery and app redirect verified',
          link: { rel: 'application_sign_in', href: new URL('/login', review.selection.callback).href } },
      ];
    return { id: plan.id, planId: plan.id, action: plan.action, scope: plan.scope, state: work.state, link,
      createdAt: work.startedAt, ...(work.observedAt ? { updatedAt: work.observedAt } : {}), retryable: work.state === 'uncertain',
      before: review.selection.pin, ...(verified ? { observed: review.selection.pin } : {}),
      blockers: work.state === 'uncertain' ? [unreachable] : [], evidence };
  }

  async function current(review: ServiceBindingReview, address: ServiceAddress, record: SpokeServiceRequest) {
    if (record.direction !== 'outgoing' || !sameServiceEnvironment(address, record.scope) || record.decision?.choice !== 'approve' ||
        review.approval !== record.decision.messageId || review.providerOrigin !== record.decision.providerApiOrigin ||
        review.selection.callback !== record.bindingCallback || await owner(address) !== 200) return false;
    const selected = await bindingHostingTarget(store, address);
    if (isDeepStrictEqual(review.selection, selected)) return true;
    if (!selected || selected.revision !== review.selection.revision + 1 ||
        !isDeepStrictEqual(review.selection, { ...selected, revision: review.selection.revision })) return false;
    const latest = await store.latestAppDeployment(address);
    return latest?.id === selected.deploymentId && latest.revision === selected.revision && latest.bindingOperationId === review.plan.id;
  }

  async function recordDeployment(review: ServiceBindingReview, address: ServiceAddress, providerDeploymentId: string) {
    const { selection, plan } = review;
    const latest = await store.latestAppDeployment(address);
    if (!latest || latest.id !== selection.deploymentId || latest.state !== 'succeeded') return false;
    const service = latest.observed?.find((row) => row.service === (selection.target.service ?? 'web'));
    if (service?.digest !== selection.digest) return false;
    if (latest.bindingOperationId === plan.id) return latest.revision === selection.revision + 1 && service.deploymentId === providerDeploymentId;
    if (latest.revision !== selection.revision || service.deploymentId === providerDeploymentId) return false;
    return Boolean(await store.writeAppDeployment({ ...latest, revision: latest.revision + 1, updatedAt: currentTime(), bindingOperationId: plan.id,
      observed: latest.observed?.map((row) => row.service === service.service ? { ...row, deploymentId: providerDeploymentId } : row) }));
  }

  async function otherConnection(address: ServiceAddress, id: string) {
    const candidates = await records.list({ ...address, direction: 'outgoing' });
    return candidates.some((row) => row.id !== id && row.placement !== undefined && row.placement !== 'revoked');
  }

  async function execute(record: SpokeServiceRequest) {
    const action = record.consumerWork?.revoke ? 'revoke' : 'bind';
    const work = record.consumerWork?.[action];
    if (work?.state !== 'queued') return;
    const id = { installationId, id: record.id };
    await store.withAppDeploymentExecution(record.scope.appId, async () => {
      const known = await records.get(id);
      if (!known || (known.consumerWork?.revoke ?? known.consumerWork?.bind)?.state !== 'queued' ||
          known.consumerWork?.[action]?.planId !== work.planId) return;
      const saved = await store.readWorkspaceReview(work.planId, work.actorId);
      const review = saved?.document as ServiceBindingReview | undefined;
      const address = { ...record.scope, personId: work.actorId };
      let verified = false;
      if (saved?.approvalId === work.approvalId && review?.kind === 'service-binding' && review.intent === action &&
          await current(review, address, known)) {
        const result = await worker(fromReview(review, known, action === 'bind' ? 'place' : 'revoke')).catch(() => undefined);
        if (result?.state === (action === 'bind' ? 'placed' : 'revoked') && result.deploymentId) {
          verified = await recordDeployment(review, address, result.deploymentId);
        }
      }
      await records.update(id, undefined, (row) => {
        const latest = row.consumerWork?.[action];
        if (latest?.planId !== work.planId || latest.state !== 'queued') return row;
        return { ...row, ...(verified ? { placement: action === 'bind' ? 'placed' : 'revoked' } as const : {}),
          consumerWork: { ...row.consumerWork, [action]: { ...latest, state: verified ? 'succeeded' : 'uncertain', observedAt: currentTime() } } };
      });
    });
  }

  function tick() {
    pending ??= (async () => {
      const queued = await records.pendingBindings(installationId, 16);
      const settled = await Promise.allSettled(queued.map((row) =>
        (row.successorWork?.state === 'queued' || row.successorCutover?.state === 'queued') && executeSuccessor ? executeSuccessor(row) : execute(row)));
      const failure = settled.find((result) => result.status === 'rejected');
      if (failure) throw failure.reason;
    })().finally(() => { pending = undefined; });
    return pending;
  }

  return {
    async plan(address: ServiceAddress, input: DTO['BindingPlan'], key: string) {
      const allowed = await owner(address);
      if (allowed !== 200) return { status: allowed } as const;
      if (input.action !== 'bind' && input.action !== 'revoke') {
        return { status: 422, reason: 'Review a running identity connection or its revocation from Dependencies.' } as const;
      }
      const requestKey = bindingReviewDigest(['binding-review', key]);
      const intent = input.action;
      const prior = await store.findWorkspaceReviewByRequest(teamId, address.personId, requestKey);
      const intentDigest = bindingReviewDigest([address, input.action, input.serviceId, input.bindingId]);
      const reply = (plan: Plan) => ({ status: 201, body: plan, location: plan.review!.href } as const);
      if (prior) return prior.intentDigest === intentDigest ? reply((prior.document as ServiceBindingReview).plan) : conflict;
      const scope = { installationId, teamId, appId: address.appId, environment: address.environment };
      const candidates = await records.list({ ...scope, direction: 'outgoing', ...(input.serviceId ? { serviceId: input.serviceId } : {}) });
      const matches = candidates.filter((row) => row.decision?.choice === 'approve' && (input.bindingId === undefined || input.bindingId === row.id));
      if (!matches.length) return { status: 404 } as const;
      if (matches.length > 1) return { status: 409, reason: 'Select the exact approved access request on Dependencies.' } as const;
      const record = matches[0]!;
      if (record.successorWork) return { status: 409, reason: 'There is a replacement under review. Resume the replacement from Dependencies.' } as const;
      const selected = await bindingHostingTarget(store, address);
      const approval = record.decision?.messageId;
      const providerOrigin = record.decision?.providerApiOrigin;
      if (!selected || !approval || !providerOrigin || selected.callback !== record.bindingCallback ||
          (scope.environment !== 'production' && scope.environment !== 'staging')) {
        return { status: 422, reason: 'Verify the pinned web deployment and request access for its current application callback.' } as const;
      }
      if (intent === 'revoke' && !record.consumerWork?.bind || intent === 'bind' &&
          (record.consumerWork?.revoke || await otherConnection(address, record.id))) return conflict;
      const work = record.consumerWork?.[intent];
      if (work) {
        const existing = await store.readWorkspaceReview(work.planId, address.personId);
        return existing ? reply((existing.document as ServiceBindingReview).plan) : conflict;
      }
      const org = (await store.readTeamDirectory(address.personId)).find(({ team }) => team.id === teamId);
      if (!org) return { status: 404 } as const;
      const id = randomUUID();
      const deps = '/dashboard/teams/' + encodeURIComponent(org.team.name) + '/apps/' + encodeURIComponent(selected.slug) +
        '/environments/' + encodeURIComponent(scope.environment) + '/dependencies?binding=' + encodeURIComponent(record.id);
      const expiresAt = new Date(now() + 30 * 60_000).toISOString();
      const details = ['Contract · OpenID Connect · ' + record.contractVersion, 'Application callback · ' + selected.callback,
        intent === 'bind' ? 'Place identity inputs in this environment.' : 'Disable the client and remove its identity inputs.'];
      const plan: Plan = { id, scope, action: actions[intent], approval: 'human', expiresAt, expected: selected.pin, proposed: selected.pin,
        changes: details.map((text) => text.slice(0, 500)), blockers: [],
        services: [{ service: 'web', kind: 'web', change: 'update', public: true, imageDigest: selected.digest }],
        evidence: [{ source: 'platfolio', freshness: 'current', observedAt: currentTime(), result: 'verified',
          link: { rel: 'dependencies', href: new URL(deps, siteOrigin).href } }],
        digest: 'sha256:' + bindingReviewDigest([id, selected, record.id, approval, providerOrigin, intent, expiresAt]),
        review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href } };
      const review: ServiceBindingReview = { kind: 'service-binding', bindingId: record.id, intent, plan, selection: selected, approval, providerOrigin, details };
      if (intent === 'bind') {
        const check = await worker(fromReview(review, record, 'check')).catch(() => undefined);
        if (check?.state === 'unconfigured') plan.blockers.push({ code: 'integration_unverified',
          message: 'Ask the provider owner to verify the application realm before you connect.' });
        else if (!check || check.state === 'revoked') plan.blockers.push(unreachable);
      }
      plan.digest = 'sha256:' + bindingReviewDigest([plan.digest, plan.blockers]);
      const saved = await store.reserveWorkspaceReview({ id, actorId: address.personId, teamId, requestKey, intentDigest, expiresAt,
        digest: plan.digest, document: review });
      return saved ? reply((saved.document as ServiceBindingReview).plan) : conflict;
    },
    async apply(review: ServiceBindingReview, saved: StoredWorkspaceReview, approvalId: string, retry = false) {
      const { plan, intent } = review;
      const { scope } = plan;
      if (scope.installationId !== installationId || scope.teamId !== teamId || !scope.appId || !scope.environment || saved.approvalId !== approvalId) return { status: 404 } as const;
      const target = { installationId, teamId, appId: scope.appId, environment: scope.environment, personId: saved.actorId };
      const allowed = await owner(target);
      if (allowed !== 200) return { status: allowed } as const;
      const lookup = { installationId, id: review.bindingId };
      const found = await records.get(lookup);
      if (!found || !sameServiceEnvironment(target, found.scope)) return { status: 404 } as const;
      const old = found.consumerWork?.[intent];
      const respond = (work: ConsumerBindingWork) => {
        const body = operation(review, work);
        return { status: 202, body, location: body.link.href } as const;
      };
      if (old && old.planId !== plan.id) return conflict;
      if (old && (!retry || old.state === 'succeeded')) return respond(old);
      if (retry && !old || !old && Date.parse(saved.expiresAt) <= now() || plan.blockers.length || !await current(review, target, found)) return conflict;
      const updated = await store.withAppDeploymentExecution(target.appId, async () => {
        if (await otherConnection(target, review.bindingId) || !await current(review, target, found)) return;
        return records.update(lookup, saved.actorId, (row) => {
          if (!sameServiceEnvironment(row.scope, target) || row.direction !== 'outgoing' || row.decision?.messageId !== review.approval ||
              row.successorWork || intent === 'bind' && row.consumerWork?.revoke || intent === 'revoke' && row.consumerWork?.bind?.state === 'queued') return;
          const existing = row.consumerWork?.[intent];
          if (existing?.planId && existing.planId !== plan.id) return;
          if (existing && (!retry || existing.state !== 'uncertain')) return row;
          const work: ConsumerBindingWork = { planId: plan.id, actorId: saved.actorId, approvalId, state: 'queued',
            startedAt: existing?.startedAt ?? currentTime() };
          return { ...row, placement: intent === 'bind' ? 'placing' : 'revoking', consumerWork: { ...row.consumerWork, [intent]: work } };
        });
      });
      const work = (updated ?? await records.get(lookup))?.consumerWork?.[intent];
      if (work?.planId !== plan.id) return conflict;
      void tick().catch(() => undefined);
      return respond(work);
    },
    async operation(review: ServiceBindingReview, saved: StoredWorkspaceReview) {
      const record = await records.get({ installationId, id: review.bindingId });
      const work = record?.consumerWork?.[review.intent];
      if (!record || !work || work.planId !== saved.id || work.actorId !== saved.actorId ||
          await owner({ ...record.scope, personId: saved.actorId }) !== 200) return;
      const body = operation(review, work);
      return { status: 202, body, location: body.link.href } as const;
    },
    tick,
    async close() { await pending?.catch(() => undefined); },
  };
}
