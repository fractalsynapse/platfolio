import { createHash } from 'node:crypto';
import { z } from 'zod';

export const RegistryRepositorySchema = z.string().min(1).max(255)
  .regex(/^[a-z0-9]+(?:(?:[./]|__?|-+)[a-z0-9]+)*$/);

export const registryTeamNamespace = (team: string) => 'platfolio/' + createHash('sha256').update(team).digest('hex');

export const ManagedRegistryKeyInputSchema = z.strictObject({
  repository: RegistryRepositorySchema,
  access: z.enum(['pull', 'push_pull']),
  expiresAt: z.iso.datetime({ offset: true }),
});
export const ManagedRegistryKeySchema = ManagedRegistryKeyInputSchema.extend({
  id: z.uuid(),
  revokedAt: z.iso.datetime().optional(),
});
export const ManagedRegistryCredentialSchema = z.strictObject({
  key: ManagedRegistryKeySchema,
  username: z.uuid(),
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
export type ManagedRegistryKey = z.infer<typeof ManagedRegistryKeySchema>;
