import type { Response_ } from '@platfolio/kernel';

export interface MarketplaceCheckoutPolicy {
  paused: boolean;
  pilot?: { buyerTeamId: string; sellerTeamId: string; offerId: string; revision: number; amountMinor: number };
}

export const checkoutPaused = (): Response_ => ({ status: 503, body: { error: 'checkout-paused',
  message: 'New payments are paused. If you already paid, you can still check the status of your order.' } });
