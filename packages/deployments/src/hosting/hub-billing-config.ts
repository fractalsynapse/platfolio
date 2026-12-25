import { z } from 'zod';
import { DevelopmentPriceSchema } from '../../../contracts/src/development-subscription.ts';

export const DevelopmentBillingConfigSchema = z.object({
  projectId: z.string().regex(/^[a-z0-9][a-z0-9.-]{0,127}$/),
  prices: z.array(DevelopmentPriceSchema).min(1).max(20).refine(prices =>
    prices.filter(price => price.unitQuantity !== undefined).length <= 1 &&
    prices.every(price => price.unitQuantity === undefined || price.unitQuantity === 1)),
  testClockTeamId: z.string().regex(/^[\w-]{1,128}$/).optional(),
}).strict();
export type DevelopmentBillingConfig = z.infer<typeof DevelopmentBillingConfigSchema>;

export interface MarketplaceCheckoutPolicy {
  paused: boolean;
  pilot?: { buyerTeamId: string; sellerTeamId: string; offerId: string; revision: number; amountMinor: number };
}
