import { createHash, randomUUID } from 'node:crypto';
import { validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import type { StoredWorkspaceReview } from '../../../packages/contracts/src/workspace-review.ts';
import { describeProblem } from './product-problem.ts';
import { bindProtectedOperation } from './protected-operation.ts';

type Plan = components['schemas']['Plan'];
type Operation = components['schemas']['Operation'];
export type ReviewOwner = { teamId: string; personId: string };
export type ConnectionReview = {
  kind: 'connection'; plan: Plan; revision: string; target: string; impact?: string; createdAt: string;
};

type ConnectionBasis = Pick<ConnectionReview, 'revision' | 'target' | 'impact'>;
type Preview = ConnectionBasis & { connectionId: string; changes: string[] };
type PreviewFailure = { status: 404 | 409 | 422 | 503; reason?: string };
type ApplyFailure = { status: 412 | 503; reason: string };
type ConnectionPolicy = {
  operationId: string;
  action: string;
  evidence: string;
  matches?(input: unknown): boolean;
  inspect(owner: ReviewOwner, input: unknown): Promise<Preview | PreviewFailure>;
  execute(owner: ReviewOwner, review: ConnectionReview): Promise<ApplyFailure | undefined>;
};

export const reviewHash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function bindConnectionReviews(contract: ProductContract, context: KernelContext, siteOrigin: string,
  installationId: string, policy: ConnectionPolicy) {
  const { store } = context;
  const { operationId, action } = policy;

  async function preview(owner: ReviewOwner, input: unknown, requestKey: string) {
    const member = await store.getTeamMember(owner.teamId, owner.personId);
    if (!member.ok) return { status: 404 } as const;
    if (member.value.role !== 'owner') return { status: 403 } as const;
    const inspected = await policy.inspect(owner, input);
    if ('status' in inspected) return inspected;
    const { connectionId, changes, ...basis } = inspected;
    const id = randomUUID();
    const href = new URL('/dashboard/changes/' + id, siteOrigin).href;
    const time = Date.now();
    const expiresAt = new Date(time + 30 * 60_000).toISOString();
    const intentDigest = reviewHash([installationId, action, connectionId, basis]);
    const plan: Plan = {
      id, digest: 'sha256:' + reviewHash([id, owner, intentDigest, expiresAt]), expiresAt,
      scope: { installationId, teamId: owner.teamId }, action, approval: 'human',
      targetConnection: connectionId, blockers: [], changes, review: { rel: 'review', href },
    };
    const review: ConnectionReview = { ...basis, kind: 'connection', plan, createdAt: new Date(time).toISOString() };
    const saved = await store.reserveWorkspaceReview({ id, teamId: owner.teamId, actorId: owner.personId,
      requestKey: reviewHash(requestKey), intentDigest, digest: plan.digest, expiresAt, document: review });
    if (!saved) return { status: 409, reason: 'Start a fresh review for this connection.' } as const;
    const prior = (saved.document as ConnectionReview).plan;
    return { status: 201, body: prior, location: prior.review!.href } as const;
  }

  function operation(review: ConnectionReview, completedAt: string) {
    const href = new URL('/dashboard/operations/' + review.plan.id, siteOrigin).href;
    const body: Operation = {
      id: review.plan.id, planId: review.plan.id, scope: review.plan.scope, action: review.plan.action,
      state: 'succeeded', createdAt: review.createdAt, updatedAt: completedAt, blockers: [],
      evidence: [{ source: 'platfolio', freshness: 'current', result: 'verified', observedAt: completedAt, reference: policy.evidence }],
      link: { rel: 'operation', href },
    };
    return { status: 202, body, location: href } as const;
  }

  async function apply(review: ConnectionReview, saved: StoredWorkspaceReview, approvalId: string) {
    const current = await store.readWorkspaceReview(saved.id, saved.actorId);
    if (!current) return { status: 404 } as const;
    if (current.completedAt) return operation(review, current.completedAt);
    const now = new Date().toISOString();
    if (now >= current.expiresAt) return { status: 412, reason: 'Request a fresh disconnection review.' } as const;
    const failure = await policy.execute({ teamId: current.teamId, personId: current.actorId }, review);
    if (failure) return failure;
    const verified = await store.completeWorkspaceReview(current.id, current.actorId, approvalId, new Date().toISOString());
    if (!verified?.completedAt) return { status: 503, reason: 'Open Connections to verify the current state before retrying.' } as const;
    return operation(review, verified.completedAt);
  }

  const applying = new Map<string, ReturnType<typeof apply>>();
  return {
    action, operationId, preview,
    matches: policy.matches ?? (() => true),
    async tool(args: Record<string, unknown>, personId?: string) {
      if (!personId) return { status: 403, body: describeProblem(403) };
      try {
        const result = await preview({ personId, teamId: String(args.teamId) }, args.input, String(args.requestKey));
        if (!('body' in result)) return { status: result.status, body: describeProblem(result.status, 'reason' in result ? result.reason : undefined) };
        if (validateResponse(contract.api, operationId, result.status, result.body).ok) return result;
      } catch {
        // Return a contract problem for unavailable storage or provider state.
      }
      return { status: 503, body: describeProblem(503) };
    },
    apply(review: ConnectionReview, saved: StoredWorkspaceReview, approvalId: string) {
      const previous = applying.get(saved.id);
      if (previous) return previous;
      const executing = apply(review, saved, approvalId).finally(() => applying.delete(saved.id));
      applying.set(saved.id, executing);
      return executing;
    },
    operation,
  };
}

export function connectionReviewRoutes(contract: ProductContract, context: KernelContext,
  bindings: readonly ReturnType<typeof bindConnectionReviews>[]) {
  const names = new Set(bindings.map(({ operationId }) => operationId));
  return [...names].map((name) => bindProtectedOperation(contract, context, name, async ({ operator, path, body, headers }) => {
    const binding = bindings.find((item) => item.operationId === name && item.matches(body));
    return await binding?.preview({ personId: operator.person.id, teamId: String(path.teamId) },
      body, headers.get('Idempotency-Key')!) ?? { status: 404 };
  }));
}
