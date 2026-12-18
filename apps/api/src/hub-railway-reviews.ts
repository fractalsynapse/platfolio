import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import type { workspaceConnections } from '@platfolio/workspaces/connections';
import { bindConnectionReviews, reviewHash, type ReviewOwner } from './connection-reviews.ts';

export function bindHubRailwayReviews(contract: ProductContract, context: KernelContext, siteOrigin: string,
  installationId: string, connections: ReturnType<typeof workspaceConnections>) {
  async function impact(owner: ReviewOwner, resource: string, spokeId?: string) {
    const rows = (await context.store.readTeamSpokeJournals(owner.teamId, owner.personId) ?? [])
      .filter((row) => !row.removedAt && (spokeId ? row.id === spokeId && row.projectId === resource : row.workspaceId === resource))
      .map(({ id, name }) => ({ id, name })).sort((left, right) => left.id.localeCompare(right.id));
    return { rows, digest: reviewHash(rows) };
  }

  return bindConnectionReviews(contract, context, siteOrigin, installationId, {
    operationId: 'planConnectionChange', action: 'disconnect_railway', evidence: 'Hub connection removed',
    async inspect(owner, raw) {
      const input = raw as components['schemas']['ConnectionPlan'];
      const connection = connections.list(owner).find(({ id }) => id === input.connectionId);
      const workspaceId = connection?.allowedResources?.[0];
      if (!connection || !workspaceId) return { status: 404 };
      if (input.action !== 'disconnect' || input.selectedVersion) {
        return { status: 422, reason: 'This connection supports disconnection. Choose Reconnect to renew access.' };
      }
      const revision = connections.revision(owner, connection.id);
      if (!revision) return { status: 409, reason: 'This connection has already been disconnected.' };
      const affected = await impact(owner, workspaceId, connection.railwayProject?.spokeId);
      return { connectionId: connection.id, target: workspaceId, revision, impact: affected.digest,
        changes: [
          `Remove the hub’s Railway access to ${connection.label ?? workspaceId}.`,
          'Running private workspaces keep their current deployment and storage.',
          connection.railwayProject ? 'Updating this spoke requires fresh project consent.'
            : 'New launches and domain changes need fresh authorization. Work already started can finish.',
          `${affected.rows.length} private workspaces use this connection.`,
          ...affected.rows.slice(0, 95).map(({ name }) => `Private workspace: ${name}`),
          ...(affected.rows.length > 95 ? ['See the connection details for the workspace inventory.'] : []),
        ] };
    },
    async execute(owner, review) {
      const connectionId = review.plan.targetConnection!;
      const connection = connections.list(owner).find(({ id }) => id === connectionId);
      const affected = await impact(owner, review.target, connection?.railwayProject?.spokeId);
      if (Date.parse(review.plan.expiresAt) <= Date.now() || affected.digest !== review.impact ||
          !connections.disconnect(owner, connectionId, review.revision, review.plan.id)) {
        return { status: 412, reason: 'The authorization or its affected workspaces changed. Open Connections for a fresh review.' };
      }
      if (connections.list(owner).find(({ id }) => id === connectionId)?.status !== 'revoked') {
        return { status: 503, reason: 'Platfolio could not verify that this grant was removed.' };
      }
    },
  });
}
