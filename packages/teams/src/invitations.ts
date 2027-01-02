import { createHash } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import { normaliseEmail, type Invitation, type Store } from '@platfolio/contracts';
import { teamDirectory } from './index.ts';

type Invite = components['schemas']['Invite'];
type InvitationView = components['schemas']['Invitation'];
type Proof = { personId: string; email?: string };
type PageOptions = { cursor?: string; limit?: number };
type InvitationStore = Pick<Store, 'readTeamDirectory' | 'readTeamPresentation' | 'seedInstallationTeam' | 'writeTeamInvitation' | 'setInvitationEmailResult' |
  'listInvitations' | 'findInvitationsForEmail' | 'getInvitation' | 'acceptInvitation' | 'revokeInvitation' | 'claimInvitationResend' | 'updateTeamPresentation'>;
type Result = { status: 200 | 201; body: InvitationView | components['schemas']['InvitationPage'] | components['schemas']['Team']; location?: string } |
  { status: 204 | 403 | 404 | 409 | 422 | 503; reason?: string };

function project(invitation: Invitation, teamDisplayName?: string): InvitationView {
  return { id: invitation.id, teamId: invitation.teamId, address: invitation.email, role: invitation.role,
    status: invitation.state, invitedAt: invitation.createdAt, expiresAt: invitation.expiresAt,
    delivery: invitation.emailReceipt ? 'sent' : invitation.emailError ? 'failed' : 'queued',
    ...(teamDisplayName ? { teamDisplayName } : {}) };
}

export function teamInvitations(
  store: InvitationStore,
  deliver: (invitation: Invitation, teamDisplayName?: string) => Promise<{ receipt?: string; error?: string }>,
) {
  const directory = teamDirectory(store);

  async function notify(invitation: Invitation) {
    const label = (await store.readTeamPresentation(invitation.teamId))?.displayName;
    const result = await deliver(invitation, label).catch(() => ({ error: 'Mail could not be sent' }));
    const stored = await store.setInvitationEmailResult(invitation.id, result);
    return project(stored.ok ? stored.value : invitation, label);
  }

  async function authorizedInvitation(teamId: string, personId: string, invitationId: string) {
    const team = await directory.get(personId, { id: teamId });
    if (!('body' in team) || !('role' in team.body) || team.body.role !== 'owner') return;
    const found = await store.getInvitation(invitationId);
    if (!found.ok || found.value.teamId !== teamId) return;
    return found.value;
  }

  return {
    async listOwn(proof: Proof, options: PageOptions): Promise<Result> {
      const items = proof.email ? await store.findInvitationsForEmail(proof.email) : [];
      const page = paginateById(items, options.limit ?? 30, options.cursor, ['my-invitations', proof.personId]);
      const projected = await Promise.all(page.items.map(async (item) =>
        project(item, (await store.readTeamPresentation(item.teamId))?.displayName)));
      return { status: 200, body: { ...page, items: projected } };
    },
    async listTeam(teamId: string, personId: string, options: PageOptions): Promise<Result> {
      const team = await directory.get(personId, { id: teamId });
      if (!('body' in team) || !('role' in team.body) || team.body.role !== 'owner') return { status: 404 };
      const items = await store.listInvitations(teamId);
      const scopedName = team.body.displayName;
      return { status: 200, body: paginateById(items.map((item) => project(item, scopedName)),
        options.limit ?? 30, options.cursor, ['team-invitations', teamId, personId]) };
    },
    async write(teamId: string, personId: string, key: string, body: Invite, replacesId?: string): Promise<Result> {
      const id = 'inv-' + createHash('sha256').update(JSON.stringify([personId, teamId, key])).digest('hex');
      const written = await store.writeTeamInvitation({ id, teamId, actorId: personId, address: body.address, role: body.role,
        ...(replacesId ? { replacesId } : {}) });
      if (!written.ok) return written.code === 'not-found' ? { status: 404 } : { status: 409, reason: written.reason };
      const { invitation, created } = written.value;
      const view = created ? await notify(invitation) :
        project(invitation, (await store.readTeamPresentation(teamId))?.displayName);
      return { status: 201, body: view, location: '/api/v2/teams/' + encodeURIComponent(teamId) + '/invitations' };
    },
    async revoke(teamId: string, personId: string, id: string): Promise<Result> {
      const found = await authorizedInvitation(teamId, personId, id);
      if (!found) return { status: 404 };
      const result = await store.revokeInvitation(found.id);
      return result.ok ? { status: 204 } : { status: 409, reason: 'This invitation cannot be withdrawn' };
    },
    async resend(teamId: string, personId: string, id: string, key: string): Promise<Result> {
      const found = await authorizedInvitation(teamId, personId, id);
      if (!found) return { status: 404 };
      if (found.state !== 'pending' || Date.parse(found.expiresAt) <= Date.now()) return { status: 409, reason: 'Send a new invitation after expiry' };
      const actionId = createHash('sha256').update(JSON.stringify([personId, teamId, id, key])).digest('hex');
      const claimed = await store.claimInvitationResend({ id: actionId, invitationId: id, teamId, actorId: personId });
      return { status: 200, body: claimed ? await notify(found) : project(found, (await store.readTeamPresentation(teamId))?.displayName) };
    },
    async accept(proof: Proof, id: string): Promise<Result> {
      if (!proof.email) return { status: 403, reason: 'Verify the invited email address before accepting' };
      const found = await store.getInvitation(id);
      if (!found.ok || normaliseEmail(proof.email) !== found.value.email) return { status: 404 };
      if (found.value.acceptedBy !== proof.personId) {
        const accepted = await store.acceptInvitation(id, proof.personId);
        if (!accepted.ok) {
          const latest = await store.getInvitation(id);
          if (!latest.ok || latest.value.acceptedBy !== proof.personId) return { status: 409, reason: 'This invitation can no longer be accepted' };
        }
      }
      const team = await directory.get(proof.personId, { id: found.value.teamId });
      return 'body' in team && 'slug' in team.body ? { status: 200, body: team.body } : { status: 404 };
    },
  };
}
