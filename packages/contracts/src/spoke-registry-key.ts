import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { InfraPlan } from './infra.ts';

export const RegistryRepositorySchema = z.string().min(1).max(255)
  .regex(/^[a-z0-9]+(?:(?:[./]|__?|-+)[a-z0-9]+)*$/);

export const RegistryUpstreamTargetSchema = z.strictObject({
  origin: z.url().max(300).refine((value) => {
    const url = URL.parse(value);
    return url?.origin === value && url.protocol === 'https:' && url.hostname.includes('.') &&
      !url.hostname.endsWith('.') && !url.hostname.endsWith('.internal');
  }),
  repository: RegistryRepositorySchema,
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
});
export const RegistryUpstreamAttachSchema = RegistryUpstreamTargetSchema.extend({
  encryptedHandoff: z.string().min(40).max(8192).regex(/^v1\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/),
});
export const RegistryUpstreamCredentialSchema = RegistryUpstreamTargetSchema.extend({
  username: z.string().min(1).max(128).regex(/^[^:\x00-\x1f\x7f]+$/u),
  password: z.string().min(1).max(1024).regex(/^[^\x00-\x1f\x7f]+$/u),
});
export const RegistryUpstreamSchema = RegistryUpstreamTargetSchema.extend({
  verifiedAt: z.iso.datetime(), providerVerifiedAt: z.iso.datetime().optional(),
});
export type RegistryUpstreamAttach = z.infer<typeof RegistryUpstreamAttachSchema>;
export type RegistryUpstream = z.infer<typeof RegistryUpstreamSchema>;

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
