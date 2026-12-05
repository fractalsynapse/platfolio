import { createHash } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { lastOwnerRequired, staleMembership, type TeamMember } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';
import { bindProtectedOperation, type OperatorInput } from './protected-operation.ts';

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const formatRevision = (revision: string) => '"' + revision + '"';

export function memberRoutes(contract: ProductContract, context: KernelContext) {
  const store = context.store;
  async function display(member: TeamMember): Promise<components['schemas']['Member']> {
    const person = await store.getPerson(member.personId);
    return { id: member.personId, role: member.role, displayName: person.ok && person.value.label
      ? person.value.label : member.role === 'owner' ? 'Team owner' : 'Team member' };
  }

  const mutate = (remove: boolean) => async (request: OperatorInput) => {
    const teamId = String(request.path.teamId);
    const memberId = String(request.path.memberId);
    const personId = request.operator.person.id;
    const acting = await store.getTeamMember(teamId, personId);
    if (!acting.ok) return { status: 404 as const };
    if (acting.value.role !== 'owner') return { status: 403 as const };
    const role = remove ? null : (request.body as components['schemas']['MemberChange']).role;
    const key = request.headers.get('Idempotency-Key');
    const revision = request.headers.get('If-Match');
    const result = await store.changeTeamMember(teamId, personId, memberId, role, {
      ...(revision ? { revision: revision.replace(/^"|"$/g, '') } : {}),
      ...(key ? { idempotency: { id: hash(['membership', personId, teamId, key]), contentHash: hash([memberId, role, revision]) } } : {}),
    });
    if (!result.ok) {
      if (result.code === 'not-found') return { status: 404 as const };
      const reason = result.code === 'conflict' ? result.reason : undefined;
      if (reason === lastOwnerRequired) return { status: 409 as const, reason, code: 'last_owner_required' as const };
      if (reason === staleMembership) return { status: 412 as const, reason };
      return { status: 409 as const, ...(reason ? { reason } : {}) };
    }
    return remove ? { status: 204 as const } : { status: 200 as const, body: await display(result.value) };
  };

  return [
    bindProtectedOperation(contract, context, 'listMembers', async ({ operator, path, query }) => {
      const teamId = String(path.teamId);
      if (!(await store.getTeamMember(teamId, operator.person.id)).ok) return { status: 404 };
      const members = (await store.listTeamMembers(teamId)).map((member) => ({ ...member, id: member.personId }));
      const page = paginateById(members, typeof query.limit === 'number' ? query.limit : 30,
        typeof query.cursor === 'string' ? query.cursor : undefined, ['members', teamId, operator.person.id]);
      return { status: 200, body: { ...page, items: await Promise.all(page.items.map(display)) } };
    }),
    bindProtectedOperation(contract, context, 'getMember', async ({ operator, path }) => {
      const teamId = String(path.teamId);
      if (!(await store.getTeamMember(teamId, operator.person.id)).ok) return { status: 404 };
      const snapshot = await store.readTeamMemberRevision(teamId, String(path.memberId));
      return snapshot ? { status: 200, body: await display(snapshot.member), etag: formatRevision(snapshot.revision) } : { status: 404 };
    }),
    bindProtectedOperation(contract, context, 'changeMemberRole', mutate(false)),
    bindProtectedOperation(contract, context, 'removeMember', mutate(true)),
  ];
}
