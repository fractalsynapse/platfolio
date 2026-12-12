import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import { bindConnectionReviews, reviewHash } from './connection-reviews.ts';
import type { bindSpokeRailwayConnection } from './spoke-railway-connection.ts';

export function bindSpokeRailwayReviews(contract: ProductContract, context: KernelContext, siteOrigin: string,
  installationId: string, railway: NonNullable<ReturnType<typeof bindSpokeRailwayConnection>>) {
  async function affectedApps() {
    const apps = (await context.store.listInstances(railway.teamId)).filter((instance) => instance.provider === 'railway')
      .map(({ id, name }) => ({ id, name })).sort((left, right) => left.id.localeCompare(right.id));
    return { apps, impact: reviewHash(apps) };
  }

  return bindConnectionReviews(contract, context, siteOrigin, installationId, {
    operationId: 'planConnectionChange', action: 'disconnect_railway', evidence: 'Spoke connection removed',
    async inspect(owner, raw) {
      const input = raw as components['schemas']['ConnectionPlan'];
      if (owner.teamId !== railway.teamId || input.connectionId !== 'railway') return { status: 404 };
      if (input.action !== 'disconnect' || input.selectedVersion) {
        return { status: 422, reason: 'Choose Reconnect to renew Railway access.' };
      }
      const result = await railway.disconnectTarget();
      if (!result.ok) return result.status === 409
        ? { status: 409, reason: 'This workspace has no active Railway grant.' }
        : { status: 503, reason: 'Check that secret storage is ready, then retry.' };
      const target = result.body as { resource?: string; revision?: number } | undefined;
      if (typeof target?.resource !== 'string' || !target.resource || target.resource.length > 256 ||
          typeof target.revision !== 'number' || !Number.isSafeInteger(target.revision) || target.revision <= 0) return { status: 503 };
      const affected = await affectedApps();
      const workspaceToken = (await railway.status()).railwayAccess?.method === 'workspace_token';
      return { connectionId: 'railway', target: target.resource, revision: String(target.revision), impact: affected.impact, changes: [
        `Remove this spoke’s Railway grant for ${target.resource} from its active secret storage.`,
        ...(workspaceToken ? ['Revoke this spoke’s token in Railway before confirming disconnection here. Let active operations finish first.'] : []),
        'Running deployments and their storage stay in Railway.',
        'New launches, deploys, and domain changes require fresh authorization for this Railway target.',
        `${affected.apps.length} apps in this team use Railway.`,
        ...affected.apps.slice(0, 95).map(({ name }) => `App: ${name}`),
        ...(affected.apps.length > 95 ? ['The team’s app inventory lists the other Railway apps.'] : []),
      ] };
    },
    async execute(owner, review) {
      const affected = await affectedApps();
      if (owner.teamId !== railway.teamId || affected.impact !== review.impact ||
          Date.parse(review.plan.expiresAt) <= Date.now()) {
        return { status: 412, reason: 'The affected apps or review changed. Open Connections for a fresh review.' };
      }
      const state = await railway.disconnect(Number(review.revision), review.target, review.plan.id);
      if (state === 'revoked') return;
      if (state === 'revoke_in_railway') return { status: 503,
        reason: 'Revoke this spoke’s workspace token in Railway, then retry to verify disconnection.' };
      if (state === 'stale') return { status: 412, reason: 'The Railway grant changed. Review the current connection first.' };
      return { status: 503, reason: 'Platfolio couldn’t verify removal of the grant. Check secret storage and retry this review.' };
    },
  });
}
