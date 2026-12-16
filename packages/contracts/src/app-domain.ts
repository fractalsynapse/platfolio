import { z } from 'zod';
import { AppDeploymentServiceSchema } from './app-deployment.ts';
import { HostedCustomDomainSchema } from './infra.ts';

const hostname = z.string().min(1).max(253);
const resourceId = z.string().min(1).max(160);
const probePath = z.string().min(1).max(256).regex(/^\/(?!\/)[^\u0000-\u0020\u007f#\\]*$/);
export const AppDomainCommandSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('list') }),
  z.strictObject({ action: z.literal('health'), path: probePath }),
  z.strictObject({ action: z.literal('attach'), hostname }),
  z.strictObject({ action: z.literal('detach'), hostname, domainId: resourceId }),
]);
export type AppDomainCommand = z.infer<typeof AppDomainCommandSchema>;
export const AppDomainServiceSchema = AppDeploymentServiceSchema.extend({
  port: z.number().int().min(1).max(65535),
  healthPath: probePath.optional(),
});
export type AppDomainService = z.infer<typeof AppDomainServiceSchema>;
export const AppDomainOutcomeSchema = z.enum(['observed', 'not-available', 'changed', 'unconfirmed']);
export const ObservedAppDomainsSchema = z.strictObject({
  outcome: AppDomainOutcomeSchema,
  domains: HostedCustomDomainSchema.extend({
    id: resourceId,
    endpoint: z.enum(['pending', 'verified', 'failed']),
  }).array().max(100),
  observedAt: z.iso.datetime(),
  activeDeploymentId: resourceId.optional(),
  address: z.strictObject({ url: z.url().startsWith('https://'), https: z.enum(['pending', 'ready', 'failed']) }).optional(),
  endpoint: z.enum(['verified', 'failed']).optional(),
});
export type ObservedAppDomains = z.infer<typeof ObservedAppDomainsSchema>;
export const AppDomainExecutionSchema = z.strictObject({
  outcome: AppDomainOutcomeSchema, observedAt: z.iso.datetime(),
  managedDns: z.enum(['verified', 'pending']).optional(),
});
export type AppDomainExecution = z.infer<typeof AppDomainExecutionSchema>;
