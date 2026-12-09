import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { components } from '@platfolio/api-contract/product-types';
import type { ServiceBindingSuccessorCommand } from '../../contracts/src/customer-hosting-commands.ts';
import { sameServiceEnvironment, type ServiceAddress } from '../../contracts/src/service-drafts.ts';
import type { ServiceBindingSuccessorResult } from '../../contracts/src/service-binding-peer.ts';
import type { ConsumerSuccessorWork, SpokeServiceRequest } from '../../contracts/src/spoke-service-requests.ts';
import type { StoredWorkspaceReview } from '../../contracts/src/workspace-review.ts';
import { bindingReviewDigest, bindingReviewOwner, type BindingReviewStore } from './service-binding-changes.ts';
import { bindingHostingTarget, currentBindingDeployment, recordBindingDeployment, type BindingHostingSelection } from './service-binding-target.ts';

type DTO = components['schemas'];
type Peer = ServiceBindingSuccessorCommand['previous'];
export type ServiceReplacementReview = { kind: 'service-binding'; intent: 'replace'; plan: DTO['Plan'];
  bindingId: string; successorId: string; previous: Peer; successor: Peer; selection: BindingHostingSelection; preparationPlanId?: string };
type Worker = (command: ServiceBindingSuccessorCommand) => Promise<ServiceBindingSuccessorResult | undefined>;
const conflict = { status: 409, reason: 'The binding, its replacement, or the deployed app changed. Review Dependencies again.' } as const;
const transportIssue = 'Check that Railway and the approved identity provider are reachable, then retry.';
const proofIssue = { account_mismatch: 'Sign in using the same linked app account on both providers.',
  role_mismatch: 'Grant the expected app role on the successor, then test sign-in again.' } as const;

function coordinates(row: SpokeServiceRequest): Peer | undefined {
  const { decision, requestId } = row;
  if (decision?.choice === 'approve' && decision.providerApiOrigin) {
    return { requestId, approvalId: decision.messageId, providerApiOrigin: decision.providerApiOrigin };
  }
}

export function serviceBindingReplacements(store: BindingReviewStore, installationId: string, teamId: string, siteOrigin: string,
  issuer: string, worker: Worker, serviceName: (personId: string, serviceId: string) => Promise<string | undefined>, now = Date.now) {
  const records = store.serviceRequests;
  const currentTime = () => new Date(now()).toISOString();
  const expired = (work: ConsumerSuccessorWork) => Boolean(work.proof && Date.parse(work.proof.expiresAt) <= now());
  const verifiedPreparation = (row: SpokeServiceRequest) => row.successorWork?.state === 'succeeded' && row.successorWork.proof?.state === 'verified' &&
    !expired(row.successorWork) ? row.successorWork : undefined;
  const workSlot = ({ preparationPlanId }: ServiceReplacementReview) => preparationPlanId ? 'successorCutover' : 'successorWork';
  const canRestore = (work: ConsumerSuccessorWork) => (work.state === 'queued' || work.state === 'uncertain') && !work.restoring &&
    work.proof?.state !== 'verified' && work.proof?.state !== 'irreversible' && work.proof?.state !== 'retired';

  const owner = (address: ServiceAddress) => bindingReviewOwner(store, installationId, teamId, address);

  async function current(review: ServiceReplacementReview, address: ServiceAddress, active: SpokeServiceRequest) {
    if (await owner(address) !== 200 || active.direction !== 'outgoing' || !sameServiceEnvironment(active.scope, address) ||
        active.placement !== 'placed' || active.consumerWork?.revoke ||
        !isDeepStrictEqual(coordinates(active), review.previous)) return false;
    const successor = await records.get({ installationId, id: review.successorId });
    return Boolean(successor?.direction === 'outgoing' && !successor.placement && sameServiceEnvironment(successor.scope, address) &&
      successor.bindingCallback === active.bindingCallback && active.bindingCallback === review.selection.callback &&
      isDeepStrictEqual(coordinates(successor), review.successor) &&
      await currentBindingDeployment(store, address, review.selection, review.plan.id));
  }

  function operation(review: ServiceReplacementReview, work: ConsumerSuccessorWork, cutoverWork?: ConsumerSuccessorWork) {
    const { plan, selection } = review;
    const cutover = Boolean(review.preparationPlanId);
    const retired = cutover && work.state === 'succeeded' && work.proof?.state === 'retired';
    const restored = cutover && work.proof?.state === 'restored';
    const proof = expired(work) && !cutover && !cutoverWork ? 'expired' : work.proof?.state;
    const waiting = !work.restoring && work.state === 'queued' && (proof === 'pending' || proof === 'account_mismatch' || proof === 'role_mismatch');
    const verified = retired || proof === 'verified' && (cutover || work.state === 'succeeded');
    const observedAt = work.observedAt ?? work.startedAt;
    const dependencies = plan.evidence?.find(({ link }) => link?.rel === 'dependencies');
    const evidence: DTO['Observation'][] = [];
    if (dependencies?.link) {
      const href = new URL(dependencies.link.href);
      if (retired || cutoverWork?.proof?.state === 'retired') href.searchParams.set('binding', review.successorId);
      evidence.push({ ...dependencies, link: { ...dependencies.link, href: href.href } });
    }
    const cutoverTarget = plan.evidence?.find(({ link }) => link?.rel === 'review_cutover');
    if (cutoverTarget && verified && !cutover && !cutoverWork) evidence.push(cutoverTarget);
    if (cutoverWork) evidence.push({ source: 'platfolio', freshness: 'current',
      link: { rel: 'successor_cutover', href: new URL('/dashboard/operations/' + cutoverWork.planId, siteOrigin).href } });
    const observation = { freshness: cutoverWork ? 'stale' : 'current', observedAt } as const;
    if (work.proof && (waiting || verified)) {
      evidence.push({ ...observation, source: 'worker', result: 'verified', link: { rel: 'application_callback', href: selection.callback } });
      evidence.push({ ...observation, source: 'application', result: verified ? 'verified' : waiting && proof !== 'pending' ? 'failed' : 'pending',
        reference: verified ? 'verified' : proof ?? 'pending', ...(waiting ? { link: { rel: 'test_successor', href: new URL('/auth/verify-successor', selection.callback).href } } : {}) });
    }
    if (retired) evidence.push({ ...observation, source: 'provider', result: 'verified', reference: 'Previous client revoked and its Vault copy removed' });
    if (restored) evidence.push({ ...observation, source: 'worker', result: 'verified', reference: 'Previous sign-in restored on the reviewed release' });
    if (work.restoring && !restored) evidence.push({ ...observation, source: 'worker', result: 'pending', reference: 'Restoring the previous client' });
    if (cutover && !work.restoring && (waiting || verified)) evidence.push({ ...observation, source: 'worker', result: 'verified', reference: 'Active sign-in switched to the successor' });
    const body: DTO['Operation'] = { id: plan.id, planId: plan.id, action: plan.action, scope: plan.scope,
      state: restored ? 'cancelled' : proof === 'expired' && !cutover ? 'failed' : work.state === 'queued' && waiting ? 'verifying' : work.state,
      createdAt: work.startedAt, updatedAt: observedAt, before: selection.pin, ...(verified || restored ? { observed: selection.pin } : {}),
      link: { rel: 'operation', href: new URL('/dashboard/operations/' + plan.id, siteOrigin).href },
      ...(cutover ? { cancellable: canRestore(work) } : {}),
      retryable: (cutover || proof !== 'expired') && work.state === 'uncertain', evidence, blockers: [],
    };
    const message = restored ? undefined : proof === 'irreversible' ? 'Revocation of the previous client has started. Retry the switch to verify the result.'
      : work.restoring ? work.state === 'uncertain' ? 'The previous sign-in could not be confirmed. Check the deployment and provider, then retry restoration.' : undefined
      : proof === 'expired' ? cutover ? 'This sign-in check expired. Retry verification before the previous client can be revoked.'
      : 'This sign-in test expired. Open Dependencies to review a fresh attempt.'
      : work.state === 'uncertain' ? transportIssue : proof === 'account_mismatch' || proof === 'role_mismatch' ? proofIssue[proof] : undefined;
    if (message) body.blockers.push({ code: 'integration_unverified', message });
    return { status: 202, body, location: body.link.href } as const;
  }

  return {
    async plan(address: ServiceAddress, input: DTO['BindingPlan'], key: string) {
      const allowed = await owner(address);
      if (allowed !== 200) return { status: allowed } as const;
      if (!input.bindingId || !input.replacementServiceId) return { status: 422 } as const;
      const { appId, environment, personId } = address;
      const requestKey = bindingReviewDigest(['service-replacement-review', key]);
      const intentDigest = bindingReviewDigest([address, input.bindingId, input.replacementServiceId]);
      const respond = (plan: DTO['Plan']) => ({ status: 201, body: plan, location: plan.review!.href } as const);
      const prior = await store.findWorkspaceReviewByRequest(teamId, personId, requestKey);
      if (prior) return prior.intentDigest === intentDigest ? respond((prior.document as ServiceReplacementReview).plan) : conflict;
      const [active, candidates, selected, directory] = await Promise.all([
        records.get({ installationId, id: input.bindingId }),
        records.list({ installationId, teamId, appId, environment, direction: 'outgoing', serviceId: input.replacementServiceId }),
        bindingHostingTarget(store, address), store.readTeamDirectory(personId),
      ]);
      if (!active || active.direction !== 'outgoing' || !sameServiceEnvironment(active.scope, address)) return { status: 404 } as const;
      const matches = candidates.filter((candidate) => candidate.id !== active.id && coordinates(candidate) && !candidate.placement);
      if (matches.length !== 1) return { status: 409,
        reason: 'Obtain one approved access request for the replacement service in this environment before reviewing it.' } as const;
      const successor = matches[0]!;
      const previous = coordinates(active);
      const next = coordinates(successor)!;
      if (!previous || active.placement !== 'placed' || active.consumerWork?.revoke ||
          active.successorWork && active.successorWork.successorId !== successor.id) return conflict;
      const recovered = active.successorCutover?.proof?.state === 'restored';
      const preparation = recovered ? undefined : verifiedPreparation(active);
      const existing = recovered ? undefined : active.successorCutover ?? (!preparation && active.successorWork && !expired(active.successorWork) ? active.successorWork : undefined);
      if (existing) {
        const ongoing = await store.readWorkspaceReview(existing.planId, personId);
        return ongoing ? respond((ongoing.document as ServiceReplacementReview).plan) : conflict;
      }
      const team = directory.find((entry) => entry.team.id === teamId);
      if (!team || !selected || environment !== 'production' && environment !== 'staging') return conflict;
      const id = randomUUID();
      const scope = { installationId, teamId, appId, environment };
      const expiresAt = new Date(now() + 30 * 60_000).toISOString();
      const deps = new URL('/dashboard/teams/' + encodeURIComponent(team.team.name) + '/apps/' + encodeURIComponent(selected.slug) +
        '/environments/' + environment + '/dependencies', siteOrigin);
      deps.searchParams.set('binding', active.id);
      const switchLink = new URL(deps);
      switchLink.searchParams.set('replacement', successor.serviceId);
      const [activeName, successorName] = await Promise.all([active, successor].map((record) =>
        serviceName(personId, record.serviceId).catch(() => undefined)));
      const blockers: DTO['Issue'][] = [];
      if (!selected.supportsSuccessor) blockers.push({ code: 'integration_unverified',
        message: 'Deploy an app release that supports successor sign-in and maps an existing account and role before continuing.' });
      if (active.bindingCallback !== selected.callback || successor.bindingCallback !== selected.callback) blockers.push({ code: 'integration_unverified',
        message: 'Request access for the exact callback on this deployed environment.' });
      const changes = ['Current service · ' + (activeName ?? 'Current identity service') + ' · ' + active.contractVersion,
        'Successor · ' + (successorName ?? 'Approved replacement service') + ' · ' + successor.contractVersion,
        'Application callback · ' + selected.callback, preparation ? 'Switch sign-in, verify the active app account and role, then revoke the previous client.'
          : 'Verify the successor before switching the active sign-in binding.'];
      const plan: DTO['Plan'] = { id, scope, action: preparation ? 'switch_service_successor' : 'verify_service_successor', approval: 'human', expiresAt,
        expected: selected.pin, proposed: selected.pin, blockers, changes: changes.map((line) => line.slice(0, 500)),
        services: [{ service: 'web', kind: 'web', change: 'update', public: true, imageDigest: selected.digest }],
        evidence: [{ source: 'platfolio', freshness: 'current', observedAt: currentTime(), result: 'verified',
          link: { rel: 'dependencies', href: deps.href } }, ...(!preparation ? [{ source: 'platfolio' as const, freshness: 'current' as const,
          link: { rel: 'review_cutover', href: switchLink.href } }] : [])],
        digest: 'sha256:' + bindingReviewDigest([id, selected, active.id, previous, successor.id, next, preparation?.planId, preparation?.proof, expiresAt, blockers, changes]),
        review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href } };
      const review: ServiceReplacementReview = { kind: 'service-binding', intent: 'replace', bindingId: active.id, successorId: successor.id,
        previous, successor: next, selection: selected, plan, ...(preparation ? { preparationPlanId: preparation.planId } : {}) };
      const saved = await store.reserveWorkspaceReview({ id, actorId: personId, teamId, requestKey, intentDigest,
        expiresAt, digest: plan.digest, document: review });
      return saved ? respond((saved.document as ServiceReplacementReview).plan) : conflict;
    },

    async apply(review: ServiceReplacementReview, saved: StoredWorkspaceReview, approvalId: string, retry = false) {
      const { scope } = review.plan;
      if (!scope.teamId || !scope.appId || !scope.environment || saved.approvalId !== approvalId) return { status: 404 } as const;
      const address = { installationId: scope.installationId, teamId: scope.teamId, appId: scope.appId,
        environment: scope.environment, personId: saved.actorId };
      const allowed = await owner(address);
      if (allowed !== 200) return { status: allowed } as const;
      const lookup = { installationId, id: review.bindingId };
      const slot = workSlot(review);
      const work = await store.withAppDeploymentExecution(address.appId, async () => {
        const active = await records.get(lookup);
        if (!active) return;
        if (slot === 'successorCutover' && active.cancelledCutovers?.[saved.id]) return active.cancelledCutovers[saved.id];
        const old = active[slot];
        const recovered = slot === 'successorWork' && active.successorCutover?.proof?.state === 'restored';
        if (old?.planId === saved.id && (!retry || old.state !== 'uncertain' || !review.preparationPlanId && expired(old))) return old;
        if ((retry && old?.planId !== saved.id) || (old?.planId !== saved.id && Date.parse(saved.expiresAt) <= now()) ||
            (old && (old.successorId !== review.successorId || old.planId !== saved.id && !recovered && (slot === 'successorCutover' || !expired(old)))) ||
            (slot === 'successorWork' && active.successorCutover && !recovered) ||
            (review.preparationPlanId && !old && verifiedPreparation(active)?.planId !== review.preparationPlanId) ||
            review.plan.blockers.length || !await current(review, address, active)) return;
        const latest = old?.planId === saved.id ? old : undefined;
        const queued: ConsumerSuccessorWork = { ...latest, successorId: review.successorId, planId: saved.id,
          approvalId, actorId: saved.actorId, state: 'queued', startedAt: latest?.startedAt ?? currentTime() };
        return (await records.update(lookup, saved.actorId, (row) => {
          if (!recovered || row.successorCutover?.proof?.state !== 'restored') return { ...row, [slot]: queued };
          const { successorCutover, ...rest } = row;
          return { ...rest, successorWork: queued, cancelledCutovers: { ...rest.cancelledCutovers, [successorCutover.planId]: successorCutover } };
        }))?.[slot];
      });
      if (work?.planId !== saved.id) return conflict;
      const cutover = slot === 'successorWork' ? (await records.get(lookup))?.successorCutover : undefined;
      return operation(review, work, cutover);
    },

    async cancel(review: ServiceReplacementReview, saved: StoredWorkspaceReview) {
      const { scope } = review.plan;
      if (!review.preparationPlanId || !scope.teamId || !scope.appId || !scope.environment || !saved.approvalId) return { status: 404 } as const;
      const address = { ...scope, teamId: scope.teamId, appId: scope.appId, environment: scope.environment, personId: saved.actorId };
      const allowed = await owner(address);
      if (allowed !== 200) return { status: allowed } as const;
      const lookup = { installationId, id: review.bindingId };
      const stopped = await store.withAppDeploymentExecution(address.appId, async () => {
        const row = await records.get(lookup);
        if (!row) return;
        const work = row.successorCutover?.planId === saved.id ? row.successorCutover : row.cancelledCutovers?.[saved.id];
        if (work?.planId !== saved.id || work.approvalId !== saved.approvalId) return;
        if (work.proof?.state === 'restored' || work.restoring) return work;
        if (!canRestore(work) || !await current(review, address, row)) return;
        return (await records.update(lookup, saved.actorId, (known) => ({ ...known,
          successorCutover: { ...work, restoring: true, state: 'queued', observedAt: currentTime() } })))?.successorCutover;
      });
      return stopped ? operation(review, stopped) : { status: 409, code: 'operation_not_cancellable',
        reason: 'The deployment changed or revocation has started. Reopen the switch operation to check its status.' } as const;
    },

    async execute(row: SpokeServiceRequest) {
      const slot = row.successorCutover?.state === 'queued' ? 'successorCutover' : 'successorWork';
      if (row[slot]?.state !== 'queued') return;
      const lookup = { installationId, id: row.id };
      await store.withAppDeploymentExecution(row.scope.appId, async () => {
        const active = await records.get(lookup);
        const work = active?.[slot];
        if (!active || work?.state !== 'queued' || work.planId !== row[slot]?.planId) return;
        const saved = await store.readWorkspaceReview(work.planId, work.actorId);
        const review = saved?.document as ServiceReplacementReview | undefined;
        const address = { ...active.scope, personId: work.actorId };
        let proof: ServiceBindingSuccessorResult | undefined;
        if (saved?.approvalId === work.approvalId && review?.kind === 'service-binding' && review.intent === 'replace' &&
            review.bindingId === active.id && review.successorId === work.successorId &&
            workSlot(review) === slot && (!review.preparationPlanId || review.preparationPlanId === active.successorWork?.planId) &&
            await current(review, address, active)) {
          const { target, callback, deploymentId } = review.selection;
          const phase = review.preparationPlanId ? { mode: work.restoring ? 'restore'
            : work.proof?.state === 'verified' || work.proof?.state === 'irreversible' ? 'retire' : 'activate', preparationPlanId: review.preparationPlanId } as const
            : { mode: work.proof ? 'observe' : 'stage' } as const;
          proof = await worker({ ...review.successor, previous: review.previous, ...phase,
            planId: work.planId, deploymentId, installationId, target, callback, controlPlaneIssuer: issuer,
            environment: active.scope.environment as ServiceBindingSuccessorCommand['environment'],
            operationKey: bindingReviewDigest(['service-successor-execution', review.previous, review.successor]) }).catch(() => undefined);
        }
        if (proof && (work.restoring
          ? proof.state !== 'restored' && proof.state !== 'irreversible'
          : proof.state === 'restored' || proof.state === 'irreversible')) proof = undefined;
        if (proof?.state === 'retired' || proof?.state === 'restored') {
          const verified = slot === 'successorCutover' && review && proof.deploymentId &&
            await recordBindingDeployment(store, address, review.selection, work.planId, proof.deploymentId, currentTime());
          if (!verified) proof = undefined;
          else if (proof.state === 'retired') {
            if (await records.completeCutover({ ...lookup, successorId: work.successorId, planId: work.planId, proof, observedAt: currentTime() })) return;
            proof = undefined;
          }
        }
        const state = !proof || proof.state === 'expired' || proof.state === 'irreversible' ? 'uncertain'
          : proof.state === 'restored' || proof.state === 'verified' && slot === 'successorWork' ? 'succeeded' : 'queued';
        await records.update(lookup, undefined, (known) => known[slot]?.planId !== work.planId ? known : {
          ...known, [slot]: { ...work, state, observedAt: currentTime(), ...(proof ? { proof } : {}),
            ...(proof?.state === 'irreversible' ? { restoring: false } : {}) },
        });
      });
    },

    async operation(review: ServiceReplacementReview, saved: StoredWorkspaceReview) {
      const row = await records.get({ installationId, id: review.bindingId });
      const known = row?.[workSlot(review)];
      const work = known?.planId === saved.id ? known : row?.cancelledCutovers?.[saved.id];
      if (row && work?.planId === saved.id && work.actorId === saved.actorId &&
          await owner({ ...row.scope, personId: saved.actorId }) === 200) return operation(review, work, review.preparationPlanId ? undefined : row.successorCutover);
    },
  };
}
