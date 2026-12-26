import { createHash, randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import { AppAccessEnrollmentInspectionSchema, AppAccessGrantErrorSchema, AppAccessGrantInspectionSchema, AppAccessGrantSchema, type AppAccessExecution,
  AppRecoveryStateSchema, AppRecoveryDispatchSchema, type AppAccessGrantIntent } from '../../contracts/src/app-access-authority.ts';
import type { AppRecoveryWorker } from '../../contracts/src/customer-hosting-commands.ts';
import type { StoredWorkspaceReview } from '../../contracts/src/workspace-review.ts';
import type { appAccessTarget, AppAccessPlacement } from './app-access-target.ts';

type Plan = components['schemas']['Plan'];
type Operation = components['schemas']['Operation'];
type Failed = Extract<AppAccessExecution, { state: 'blocked' }>;
type AccessReview = {
  revision: string;
  placementHash: string;
  hostingDeploymentId: string;
  plan: Plan;
};
type EnrollmentChange = Extract<components['schemas']['AppAccessChange'], { action: 'change_enrollment' }>;
export type AppAccessRevocationReview = AccessReview & { kind: 'app-access-revocation'; grantId: string };
export type AppAccessEnrollmentReview = AccessReview & { kind: 'app-access-enrollment'; change: EnrollmentChange };
export type AppAccessRecoveryReview = AccessReview & { kind: 'app-access-recovery'; grantId: string; issuer: string;
  address: string; grantRevision: number; accountDigest: string };
export type AppAccessReview = AppAccessRevocationReview | AppAccessEnrollmentReview | AppAccessRecoveryReview;
export const isAppAccessReview = (review: { kind?: string }): review is AppAccessReview =>
  review.kind === 'app-access-revocation' || review.kind === 'app-access-enrollment' || review.kind === 'app-access-recovery';
type Authorize = ReturnType<typeof appAccessTarget>;
type Call = (placement: AppAccessPlacement, intent: AppAccessGrantIntent, expectedHostingDeploymentId?: string) => Promise<unknown>;
type RecoveryIntent = { mode: 'read' } | Omit<Extract<AppRecoveryWorker, { mode: 'send' }>, 'binding' | 'deploymentId'>;
type Recover = (placement: AppAccessPlacement, intent: RecoveryIntent) => Promise<{ status: number; body?: unknown }>;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const blockedReasons = {
  approval_expired: 'The approval expired before the app confirmed a change. Review the current app access again.',
  deployment_changed: 'The deployment or sign-in connection changed. Open App access and review the current deployment.',
  grant_changed: 'The app grant changed after review. Open App access and review the current grant.',
  policy_changed: 'The enrollment policy changed after review. Open App access and review the current policy.',
  registration_unsupported: 'The app issuer could no longer verify account creation for this change. Check the identity connection and review the policy again.',
  recovery_unavailable: 'The issuer could not send recovery for the reviewed account. Check the delegated access and the current app grant.',
  recovery_unconfirmed: 'The issuer did not confirm whether it sent mail. Ask the recipient to check their inbox before requesting another email.',
};
const verificationPending = 'The app has not confirmed the change. Retry verification from this operation.';
const stale = { status: 409, reason: 'Open App access and review the current deployment and access settings before approving this change.' } as const;

type ReviewStore = Pick<Store, 'findWorkspaceReviewByRequest' | 'reserveWorkspaceReview' | 'readWorkspaceReview' |
  'recordAppAccessExecution' | 'withAppDeploymentExecution'>;

export function appAccessReviews(store: ReviewStore, installationId: string, siteOrigin: string, authorize: Authorize, call: Call,
  now = Date.now, recover?: Recover) {
  const link = (rel: string, path: string) => ({ rel, href: new URL(path, siteOrigin).href });
  const time = () => new Date(now()).toISOString();

  function operation(review: AppAccessReview, execution: AppAccessExecution) {
    const { id, scope, action } = review.plan;
    const verified = execution.state === 'verified';
    const uncertain = execution.state === 'started';
    const location = link('operation', '/dashboard/operations/' + id);
    const body: Operation = { id, planId: id, scope, action, link: location,
      state: verified ? 'succeeded' : uncertain ? 'uncertain' : 'failed',
      createdAt: execution.startedAt, ...(!uncertain ? { updatedAt: execution.observedAt } : {}), retryable: uncertain,
      evidence: verified ? [{ source: 'application', freshness: 'current', result: 'verified', observedAt: execution.observedAt,
        reference: review.kind === 'app-access-recovery' ? 'The identity issuer accepted the recovery email request' :
          review.kind === 'app-access-revocation' ? 'Signed application readback confirmed revocation of the reviewed grant' :
          'Signed application readback confirmed the reviewed enrollment policy' }] : [],
      blockers: verified ? [] : [{ code: uncertain ? 'integration_unverified' : 'precondition_failed',
        message: uncertain ? verificationPending : blockedReasons[execution.reason] }],
    };
    return { status: 202, body, location: location.href } as const;
  }

  function belongs(review: AppAccessReview, saved: StoredWorkspaceReview) {
    return review.plan.scope.installationId === installationId && review.plan.scope.teamId === saved.teamId && review.plan.id === saved.id;
  }
  const observe = (placement: AppAccessPlacement, id: string) => call(placement, { action: 'inspect_grant', id });
  const enrollment = (placement: AppAccessPlacement) => call(placement, { action: 'inspect_enrollment' });
  const respond = (plan: Plan) => ({ status: 201, body: plan, location: plan.review!.href } as const);

  return {
    async previewRecovery(personId: string, path: Record<string, unknown>, grantId: string, key: string) {
      const access = await authorize(personId, path);
      if (access.status !== undefined) return { status: access.status } as const;
      const { placement, scope, current } = access;
      if (!recover || !placement || !AppAccessGrantSchema.shape.id.safeParse(grantId).success) return stale;
      const requestKey = hash(['recover-app-account', key]);
      const intentDigest = hash([scope, grantId]);
      const previous = await store.findWorkspaceReviewByRequest(scope.teamId, personId, requestKey);
      if (previous) return previous.intentDigest === intentDigest ? respond((previous.document as AppAccessRecoveryReview).plan) : stale;
      const [delegate, inspected] = await Promise.all([recover(placement, { mode: 'read' }), observe(placement, grantId)]);
      const authority = AppRecoveryStateSchema.safeParse(delegate.body).data;
      const observation = AppAccessGrantInspectionSchema.safeParse(inspected).data;
      if (!authority || authority.state !== 'ready' || authority.deploymentId !== placement.deploymentId || !observation?.subject ||
          observation.grant.status !== 'active' || observation.grant.id !== grantId || !await current()) {
        return { status: 409, reason: 'Recovery requires a verified issuer delegation and an active grant linked to the issuer account.' } as const;
      }
      const id = randomUUID();
      const expiresAt = new Date(now() + 15 * 60_000).toISOString();
      const binding = { grantId, revision: observation.revision, placementHash: hash(placement), hostingDeploymentId: observation.hostingDeploymentId,
        issuer: authority.issuer, address: observation.grant.address, grantRevision: authority.revision,
        accountDigest: hash([observation.subject, observation.grant.address]) };
      const plan: Plan = { id, scope, action: 'recover_app_account', approval: 'human', expiresAt, blockers: [],
        changes: ['Send a password recovery email for the selected shared sign-in account.', 'The identity provider applies the password change when the recipient uses the email link.'],
        digest: 'sha256:' + hash([id, intentDigest, binding, expiresAt]), review: link('review', '/dashboard/changes/' + id) };
      const document: AppAccessRecoveryReview = { kind: 'app-access-recovery', ...binding, plan };
      const saved = await store.reserveWorkspaceReview({ id, teamId: scope.teamId, actorId: personId, requestKey, intentDigest,
        digest: plan.digest, expiresAt, document });
      return saved ? respond((saved.document as AppAccessRecoveryReview).plan) : stale;
    },
    async preview(personId: string, path: Record<string, unknown>, grantId: string, key: string) {
      if (!AppAccessGrantSchema.shape.id.safeParse(grantId).success) return { status: 404 } as const;
      const access = await authorize(personId, path);
      if (access.status !== undefined) return { status: access.status } as const;
      const { placement, scope, current } = access;
      const requestKey = hash(['revoke-app-grant', key]);
      const intentDigest = hash([scope, grantId]);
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

    async previewEnrollment(personId: string, path: Record<string, unknown>, change: EnrollmentChange, key: string) {
      const access = await authorize(personId, path);
      if (access.status !== undefined) return { status: access.status } as const;
      const { placement, scope, current } = access;
      const requestKey = hash(['change-app-enrollment', key]);
      const intentDigest = hash([scope, change.mode, change.defaultRole ?? null]);
      const previous = await store.findWorkspaceReviewByRequest(scope.teamId, personId, requestKey);
      if (previous) return previous.intentDigest === intentDigest ? respond((previous.document as AppAccessEnrollmentReview).plan) : stale;
      if (!placement) return { status: 409, reason: 'Connect and verify the app identity first, then review enrollment again.' } as const;
      const result = await enrollment(placement);
      const evidence = AppAccessEnrollmentInspectionSchema.safeParse(result).data;
      if (!await current()) return stale;
      if (evidence && evidence.callback !== placement.command.callback) return stale;
      const supported = evidence?.policy.enrollment === 'verified' && (change.mode !== 'public' ||
        evidence.issuerSupportsRegistration && evidence.policy.roles.includes(change.defaultRole ?? ''));
      const blockers: Plan['blockers'] = supported ? [] : [{ code: 'integration_unverified',
        message: 'Verify that this app and its bound issuer support the requested enrollment policy and the exact callback.' }];
      const id = randomUUID();
      const expiresAt = new Date(now() + 15 * 60_000).toISOString();
      const changes = [evidence?.policy.mode ?? 'Unavailable', change.mode, change.defaultRole ?? 'Existing app roles',
        evidence?.clientId ?? 'Unavailable', placement.command.callback];
      const binding = { revision: evidence?.revision ?? '', hostingDeploymentId: evidence?.hostingDeploymentId ?? '', placementHash: hash(placement) };
      const plan: Plan = { id, scope, action: 'change_enrollment', approval: 'human', expiresAt, blockers, changes,
        digest: 'sha256:' + hash([id, intentDigest, binding, expiresAt, changes, blockers]), review: link('review', '/dashboard/changes/' + id) };
      const document: AppAccessEnrollmentReview = { kind: 'app-access-enrollment', ...binding, change, plan };
      const saved = await store.reserveWorkspaceReview({ id, teamId: scope.teamId, actorId: personId, requestKey, intentDigest,
        digest: plan.digest, expiresAt, document });
      return saved ? respond((saved.document as AppAccessEnrollmentReview).plan) : stale;
    },

    async apply(review: AppAccessReview, saved: StoredWorkspaceReview, approvalId: string, retry = false) {
      const { id, actorId, expiresAt } = saved;
      const { scope } = review.plan;
      if (!belongs(review, saved) || !scope.appId || saved.approvalId !== approvalId) return { status: 404 } as const;
      if (review.plan.blockers.length) return stale;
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
        if (review.kind === 'app-access-recovery') {
          if (!recover) return settle('recovery_unavailable');
          const result = await recover(placement, { mode: 'send', revision: review.grantRevision, grantId: review.grantId,
            grantRevision: review.revision, operationId: id, approvedUntil: expiresAt, issuer: review.issuer,
            hostingDeploymentId: review.hostingDeploymentId, accountDigest: review.accountDigest }).catch(() => undefined);
          if (!await stillCurrent()) return settle('deployment_changed');
          const outcome = AppRecoveryDispatchSchema.safeParse(result?.body).data?.outcome;
          if (outcome === 'sent') return settle();
          if (outcome === 'unconfirmed') return settle('recovery_unconfirmed');
          if (outcome === 'refused' || result?.status === 412 || result?.status === 422) return settle('recovery_unavailable');
          return Date.parse(expiresAt) <= now() ? settle('recovery_unconfirmed') : operation(review, started);
        }

        async function inspect(selected: AppAccessPlacement) {
          if (review.kind === 'app-access-enrollment') {
            const result = AppAccessEnrollmentInspectionSchema.safeParse(await enrollment(selected)).data;
            if (!result || !await stillCurrent()) return { outcome: 'pending' } as const;
            if (result.hostingDeploymentId !== review.hostingDeploymentId || result.callback !== selected.command.callback) {
              return { outcome: 'deployment_changed' } as const;
            }
            if (review.change.mode === 'public' && (!result.issuerSupportsRegistration ||
                result.policy.enrollment !== 'verified' || !result.policy.roles.includes(review.change.defaultRole ?? ''))) {
              return { outcome: 'registration_unsupported' } as const;
            }
            if (result.operationId === id && result.policy.mode === review.change.mode && result.policy.defaultRole === review.change.defaultRole) {
              return { outcome: 'verified' } as const;
            }
            return { outcome: result.revision === review.revision ? 'unchanged' : 'policy_changed' } as const;
          }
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
          const reviewed = { revision: review.revision, operationId: id, approvedUntil: expiresAt };
          const command = review.kind === 'app-access-revocation' ? { action: 'revoke_grant' as const, id: review.grantId, ...reviewed } :
            { ...review.change, ...reviewed };
          await call(placement, command, review.hostingDeploymentId);
          ({ outcome } = await inspect(placement));
        }
        if (outcome === 'verified') return settle();
        if (outcome !== 'pending' && outcome !== 'unchanged') return settle(outcome);
        if (outcome === 'unchanged' && Date.parse(expiresAt) <= now()) return settle('approval_expired');
        return operation(review, started);
      }) ?? stale;
    },

    operation(review: AppAccessReview, saved: StoredWorkspaceReview) {
      if (belongs(review, saved) && saved.appAccessExecution) return operation(review, saved.appAccessExecution);
    },
  };
}
