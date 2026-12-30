import type {World} from '../entities/world.ts';
import type {Model} from '../../nav/src/server/contracts.ts';
import {missing,ok,problem} from './response.ts';

export function acceptInvitation(w:World,invite:Model['Invitation']|undefined) {
  if (!invite || invite.address !== w.session.verifiedPrimaryEmail) return missing;
  if (invite.status !== 'pending') return problem(409, 'A new invitation is required.');
  const entry = w.directory.find(v => v.id === invite.teamId);
  if (!entry) return missing;
  invite.status = 'accepted';
  const joined = { ...entry, role: invite.role };
  w.teams.push(joined);
  w.members.set(joined.id, [{ id: w.session.subjectId, displayName: w.profile.displayName, role: invite.role },
    { id: 'sam', displayName: 'Sam Rivera', role: 'owner' }]);
  return ok(joined);
}
