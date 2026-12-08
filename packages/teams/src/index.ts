import { createHash } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import { staleTeamProfile, type Store, type TeamDirectoryEntry } from '@platfolio/contracts';

export { teamActivity } from './activity.ts';

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
type Team = components['schemas']['Team'];
type TeamCreate = components['schemas']['TeamCreate'];
type TeamResult =
  | { status: 200 | 201; body: Team | components['schemas']['TeamPage']; etag?: string; location?: string }
  | { status: 403 | 404 | 409 | 412 | 422; reason?: string };

function display({ team, role, profile }: TeamDirectoryEntry): Team {
  return { id: team.id, slug: team.name, displayName: profile.displayName, role,
    profile: { handle: team.name, ...profile } };
}

export function teamDirectory(store: Pick<Store, 'readTeamDirectory' | 'seedInstallationTeam' | 'updateTeamPresentation'>) {
  return {
    async list(personId: string, query: { cursor?: string; limit?: number }): Promise<TeamResult> {
      const available = await store.readTeamDirectory(personId);
      return { status: 200, body: paginateById(available.map(display), query.limit ?? 30, query.cursor, ['teams', personId]) };
    },
    async get(personId: string, address: { id: string } | { slug: string }): Promise<TeamResult> {
      const available = await store.readTeamDirectory(personId);
      const entry = available.find(({ team }) => 'id' in address ? team.id === address.id : team.name === address.slug);
      return entry ? { status: 200, body: display(entry), etag: `"team-${entry.revision}"` } : { status: 404 };
    },
    async create(personId: string, input: TeamCreate, idempotencyKey: string): Promise<TeamResult> {
      const displayName = input.displayName.trim();
      if (!displayName) return { status: 422, reason: 'Enter a team name' };
      const id = 'team-' + hash([personId, idempotencyKey]);
      const result = await store.seedInstallationTeam({
        id, name: input.slug, personId, displayName, requestHash: hash([input.slug, displayName]),
      });
      if (!result.ok) return { status: 409, reason: 'This team address or request key is already in use' };
      const available = await store.readTeamDirectory(personId);
      const entry = available.find(({ team }) => team.id === id);
      return entry ? { status: 201, body: display(entry), location: '/dashboard/teams/' + encodeURIComponent(result.value.name) } : { status: 404 };
    },
    async update(personId: string, teamId: string, input: components['schemas']['TeamSettings'],
      idempotencyKey: string, etag: string): Promise<TeamResult> {
      const known = (await store.readTeamDirectory(personId)).find(({ team }) => team.id === teamId);
      if (!known) return { status: 404 };
      if (known.role !== 'owner') return { status: 403 };
      const { handle, ...profile } = input.profile;
      const name = input.displayName.trim();
      if (handle !== known.team.name || !name || name !== profile.displayName.trim()) {
        return { status: 422, reason: 'Use the team’s existing address and one display name' };
      }
      const expected = /^"team-(\d+)"$/.exec(etag)?.[1];
      if (!expected) return { status: 412, reason: staleTeamProfile };
      const result = await store.updateTeamPresentation({ teamId, actorId: personId, profile: { ...profile, displayName: name },
        revision: Number(expected), proof: { id: hash(['team-profile', personId, teamId, idempotencyKey]), contentHash: hash([etag, profile]) } });
      if (!result.ok) {
        if (result.code === 'not-found') return { status: 404 };
        if (result.code === 'conflict' && result.reason === staleTeamProfile) return { status: 412, reason: staleTeamProfile };
        return { status: 409, reason: 'This request conflicts with a previous team settings change' };
      }
      return { status: 200, body: display(result.value), etag: `"team-${result.value.revision}"` };
    },
  };
}
