import { validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { BootConfig } from '@platfolio/control-plane';
import type { GatewayProfile } from '@platfolio/kernel/gateway-profile';

const installationNames = { hub: 'Platfolio', spoke: 'Private Platfolio' };

export function productCapabilities(profile: GatewayProfile, contract: ProductContract,
  config: BootConfig, env: NodeJS.ProcessEnv, id: string, siteOrigin: string) {
  const { role, has, bind, permits } = profile;
  if (!has('accounts')) throw new Error('The product gateway requires the accounts plugin');
  const hostsMarketplace = has('marketplace-hub');
  const launchesWorkspaces = has('workspace-launch');
  const hostsApps = has('app-hosting');
  const localHosting = bind('app-hosting', () => config.customerLaunch);
  const hubBridgeKey = bind('marketplace-hub', () => config.hubBootstrapKey);
  const marketplaceBridgeKey = config.marketplaceEnabled ? hubBridgeKey : undefined;
  const customDomainsEnabled = Boolean(launchesWorkspaces ? config.installation : localHosting) && env.PLATFOLIO_CUSTOM_DOMAINS !== 'off';
  const backupsEnabled = has('workspace-recovery') && Boolean(localHosting) && env.PLATFOLIO_CONTINUOUS_BACKUPS !== 'off';
  const hubSignInAvailable = has('hub-federation') && Boolean(localHosting && (config.spokeSignInRegistration || config.hubIdentity));
  const sharedServicesEnabled = env.PLATFOLIO_CROSS_SPOKE_SERVICES === 'on' &&
    (hostsApps || Boolean(marketplaceBridgeKey));
  const installation: components['schemas']['Installation'] = {
    id, role, name: installationNames[role], origin: siteOrigin,
    build: config.build.commit,
    capabilities: [...(config.marketplaceEnabled ? ['marketplace' as const] : []), ...(customDomainsEnabled ? ['custom_domains' as const] : []),
      ...(backupsEnabled ? ['continuous_backups' as const] : []), ...(sharedServicesEnabled ? ['cross_spoke_services' as const] : []),
      ...(hubSignInAvailable ? ['hub_sign_in' as const] : [])],
    commerceMode: config.stripeCheckout?.mode ?? 'off',
  };
  if (!validateResponse(contract.api, 'getInstallation', 200, installation).ok) {
    throw new Error('the installation configuration failed the product contract');
  }
  return { has, bind, permits, hostsMarketplace, launchesWorkspaces, hostsApps, localHosting,
    hubBridgeKey, marketplaceBridgeKey, customDomainsEnabled, backupsEnabled, sharedServicesEnabled, installation };
}
