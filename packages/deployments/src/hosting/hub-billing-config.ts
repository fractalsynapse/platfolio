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

const checkoutTeamId = z.string().regex(/^[\w-]{1,128}$/);
const checkoutOffer = {
  offerId: z.uuid().transform(id => id.toLowerCase()), revision: z.number().int().positive(),
  amountMinor: z.number().int().min(50).max(100),
};
const checkoutTeams = { buyerTeamId: checkoutTeamId, sellerTeamId: checkoutTeamId };
const separateCheckoutTeams = ({ buyerTeamId, sellerTeamId }: z.infer<z.ZodObject<typeof checkoutTeams>>) =>
  buyerTeamId !== sellerTeamId;

export const ReleaseCheckoutPilotSchema = z.strictObject({ ...checkoutTeams, ...checkoutOffer }).refine(separateCheckoutTeams);
export const FirstPartyReleaseCheckoutSchema = z.strictObject({
  kind: z.literal('first_party_release'), ...checkoutTeams, ...checkoutOffer,
}).refine(separateCheckoutTeams);

const priorityCreditCheckoutPilot = z.strictObject({
  buyerTeamId: checkoutTeamId,
  paidCreditQuantity: z.number().int().min(1).max(1000),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  monthlyCoverageOffer: z.strictObject(checkoutOffer).optional(),
}).refine(({ startsAt, endsAt }) => {
  const end = Date.parse(endsAt);
  return end > Date.parse(startsAt) && startsAt.slice(0, 7) === new Date(end - 1).toISOString().slice(0, 7);
}, 'Choose an ordered UTC window within one credit month.');

export function withinSubscriptionCheckoutWindow(window: Pick<z.infer<typeof priorityCreditCheckoutPilot>, 'startsAt' | 'endsAt'>, at: Date) {
  return at.getTime() >= Date.parse(window.startsAt) && at.getTime() < Date.parse(window.endsAt);
}

const projectCreditProgram = z.strictObject({
  projectId: DevelopmentBillingConfigSchema.shape.projectId,
  cutoverMonth: z.string().regex(/^20[0-9]{2}-(0[1-9]|1[0-2])$/),
});

export const CatalogCheckoutSchema = z.strictObject({
  kind: z.literal('marketplace'), sellerTeamId: checkoutTeamId,
  priorityCredits: projectCreditProgram.extend({
    checkoutPilot: priorityCreditCheckoutPilot.optional(),
    additionalProjects: z.array(projectCreditProgram).max(19).optional(),
  }).refine(program => {
    const ids = [program.projectId, ...(program.additionalProjects ?? []).map(project => project.projectId)];
    return ids.length === new Set(ids).size;
  }, 'Configure each priority-credit project once.').optional(),
}).refine(
  ({ sellerTeamId, priorityCredits }) => !priorityCredits?.checkoutPilot || priorityCredits.checkoutPilot.buyerTeamId !== sellerTeamId,
  'Choose a buyer team separate from the configured publisher.',
);

const coverageOffer = z.strictObject({ ...checkoutOffer, buyerTeamId: checkoutTeamId });
export const CoverageCheckoutPilotSchema = z.strictObject({
  kind: z.literal('sandbox_coverage'), sellerTeamId: checkoutTeamId,
  oneTime: coverageOffer, monthly: coverageOffer,
}).refine(({ oneTime, monthly, sellerTeamId }) =>
  oneTime.offerId !== monthly.offerId && oneTime.buyerTeamId !== sellerTeamId && monthly.buyerTeamId !== sellerTeamId);

export const ConnectCheckoutPilotSchema = z.strictObject({
  kind: z.literal('sandbox_connect'), ...checkoutTeams, ...checkoutOffer, amountMinor: z.number().int().min(50).max(500),
}).refine(separateCheckoutTeams);

export interface MarketplaceCheckoutPolicy {
  paused: boolean;
  pilot?: z.infer<typeof ReleaseCheckoutPilotSchema>;
  firstPartyRelease?: z.infer<typeof FirstPartyReleaseCheckoutSchema>;
  catalog?: z.infer<typeof CatalogCheckoutSchema>;
  coveragePilot?: z.infer<typeof CoverageCheckoutPilotSchema>;
  connectPilot?: z.infer<typeof ConnectCheckoutPilotSchema>;
}
