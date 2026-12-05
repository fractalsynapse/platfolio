import { createHash, randomUUID } from 'node:crypto';
import { validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import type { workspaceConnections } from '@platfolio/workspaces/connections';
import type { StoredWorkspaceReview } from '../../../packages/contracts/src/workspace-review.ts';
import { describeProblem } from './product-problem.ts';
import { bindProtectedOperation } from './protected-operation.ts';

type Input = components['schemas']['ConnectionPlan'];
type Apply = components['schemas']['Apply'];
type Plan = components['schemas']['Plan'];
type Operation = components['schemas']['Operation'];
type Owner = { teamId: string; personId: string };
export type ConnectionReview = {
  kind: 'connection'; plan: Plan; revision: string; workspaceId: string;
  impact: string; createdAt: string;
};

const reviewHash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const operationId = 'planConnectionChange';

export function bindConnectionReviews(contract: ProductContract, context: KernelContext,
  siteOrigin: string, installationId: string, connections: ReturnType<typeof workspaceConnections>) {
  const { store } = context;
  async function impact(owner: Owner, workspaceId: string) {
    const rows = (await store.readTeamSpokeJournals(owner.teamId, owner.personId) ?? [])
      .filter((row) => row.workspaceId === workspaceId && !row.removedAt)
      .map(({ id, name }) => ({ id, name })).sort((left, right) => left.id.localeCompare(right.id));
    return { rows, digest: reviewHash(rows) };
  }

  async function preview(owner: Owner, input: Input, requestKey: string) {
    const member = await store.getTeamMember(owner.teamId, owner.personId);
    if (!member.ok) return { status: 404 } as const;
    if (member.value.role !== 'owner') return { status: 403 } as const;
    const connection = connections.list(owner).find(({ id }) => id === input.connectionId);
    const workspaceId = connection?.allowedResources?.[0];
    if (!connection || !workspaceId) return { status: 404 } as const;
    if (input.action !== 'disconnect' || input.selectedVersion) {
      return { status: 422, reason: 'This connection supports disconnection. Choose Reconnect to renew access.' } as const;
    }
    const revision = connections.revision(owner, connection.id);
    if (!revision) return { status: 409, reason: 'This connection has already been disconnected.' } as const;
    const affected = await impact(owner, workspaceId);
    const id = randomUUID();
    const href = new URL('/dashboard/changes/' + id, siteOrigin).href;
    const time = Date.now();
    const expiresAt = new Date(time + 30 * 60_000).toISOString();
    const intentDigest = reviewHash([installationId, connection.id, revision, affected.digest]);
    const plan: Plan = {
      id, digest: 'sha256:' + reviewHash([id, owner, intentDigest, expiresAt]), expiresAt,
      scope: { installationId, teamId: owner.teamId }, action: 'disconnect_railway', approval: 'human',
      targetConnection: connection.id, blockers: [],
      changes: [
        `Remove the hub’s Railway access to ${connection.label ?? workspaceId}.`,
        'Running private workspaces keep their current deployment and storage.',
        'New launches, updates, and domain changes need fresh authorization. Work already started can finish.',
        `${affected.rows.length} private workspaces use this connection.`,
        ...affected.rows.slice(0, 95).map(({ name }) => `Private workspace: ${name}`),
        ...(affected.rows.length > 95 ? ['See the connection details for the workspace inventory.'] : []),
      ],
      review: { rel: 'review', href },
    };
    const review: ConnectionReview = { kind: 'connection', plan, revision, workspaceId, impact: affected.digest,
      createdAt: new Date(time).toISOString() };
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
      evidence: [{ source: 'platfolio', freshness: 'current', result: 'verified', observedAt: completedAt,
        reference: 'Hub connection removed' }],
      link: { rel: 'operation', href },
    };
    return { status: 202, body, location: href } as const;
  }

  async function apply(review: ConnectionReview, saved: StoredWorkspaceReview, input: Apply) {
    if (saved.completedAt) return operation(review, saved.completedAt);
    const owner = { teamId: saved.teamId, personId: saved.actorId };
    const affected = await impact(owner, review.workspaceId);
    const current = await store.readWorkspaceReview(saved.id, saved.actorId);
    if (!current) return { status: 404 } as const;
    if (current.completedAt) return operation(review, current.completedAt);
    const connectionId = review.plan.targetConnection!;
    const now = new Date().toISOString();
    if (now >= saved.expiresAt || affected.digest !== review.impact ||
        !connections.disconnect(owner, connectionId, review.revision, saved.id)) {
      return { status: 412, reason: 'The authorization or its affected workspaces changed. Open Connections for a fresh review.' } as const;
    }
    if (connections.grant(owner, connectionId, review.workspaceId)) {
      return { status: 503, reason: 'Platfolio could not verify that this grant was removed.' } as const;
    }
    const verified = await store.completeWorkspaceReview(saved.id, saved.actorId, input.approvalId, now);
    if (!verified?.completedAt) return { status: 503, reason: 'Open Connections to verify the current state before retrying.' } as const;
    return operation(review, verified.completedAt);
  }

  return {
    route: bindProtectedOperation(contract, context, operationId, ({ operator, path, body, headers }) =>
      preview({ personId: operator.person.id, teamId: String(path.teamId) }, body as Input, headers.get('Idempotency-Key')!)),
    async tool(args: Record<string, unknown>, personId?: string) {
      if (!personId) return { status: 403, body: describeProblem(403) };
      try {
        const result = await preview({ personId, teamId: String(args.teamId) }, args.input as Input, String(args.requestKey));
        if (!('body' in result)) return { status: result.status, body: describeProblem(result.status, 'reason' in result ? result.reason : undefined) };
        if (validateResponse(contract.api, operationId, result.status, result.body).ok) return result;
      } catch {
        // Return a contract problem for unavailable storage or provider state.
      }
      return { status: 503, body: describeProblem(503) };
    },
    apply, operation,
  };
}
