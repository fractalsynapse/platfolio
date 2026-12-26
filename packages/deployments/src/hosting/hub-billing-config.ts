import { z } from 'zod';
import { DevelopmentPriceSchema } from '../../../contracts/src/development-subscription.ts';

export const DevelopmentBillingConfigSchema = z.object({
  projectId: z.string().regex(/^[a-z0-9][a-z0-9.-]{0,127}$/),
  prices: z.array(DevelopmentPriceSchema).min(1).max(20).refine(prices =>
    prices.filter(price => price.unitQuantity !== undefined).length <= 1 &&
    prices.every(price => price.unitQuantity === undefined || price.unitQuantity === 1)),
  pilot: z.strictObject({
    teamId: z.string().regex(/^[\w-]{1,128}$/),
    cutoverMonth: z.string().regex(/^20[0-9]{2}-(0[1-9]|1[0-2])$/),
  }).optional(),
  testClockTeamId: z.string().regex(/^[\w-]{1,128}$/).optional(),
  testClockCustomerId: z.string().regex(/^cus_[A-Za-z0-9]+$/).optional(),
  coverageTestClock: z.strictObject({
    buyerTeamId: z.string().regex(/^[\w-]{1,128}$/),
    customerId: z.string().regex(/^cus_[A-Za-z0-9]+$/),
  }).optional(),
}).strict().refine(value => (!value.pilot || value.prices.some(price => price.unitQuantity === 1)) &&
  (!value.testClockCustomerId || Boolean(value.pilot && value.testClockTeamId === value.pilot.teamId)) &&
  (!value.coverageTestClock || value.coverageTestClock.customerId !== value.testClockCustomerId));
export type DevelopmentBillingConfig = z.infer<typeof DevelopmentBillingConfigSchema>;

export interface MarketplaceCheckoutPolicy {
  paused: boolean;
  pilot?: { buyerTeamId: string; sellerTeamId: string; offerId: string; revision: number; amountMinor: number };
}
