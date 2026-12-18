import type { RegisterCommand } from '../commands.ts';
import type { InstallationRuntime } from '../runtime.ts';

type Dependencies = Pick<InstallationRuntime,
  'marketplaceOperations'>;

export function registerMarketplace(on: RegisterCommand, dependencies: Dependencies) {
  const { marketplaceOperations } = dependencies;
  on([
    'marketplace-status',
    'marketplace-enroll',
    'marketplace-managed-status',
    'marketplace-start-pairing',
    'marketplace-disconnect-target',
    'marketplace-disconnect',
    'marketplace-connect-managed',
    'marketplace-catalog',
    'marketplace-public-catalog',
    'marketplace-platforms',
    'marketplace-platform-releases',
    'marketplace-purchase-options',
    'marketplace-product-browse',
    'marketplace-extension-bridge',
    'marketplace-shared-services',
    'marketplace-publish-service',
    'marketplace-withdraw-service',
    'marketplace-prepare-service-message',
    'marketplace-send-service-message',
    'marketplace-read-service-messages',
    'marketplace-acknowledge-service-message',
    'marketplace-listing-decision',
    'marketplace-submit-release',
    'marketplace-product-acquire',
    'marketplace-verify-receipt',
    'marketplace-verify-install',
  ], async (command, reply) => {
    const result = await marketplaceOperations(command);
    reply(result.status, result.body ?? null);
  });
}
