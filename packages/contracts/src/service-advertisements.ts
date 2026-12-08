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
export type PublishedServiceAdvertisement = { spokeId: string; teamId: string; advertisement: ServiceAdvertisement };
export function serviceAdvertisementVisible({ teamId, advertisement }: PublishedServiceAdvertisement, teams: readonly string[]) {
  return advertisement.audience === 'public' || teams.includes(teamId) ||
    advertisement.allowedHubTeamIds?.some((team) => teams.includes(team)) === true;
}
type Receipt = { status: 'published'; advertisement: ServiceAdvertisement } | { status: 'hidden' | 'conflict' };
export interface ServiceAdvertisements {
  publish(enrollment: ServiceEnrollment, input: ServiceAdvertisement): Promise<Receipt>;
  withdraw(enrollment: ServiceEnrollment, serviceId: string): Promise<ServiceAdvertisement | undefined>;
  forEnrollment(enrollment: ServiceEnrollment): Promise<PublishedServiceAdvertisement[] | undefined>;
  forTeams(teamIds: readonly string[]): Promise<PublishedServiceAdvertisement[]>;
}
export type MarketplaceServiceLink = { teamId: string; disconnected: boolean; registryDigest?: string };

export function memoryServiceAdvertisements(link: (id: string) => MarketplaceServiceLink | undefined): ServiceAdvertisements & {
  publication(id: string): Promise<PublishedServiceAdvertisement | undefined>;
} {
  const published = new Map<string, PublishedServiceAdvertisement>();
  const retired = new Set<string>();
  const authenticated = (enrollment: ServiceEnrollment) => {
    const saved = link(enrollment.spokeId);
    return saved && !saved.disconnected && saved.teamId === enrollment.hubTeamId && saved.registryDigest === enrollment.registryDigest;
  };
  const forTeams = async (teamIds: readonly string[]) => [...published.values()].flatMap((record) => {
    const saved = link(record.spokeId);
    return saved && !saved.disconnected && saved.registryDigest && !retired.has(record.advertisement.serviceId) &&
      serviceAdvertisementVisible(record, teamIds) ? [structuredClone(record)] : [];
  });
  return {
    async publication(id) { if (!retired.has(id)) return structuredClone(published.get(id)); },
    forTeams,
    async withdraw(enrollment, id) {
      const record = published.get(id);
      if (!authenticated(enrollment) || record?.spokeId !== enrollment.spokeId || record.teamId !== enrollment.hubTeamId) return;
      retired.add(id);
      return structuredClone(record.advertisement);
    },
    async forEnrollment(enrollment) {
      if (authenticated(enrollment)) return forTeams([enrollment.hubTeamId]);
    },
    async publish(enrollment, input) {
      if (!authenticated(enrollment)) return { status: 'hidden' };
      const { spokeId, hubTeamId } = enrollment;
      const advertisement = ServiceAdvertisementSchema.parse(input);
      const prior = published.get(advertisement.serviceId);
      if (prior && (prior.spokeId !== spokeId || prior.teamId !== hubTeamId)) return { status: 'hidden' };
      if (prior && (retired.has(advertisement.serviceId) || !isDeepStrictEqual(prior.advertisement, advertisement))) return { status: 'conflict' };
      published.set(advertisement.serviceId, { spokeId, teamId: hubTeamId, advertisement: structuredClone(advertisement) });
      return { status: 'published', advertisement: structuredClone(advertisement) };
    },
  };
}
