import { z } from 'zod';
import { ServiceIdentityProviderCommandSchema } from '../../../contracts/src/service-binding-peer.ts';

const [read, configure] = ServiceIdentityProviderCommandSchema.options;
const bootstrapUser = z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/);

// Managed setup is an owner-operated spoke command. The hosting plugin still receives its existing contract.
export const managedIdentityCommand = z.strictObject({ action: z.literal('service-identity-provisioning'), body: z.discriminatedUnion('action', [
  read.extend({ bootstrapUser }),
  configure.omit({ encryptedHandoff: true }).extend({ action: z.literal('provision'), bootstrapUser,
    branded: z.literal(true).optional(), smtpHandoff: configure.shape.encryptedHandoff.optional() }),
]) });
export type ManagedIdentityCommand = z.infer<typeof managedIdentityCommand>['body'];

export const serviceRealmMail = z.strictObject({ host: z.hostname(), port: z.number().int().min(1).max(65535),
  from: z.email(), user: z.string().min(1).max(320).regex(/^[^\r\n]+$/), password: z.string().min(1).max(1024).regex(/^[^\r\n]+$/),
  transport: z.enum(['tls', 'starttls']) });
