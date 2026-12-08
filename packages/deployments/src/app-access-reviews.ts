import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import { AppAccessGrantErrorSchema, AppAccessGrantInspectionSchema, type AppAccessExecution,
  type AppAccessGrantIntent } from '../../contracts/src/app-access-authority.ts';
import type { StoredWorkspaceReview } from '../../contracts/src/workspace-review.ts';
import type { appAccessTarget, AppAccessPlacement } from './app-access-target.ts';

type Plan = components['schemas']['Plan'];
type Operation = components['schemas']['Operation'];
type Failed = Extract<AppAccessExecution, { state: 'blocked' }>;
export type AppAccessRevocationReview = {
  kind: 'app-access-revocation';
  grantId: string;
  revision: string;
  placementHash: string;
  hostingDeploymentId: string;
  plan: Plan;
};
type Authorize = ReturnType<typeof appAccessTarget>;
type Call = (placement: AppAccessPlacement, intent: AppAccessGrantIntent, expectedHostingDeploymentId?: string) => Promise<unknown>;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const blockedReasons = {
  approval_expired: 'The approval expired before the app confirmed a change. Review the current app access again.',
  deployment_changed: 'The deployment or sign-in connection changed. Open App access and review the current deployment.',
  grant_changed: 'The app grant changed after review. Open App access and review the current grant.',
};
const verificationPending = 'The app has not confirmed removal. Retry the verification to check the grant.';
const stale = { status: 409, reason: 'Review the current app grant and deployment before approving removal.' } as const;

type ReviewStore = Pick<Store, 'findWorkspaceReviewByRequest' | 'reserveWorkspaceReview' | 'readWorkspaceReview' |
  'recordAppAccessExecution' | 'withAppDeploymentExecution'>;

export function appAccessReviews(store: ReviewStore, installationId: string, siteOrigin: string, authorize: Authorize, call: Call, now = Date.now) {
  const link = (rel: string, path: string) => ({ rel, href: new URL(path, siteOrigin).href });
  const time = () => new Date(now()).toISOString();

  function operation(review: AppAccessRevocationReview, execution: AppAccessExecution) {
    const { id, scope, action } = review.plan;
    const verified = execution.state === 'verified';
    const uncertain = execution.state === 'started';
    const location = link('operation', '/dashboard/operations/' + id);
    const body: Operation = { id, planId: id, scope, action, link: location,
      state: verified ? 'succeeded' : uncertain ? 'uncertain' : 'failed',
      createdAt: execution.startedAt, ...(!uncertain ? { updatedAt: execution.observedAt } : {}), retryable: uncertain,
      evidence: verified ? [{ source: 'application', freshness: 'current', result: 'verified', observedAt: execution.observedAt,
        reference: 'Signed application readback confirmed revocation of the reviewed grant' }] : [],
      blockers: verified ? [] : [{ code: uncertain ? 'integration_unverified' : 'precondition_failed',
        message: uncertain ? verificationPending : blockedReasons[execution.reason] }],
    };
    return { status: 202, body, location: location.href } as const;
  }

  function belongs(review: AppAccessRevocationReview, saved: StoredWorkspaceReview) {
    return review.plan.scope.installationId === installationId && review.plan.scope.teamId === saved.teamId && review.plan.id === saved.id;
  }
  const observe = (placement: AppAccessPlacement, id: string) => call(placement, { action: 'inspect_grant', id });

  return {
    async preview(personId: string, path: Record<string, unknown>, grantId: string, key: string) {
      if (!z.uuid().safeParse(grantId).success) return { status: 404 } as const;
      const access = await authorize(personId, path);
      if (access.status !== undefined) return { status: access.status } as const;
      const { placement, scope, current } = access;
      const requestKey = hash(['revoke-app-grant', key]);
      const intentDigest = hash([scope, grantId]);
      const respond = (plan: Plan) => ({ status: 201, body: plan, location: plan.review!.href } as const);
      const previous = await store.findWorkspaceReviewByRequest(scope.teamId, personId, requestKey);
      if (previous) return previous.intentDigest === intentDigest ? respond((previous.document as AppAccessRevocationReview).plan) : stale;
      if (!placement) return stale;
      const result = await observe(placement, grantId);
      if (AppAccessGrantErrorSchema.safeParse(result).data?.error === 'not_found') return { status: 404 } as const;
      const observation = AppAccessGrantInspectionSchema.safeParse(result).data;
      if (!observation || observation.grant.id !== grantId || !await current()) return { status: 503, reason: verificationPending } as const;
      if (observation.grant.status !== 'active' && observation.grant.status !== 'pending') return stale;
      const id = randomUUID();
      const expiresAt = new Date(now() + 15 * 60_000).toISOString();
      const { address, role } = observation.grant;
      const changes = [address, role];
      const binding = { grantId, revision: observation.revision, placementHash: hash(placement), hostingDeploymentId: observation.hostingDeploymentId };
      const plan: Plan = { id, scope, action: 'revoke_app_grant', approval: 'human', expiresAt, blockers: [], changes,
        digest: 'sha256:' + hash([id, intentDigest, binding, expiresAt, changes]), review: link('review', '/dashboard/changes/' + id) };
      const document: AppAccessRevocationReview = { kind: 'app-access-revocation', ...binding, plan };
      const saved = await store.reserveWorkspaceReview({ id, teamId: scope.teamId, actorId: personId, requestKey, intentDigest,
        digest: plan.digest, expiresAt, document });
      return saved ? respond((saved.document as AppAccessRevocationReview).plan) : stale;
    },

    async apply(review: AppAccessRevocationReview, saved: StoredWorkspaceReview, approvalId: string, retry = false) {
      const { id, actorId, expiresAt } = saved;
      const { scope } = review.plan;
      if (!belongs(review, saved) || !scope.appId || saved.approvalId !== approvalId) return { status: 404 } as const;
      return await store.withAppDeploymentExecution(scope.appId, async () => {
        const current = await store.readWorkspaceReview(id, actorId);
        if (!current || current.approvalId !== approvalId) return { status: 404 } as const;
        let execution = current.appAccessExecution;
        if (execution && execution.state !== 'started') return operation(review, execution);
        if (!execution && (retry || Date.parse(expiresAt) <= now())) return stale;
        const access = await authorize(actorId, scope);
        if (access.status !== undefined) return { status: access.status } as const;
        const { placement, current: stillCurrent } = access;
        if (!execution && (!placement || hash(placement) !== review.placementHash)) return stale;
        if (!execution) {
          const begun = await store.recordAppAccessExecution(id, actorId, approvalId, { state: 'started', startedAt: time() });
          if (begun?.appAccessExecution?.state !== 'started') return stale;
          execution = begun.appAccessExecution;
        }
        const started = execution;
        const settle = async (reason?: Failed['reason']) => {
          const observedAt = time();
          const result: AppAccessExecution = reason ? { state: 'blocked', reason, startedAt: started.startedAt, observedAt } :
            { state: 'verified', startedAt: started.startedAt, observedAt };
          const recorded = await store.recordAppAccessExecution(id, actorId, approvalId, result);
          return recorded?.appAccessExecution ? operation(review, recorded.appAccessExecution) : { status: 503, reason: verificationPending } as const;
        };
        if (!placement || hash(placement) !== review.placementHash) return settle('deployment_changed');

        async function inspect(selected: AppAccessPlacement) {
          const result = await observe(selected, review.grantId);
          const observation = AppAccessGrantInspectionSchema.safeParse(result).data;
          if (!await stillCurrent()) return { outcome: 'pending' } as const;
          if (!observation) return { outcome: AppAccessGrantErrorSchema.safeParse(result).data?.error === 'not_found' ? 'grant_changed' : 'pending' } as const;
          if (observation.hostingDeploymentId !== review.hostingDeploymentId) return { outcome: 'deployment_changed' } as const;
          if (observation.grant.id !== review.grantId) return { outcome: 'pending' } as const;
          if (observation.grant.status === 'revoked' && observation.revocationId === id) return { outcome: 'verified' } as const;
          if (observation.revision !== review.revision || !['pending', 'active'].includes(observation.grant.status)) return { outcome: 'grant_changed' } as const;
          return { outcome: 'unchanged' } as const;
        }

        let { outcome } = await inspect(placement);
        if (outcome === 'unchanged' && Date.parse(expiresAt) > now()) {
          await call(placement, { action: 'revoke_grant', id: review.grantId, revision: review.revision,
            operationId: id, approvedUntil: expiresAt }, review.hostingDeploymentId);
          ({ outcome } = await inspect(placement));
        }
        if (outcome === 'verified') return settle();
        if (outcome === 'grant_changed' || outcome === 'deployment_changed') return settle(outcome);
        if (outcome === 'unchanged' && Date.parse(expiresAt) <= now()) return settle('approval_expired');
        return operation(review, started);
      }) ?? stale;
    },

    operation(review: AppAccessRevocationReview, saved: StoredWorkspaceReview) {
      if (belongs(review, saved) && saved.appAccessExecution) return operation(review, saved.appAccessExecution);
    },
  };
}
