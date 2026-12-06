import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { InfraPlan } from './infra.ts';

export const RegistryRepositorySchema = z.string().min(1).max(255)
  .regex(/^[a-z0-9]+(?:(?:[./]|__?|-+)[a-z0-9]+)*$/);

export const registryTeamNamespace = (team: string) => 'platfolio/' + createHash('sha256').update(team).digest('hex');
export const registryBuildNamespace = (team: string, app: string) => registryTeamNamespace(team) + '/projects/' + app;
export const buildImageName = ({ repository, digest }: { repository: string; digest: string }) => repository + ':sha-' + digest.slice(7);

export const SpokeBuildArtifactSchema = z.strictObject({
  service: z.string().min(1).max(80), digest: z.string().regex(/^sha256:[a-f0-9]{64}$/), repository: RegistryRepositorySchema,
  mediaType: z.string().min(1).max(160).optional(),
});
export const SpokeBuildImagesSchema = z.strictObject({
  app: z.string().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), artifacts: SpokeBuildArtifactSchema.array().min(1).max(100),
});
export type SpokeBuildImages = z.infer<typeof SpokeBuildImagesSchema>;
export const SpokeVerifiedBuildSchema = z.strictObject({
  verifiedAt: z.iso.datetime(),
  artifacts: SpokeBuildArtifactSchema.extend({ repository: z.string().min(1).max(256), mediaType: z.string().min(1).max(160) })
    .array().min(1).max(100),
});
export type SpokeVerifiedBuild = z.infer<typeof SpokeVerifiedBuildSchema>;

export function buildImagesMatchPlan(plan: InfraPlan, environment: string, images: SpokeVerifiedBuild['artifacts']) {
  const selected = plan.environments[0];
  return plan.environments.length === 1 && selected?.name === environment && images.every((image) =>
    selected.services.some((service) => service.name === image.service && service.image === buildImageName(image) && service.digest === image.digest));
}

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
