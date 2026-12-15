import type { Response_ } from '@platfolio/kernel';

export type { MarketplaceCheckoutPolicy } from '@platfolio/deployments/hosting/hub-billing-config';

export const checkoutPaused = (): Response_ => ({ status: 503, body: { error: 'checkout-paused',
  message: 'New payments are paused. If you already paid, you can still check the status of your order.' } });
