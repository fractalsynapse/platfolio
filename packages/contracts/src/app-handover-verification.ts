import { z } from 'zod';

const reportedCheck = z.enum(['confirmed', 'not-applicable']);
const checksSchema = z.strictObject({ checksums: z.literal(true), data: reportedCheck, identity: reportedCheck, health: z.literal(true) });

const submission = z.strictObject({
  archiveDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/), destination: z.string().min(1).max(160), checks: checksSchema,
});
export type AppHandoverVerificationInput = z.infer<typeof submission>;
export type AppHandoverVerification = AppHandoverVerificationInput & { recipientId: string; recordedAt: string };

export const appHandoverVerificationInput = (input: AppHandoverVerificationInput) => submission.safeParse(input);

export function appHandoverVerification(archiveDigest: string, destination: string, recipientId: string, checks: unknown, recordedAt: string) {
  const parsed = checksSchema.safeParse(checks);
  if (parsed.success) return { archiveDigest, destination, recipientId, checks: parsed.data, recordedAt };
}

export function sameHandoverVerification(record: AppHandoverVerification, input: AppHandoverVerificationInput) {
  return record.archiveDigest === input.archiveDigest && record.destination === input.destination &&
    record.checks.data === input.checks.data && record.checks.identity === input.checks.identity;
}
