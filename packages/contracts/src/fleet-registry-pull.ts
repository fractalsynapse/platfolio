import { z } from 'zod';
import { RegistryRepositorySchema, RegistryUpstreamTargetSchema, registryTeamNamespace } from './spoke-registry-key.ts';

export const fleetRegistryProfile = 'server-app-private-registry-v1' as const;
export const fleetRegistryCheckPath = '/internal/server-fleet-registry-pulls/check';
export const fleetRegistryUser = 'platfolio-fleet';
export const fleetRegistryToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const fleetRegistryImage = z.strictObject({
  repo: RegistryRepositorySchema,
  digest: RegistryUpstreamTargetSchema.shape.digest,
});
export const fleetRegistryImages = z.array(fleetRegistryImage).min(1).max(100);

export function fleetRegistryImageAt(origin: string, teamId: string, reference: string) {
  const [host, ...parts] = reference.split('/');
  if (host !== new URL(origin).host) return;
  const image = /^(?<repo>[^:@]+)(?::[A-Za-z0-9_][A-Za-z0-9_.-]{0,127})?@(?<digest>sha256:[0-9a-f]{64})$/.exec(parts.join('/'));
  const parsed = fleetRegistryImage.safeParse(image?.groups && { ...image.groups });
  if (!parsed.success || !parsed.data.repo.startsWith(registryTeamNamespace(teamId) + '/')) {
    throw new Error('Use a pinned image from this workspace registry');
  }
  return parsed.data;
}
