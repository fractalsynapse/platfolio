import type { CustomerHostingCommand, HostingTarget, MarketplaceArtifactGrant, MarketplacePlatformAcquisition } from '../packages/contracts/src/index.ts';
import type { customerMarketplaceConnection } from './customer-marketplace-connection.ts';
import { verifyMarketplaceInstall } from './customer-marketplace-install.ts';
import { customerServiceRelay, type ServiceRelayCommand } from './customer-service-relay.ts';

type MarketplaceCommand = Extract<CustomerHostingCommand, {
  action: 'marketplace-product-browse' | 'marketplace-product-acquire' | 'marketplace-shared-services' | 'marketplace-publish-service'
    | 'marketplace-verify-receipt' | 'marketplace-verify-install';
}> | ServiceRelayCommand;

export function customerMarketplaceOperations(teamId: string, marketplace: ReturnType<typeof customerMarketplaceConnection>,
  retain?: (receipt: MarketplacePlatformAcquisition, pull: () => Promise<MarketplaceArtifactGrant>) => Promise<void>) {
  const relay = customerServiceRelay(marketplace);
  async function verify(target: HostingTarget, receipt: MarketplacePlatformAcquisition) {
    const { platformId, version, descriptorDigest } = receipt.release;
    return verifyMarketplaceInstall(target, receipt, undefined, undefined,
      () => marketplace.pullGrant({ platformId, version, descriptorDigest }), retain);
  }
  return async (command: MarketplaceCommand): Promise<{ status: number; body?: unknown }> => {
    switch (command.action) {
      case 'marketplace-product-browse':
        return marketplace.browseProduct(command.body.path, command.body.query as Record<string, string | number>);
      case 'marketplace-shared-services':
        return marketplace.sharedServices(command.body);
      case 'marketplace-publish-service':
        return marketplace.publishService(command.body.hubTeamId, command.body.requestKey, command.body.advertisement);
      case 'marketplace-prepare-service-message':
      case 'marketplace-send-service-message':
      case 'marketplace-read-service-messages':
      case 'marketplace-acknowledge-service-message':
        return relay(command);
      case 'marketplace-product-acquire': {
        const { requestKey, releaseId, orderId } = command.body;
        return marketplace.acquireProduct({ releaseId, ...(orderId ? { orderId } : {}) }, requestKey);
      }
      case 'marketplace-verify-receipt': {
        const { target, receipt } = command.body;
        if (target.teamId !== teamId || target.provider !== 'railway' || !receipt.release.bundle || receipt.release.source ||
          receipt.variant === 'starter-template') return { status: 404 };
        return { status: 200, body: { verified: !!(await verify(target, receipt)).plan } };
      }
      case 'marketplace-verify-install': {
        const { target, release } = command.body;
        if (target.teamId !== teamId || target.provider !== 'railway') return { status: 404 };
        let maintenanceRequired = false;
        const receipt = await marketplace.acquire(release, () => { maintenanceRequired = true; });
        if (!receipt) return { status: 409, body: maintenanceRequired ? { error: 'maintenance-required' } : null };
        return { status: 200, body: await verify(target, receipt) };
      }
    }
  };
}
