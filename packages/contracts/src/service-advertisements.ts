import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { ServiceDraftInputSchema } from './service-drafts.ts';

const identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/);
export const ServiceAdvertisementSchema = ServiceDraftInputSchema.omit({ publicDescription: true }).extend({
  serviceId: identifier, description: z.string().min(1).max(2000), audience: z.enum(['public', 'allowed_teams']),
  availability: z.enum(['connect_running', 'deploy_release']), releaseId: identifier.optional(),
}).refine(({ audience, allowedHubTeamIds, availability, releaseId }) =>
  (audience === 'allowed_teams') === Boolean(allowedHubTeamIds?.length) && (availability === 'deploy_release') === Boolean(releaseId));

export type ServiceAdvertisement = z.infer<typeof ServiceAdvertisementSchema>;
export function projectServiceAdvertisement({ serviceId: id, name, version, capability, audience, availability, releaseId }: ServiceAdvertisement) {
  return { id, name, version, capability, audience, availability, publicationState: 'published' as const,
    ...(releaseId ? { releaseId } : {}) };
}
export type ServiceEnrollment = { spokeId: string; hubTeamId: string; registryDigest: string };
type Receipt = { status: 'published'; advertisement: ServiceAdvertisement } | { status: 'hidden' | 'conflict' };
export interface ServiceAdvertisements {
  publish(enrollment: ServiceEnrollment, input: ServiceAdvertisement): Promise<Receipt>;
  forEnrollment(enrollment: ServiceEnrollment): Promise<ServiceAdvertisement[] | undefined>;
  forTeams(teamIds: readonly string[]): Promise<ServiceAdvertisement[]>;
}
export type MarketplaceServiceLink = { teamId: string; disconnected: boolean; registryDigest?: string };

export function memoryServiceAdvertisements(link: (id: string) => MarketplaceServiceLink | undefined): ServiceAdvertisements {
  const published = new Map<string, { spokeId: string; teamId: string; advertisement: ServiceAdvertisement }>();
  const authenticated = (enrollment: ServiceEnrollment) => {
    const saved = link(enrollment.spokeId);
    return saved && !saved.disconnected && saved.teamId === enrollment.hubTeamId && saved.registryDigest === enrollment.registryDigest;
  };
  const forTeams = async (teamIds: readonly string[]) => [...published.values()].flatMap(({ spokeId, teamId, advertisement }) => {
    const saved = link(spokeId);
    return saved && !saved.disconnected && saved.registryDigest && (advertisement.audience === 'public' || teamIds.includes(teamId) ||
      advertisement.allowedHubTeamIds?.some((team) => teamIds.includes(team))) ? [structuredClone(advertisement)] : [];
  });
  return {
    forTeams,
    async forEnrollment(enrollment) {
      if (authenticated(enrollment)) return forTeams([enrollment.hubTeamId]);
    },
    async publish(enrollment, input) {
      if (!authenticated(enrollment)) return { status: 'hidden' };
      const { spokeId, hubTeamId } = enrollment;
      const advertisement = ServiceAdvertisementSchema.parse(input);
      const prior = published.get(advertisement.serviceId);
      if (prior && (prior.spokeId !== spokeId || prior.teamId !== hubTeamId)) return { status: 'hidden' };
      if (prior && !isDeepStrictEqual(prior.advertisement, advertisement)) return { status: 'conflict' };
      published.set(advertisement.serviceId, { spokeId, teamId: hubTeamId, advertisement: structuredClone(advertisement) });
      return { status: 'published', advertisement: structuredClone(advertisement) };
    },
  };
}
