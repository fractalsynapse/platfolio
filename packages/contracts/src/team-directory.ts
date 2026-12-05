import type { Invitation, Team, TeamRole } from './persistence.ts';

export interface TeamPresentation {
  displayName: string;
  public: boolean;
  avatarUrl?: string;
  bio?: string;
  website?: string;
}

export interface TeamDirectoryEntry {
  team: Team;
  role: TeamRole;
  profile: TeamPresentation;
  revision: number;
}

export interface TeamSeed {
  id: string;
  name: string;
  personId: string;
  displayName?: string;
  requestHash?: string;
}

export interface TeamInvitationWrite {
  id: string;
  teamId: string;
  actorId: string;
  address: string;
  role: TeamRole;
  replacesId?: string;
}

export interface TeamMemberChangeProof {
  revision?: string;
  idempotency?: { id: string; contentHash: string };
}

export interface TeamProfileUpdate {
  teamId: string;
  actorId: string;
  profile: TeamPresentation;
  revision: number;
  proof: { id: string; contentHash: string };
}

export const staleTeamProfile = 'This team profile changed. Refresh and review it again.';

export const staleMembership = 'This membership changed. Refresh and review it again.';
export const lastOwnerRequired = 'The team needs at least one owner.';

export function pendingTeamInvitation(input: TeamInvitationWrite, now: string): Invitation {
  return {
    id: input.id, teamId: input.teamId, email: input.address.trim().toLowerCase(), role: input.role,
    state: 'pending', invitedBy: input.actorId, createdAt: now,
    expiresAt: new Date(Date.parse(now) + 14 * 86_400_000).toISOString(),
  };
}

export function initialTeamPresentation(team: Pick<Team, 'name'>, displayName?: string): TeamPresentation {
  return { displayName: displayName ?? team.name, public: false };
}
