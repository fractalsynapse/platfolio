import type { CustomerHostingCommand, HostingTarget, MarketplaceArtifactGrant, MarketplacePlatformAcquisition } from '../../../contracts/src/index.ts';
import type { customerMarketplaceConnection } from './customer-marketplace-connection.ts';
import { verifyMarketplaceInstall } from './customer-marketplace-install.ts';
import { customerServiceRelay, type ServiceRelayCommand } from './customer-service-relay.ts';

type MarketplaceCommand = Extract<CustomerHostingCommand, {
  action: 'marketplace-extension-bridge' | 'marketplace-product-browse' | 'marketplace-product-acquire' | 'marketplace-shared-services' | 'marketplace-publish-service'
    | 'marketplace-withdraw-service' | 'marketplace-submit-release' | 'marketplace-listing-decision'
    | 'marketplace-verify-receipt' | 'marketplace-verify-install' | 'marketplace-status' | 'marketplace-enroll' | 'marketplace-managed-status'
    | 'marketplace-start-pairing' | 'marketplace-disconnect-target' | 'marketplace-disconnect' | 'marketplace-connect-managed' | 'marketplace-catalog'
    | 'marketplace-public-catalog' | 'marketplace-platforms' | 'marketplace-platform-releases' | 'marketplace-purchase-options';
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
      case 'marketplace-status': return { status: 200, body: await marketplace.connection() };
      case 'marketplace-enroll': return { status: 200, body: await marketplace.enroll(command.body.handoff) };
      case 'marketplace-managed-status': return { status: 200, body: await marketplace.managedStatus() };
      case 'marketplace-start-pairing': {
        const flow = await marketplace.startPairing();
        return flow ? { status: 201, body: flow } : { status: 409 };
      }
      case 'marketplace-disconnect-target': {
        const target = await marketplace.disconnectTarget();
        return target ? { status: 200, body: target } : { status: 409 };
      }
      case 'marketplace-disconnect': return { status: 200, body: await marketplace.disconnectManaged(command.body.revision, command.body.planId) };
      case 'marketplace-connect-managed': {
        const { hubTeamId, enrollmentIntentId, requestKey } = command.body;
        return { status: 200, body: await marketplace.connectManaged(hubTeamId, enrollmentIntentId, requestKey) };
      }
      case 'marketplace-catalog': return { status: 200, body: await marketplace.catalog() };
      case 'marketplace-public-catalog': return { status: 200, body: await marketplace.publicCatalog() };
      case 'marketplace-platforms':
      case 'marketplace-platform-releases':
      case 'marketplace-purchase-options': {
        const result = await marketplace.platformCatalog(command.body?.platformId, command.action === 'marketplace-purchase-options');
        return { status: result.status, body: result.ok ? await result.json() : null };
      }
      case 'marketplace-extension-bridge':
        return marketplace.extensionBridge(command.body);
      case 'marketplace-product-browse':
        return marketplace.browseProduct(command.body.path, command.body.query as Record<string, string | number>);
      case 'marketplace-shared-services':
        return marketplace.sharedServices(command.body);
      case 'marketplace-publish-service':
        return marketplace.publishService(command.body.hubTeamId, command.body.requestKey, command.body.advertisement);
      case 'marketplace-withdraw-service':
        return marketplace.withdrawService(command.body.serviceId, command.body.requestKey);
      case 'marketplace-prepare-service-message':
      case 'marketplace-send-service-message':
      case 'marketplace-read-service-messages':
      case 'marketplace-acknowledge-service-message':
        return relay(command);
      case 'marketplace-listing-decision': return marketplace.listingDecision(command.body);
      case 'marketplace-submit-release': return marketplace.submitRelease(command.body);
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
