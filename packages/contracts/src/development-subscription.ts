import { z } from 'zod';

export const DevelopmentPlanSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,99}$/),
  title: z.string().trim().min(1).max(100),
  currency: z.literal('USD'),
  amountMinor: z.number().int().min(50).max(99_999_999),
  monthlyCredits: z.number().int().min(1).max(2_147_483_647),
}).strict();
export type DevelopmentPlan = z.infer<typeof DevelopmentPlanSchema>;

export const DevelopmentPriceSchema = z.object({
  plan: DevelopmentPlanSchema,
  stripePriceId: z.string().regex(/^price_[A-Za-z0-9]+$/),
  unitQuantity: z.number().int().min(1).max(1000).optional(),
}).strict().refine(value => value.unitQuantity === undefined ||
  (value.plan.monthlyCredits === value.unitQuantity && value.plan.amountMinor === 50 * value.unitQuantity));
export type DevelopmentPrice = z.infer<typeof DevelopmentPriceSchema>;

export function developmentUnitPrice(base: DevelopmentPrice, quantity: number) {
  if (base.unitQuantity === undefined) throw new Error('The development price is a fixed bundle.');
  return DevelopmentPriceSchema.parse({ ...base, unitQuantity: quantity,
    plan: { ...base.plan, amountMinor: 50 * quantity, monthlyCredits: quantity } });
}

const LogoUrlSchema = z.url().max(512).refine((value) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password;
});
export const DevelopmentContributorProfileSchema = z.object({
  description: z.string().trim().max(280),
  logoUrl: LogoUrlSchema.optional(),
}).strict();
export type DevelopmentContributorProfile = z.infer<typeof DevelopmentContributorProfileSchema>;

export const DevelopmentSubscriptionSchema = z.object({
  id: z.uuid(),
  teamId: z.string().min(1),
  projectId: z.string().min(1),
  scope: z.string().min(1),
  createdAt: z.iso.datetime(),
  startsAt: z.iso.datetime(),
  status: z.enum(['checkout', 'scheduled', 'active', 'past-due', 'canceled']),
  renews: z.boolean(),
  next: DevelopmentPriceSchema,
  initialInvoice: z.strictObject({
    price: DevelopmentPriceSchema,
    customerRef: z.string().regex(/^cus_[A-Za-z0-9]+$/).optional(),
    invoiceRef: z.string().regex(/^in_[A-Za-z0-9]+$/).optional(),
  }).optional(),
  sessionRef: z.string().optional(),
  subscriptionRef: z.string().optional(),
  renewalRevision: z.number().int().nonnegative().optional(),
  pendingRenewal: z.object({ id: z.uuid(), effectiveAt: z.iso.datetime(), quantity: z.number().int().min(0).max(1000),
    expectedRevision: z.number().int().nonnegative() }).strict().optional(),
  appliedRenewalId: z.uuid().optional(),
  quantityTerms: z.array(z.object({ startsAt: z.iso.datetime(), quantity: z.number().int().min(1).max(1000) }).strict()).optional(),
}).strict();
export type DevelopmentSubscription = z.infer<typeof DevelopmentSubscriptionSchema>;

export const DevelopmentPeriodSchema = z.object({
  subscriptionId: z.uuid(),
  scope: z.string().min(1),
  invoiceRef: z.string().regex(/^in_[A-Za-z0-9]+$/),
  cycleStart: z.iso.datetime(),
  cycleEnd: z.iso.datetime(),
  payment: z.enum(['unpaid', 'paid', 'refunded']),
  netPaidCredits: z.number().int().min(0).max(1000).optional(),
  late: z.literal(true).optional(),
  price: DevelopmentPriceSchema,
}).strict();
export type DevelopmentPeriod = z.infer<typeof DevelopmentPeriodSchema>;

export const DevelopmentAllocationSchema = z.object({
  id: z.uuid(),
  credits: z.number().int().min(0).max(2_147_483_647),
  state: z.enum(['active', 'recorded']),
}).strict();
export type DevelopmentAllocation = z.infer<typeof DevelopmentAllocationSchema>;

export interface DevelopmentContributorCapacity {
  teamId: string;
  name: string;
  credits: number;
  profile: DevelopmentContributorProfile;
}


export function developmentCycle(at: Date) {
  const year = at.getUTCFullYear();
  const month = at.getUTCMonth();
  return {
    cycleStart: new Date(Date.UTC(year, month, 1)).toISOString(),
    cycleEnd: new Date(Date.UTC(year, month + 1, 1)).toISOString(),
  };
}

export function developmentContributorCards(entries: DevelopmentContributorCapacity[]) {
  const sorted = [...entries].sort((a, b) => b.credits - a.credits || a.name.localeCompare(b.name) || a.teamId.localeCompare(b.teamId));
  const capacities = [...new Set(sorted.map(({ credits }) => credits))];
  const highestToLowest = new Map(capacities.map((value, index) =>
    [value, 5 - Math.floor(4 * index / Math.max(1, capacities.length - 1))]));
  return sorted.map(({ teamId, name, profile, credits }, index) => ({
    teamId, card: { name, profile, rank: index + 1, level: highestToLowest.get(credits)! },
  }));
}

export const DevelopmentProgramSchema = z.object({
  projectId: z.string().min(1),
  cycleStart: z.iso.datetime(),
  cycleEnd: z.iso.datetime(),
  personalCredits: z.literal(1),
  plans: z.array(DevelopmentPlanSchema),
}).strict();
export const DevelopmentContributorCardSchema = z.object({
  name: z.string().min(1),
  profile: DevelopmentContributorProfileSchema,
  rank: z.number().int().min(1),
  level: z.number().int().min(1).max(5),
}).strict();
export const TeamDevelopmentSubscriptionSchema = z.object({
  status: DevelopmentSubscriptionSchema.shape.status.optional(),
  startsAt: z.iso.datetime().optional(),
  nextPlan: DevelopmentPlanSchema.optional(),
  renews: z.boolean().optional(),
  paidCapacity: z.number().int().nonnegative(),
  allocatedCredits: z.number().int().nonnegative(),
  availableCredits: z.number().int().nonnegative(),
  checkoutUrl: z.url().optional(),
  optedIn: z.boolean(),
  profile: DevelopmentContributorProfileSchema.optional(),
}).strict();
