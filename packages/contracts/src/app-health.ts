import { z } from 'zod';

export const AppHealthExecutionSchema = z.strictObject({
  result: z.enum(['verified', 'failed', 'changed', 'unconfirmed']), observedAt: z.iso.datetime(),
  sampledAt: z.iso.datetime().optional(),
});
export type AppHealthExecution = z.infer<typeof AppHealthExecutionSchema>;
