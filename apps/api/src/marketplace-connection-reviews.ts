import type { ProductContract } from '@platfolio/api-contract/product';
import { customerLaunch, type BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { bindConnectionReviews } from './connection-reviews.ts';

export function bindMarketplaceConnectionReviews(contract: ProductContract, context: KernelContext, config: BootConfig,
  siteOrigin: string, installationId: string, request: typeof fetch) {
  const customer = config.role === 'private' ? config.customerLaunch : undefined;
  if (!customer) return;
  const worker = customerLaunch(customer, request);

  return bindConnectionReviews(contract, context, siteOrigin, installationId, {
    operationId: 'planMarketplaceDisconnection', action: 'disconnect_marketplace', evidence: 'Hub marketplace access revoked',
    async inspect(owner) {
      if (owner.teamId !== worker.teamId) return { status: 404 };
      const result = await worker.call('marketplace-disconnect-target');
      if (!result.ok) return result.status === 409
        ? { status: 409, reason: 'This workspace has no verified marketplace connection to disconnect.' }
        : { status: 503, reason: 'Check that the hub is available and secret storage is ready, then retry.' };
      const target = result.body as { revision?: number; hubTeamId?: string; label?: string } | undefined;
      if (!target?.revision || !Number.isSafeInteger(target.revision) || target.revision <= 0 || !target.hubTeamId) return { status: 503 };
      return { target: target.hubTeamId, connectionId: 'marketplace', revision: String(target.revision),
        changes: [
          `Disconnect this workspace from ${target.label?.slice(0, 256) ?? target.hubTeamId} on the Platfolio marketplace.`,
          'New acquisitions and hub-authorized image pull grants stop. Existing short-lived pull grants may finish.',
          'Previously acquired receipts and verified copies retained by this workspace stay available.',
          'Installed apps continue to run. Local recovery can use their verified retained images.',
        ] };
    },
    async execute(owner, review) {
      if (owner.teamId !== worker.teamId) return { status: 412, reason: 'Return to the original workspace connection.' };
      const result = await worker.call('marketplace-disconnect', { revision: Number(review.revision), planId: review.plan.id });
      if (result.ok && result.body === 'revoked') return;
      if (result.ok && result.body === 'stale') {
        return { status: 412, reason: 'The marketplace connection changed. Review its current state in Connections.' };
      }
      return { status: 503, reason: 'Platfolio could not confirm revocation. Check the hub connection and retry this review.' };
    },
  });
}
