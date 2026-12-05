import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import { teamInvitations } from '@platfolio/teams/invitations';
import { bindProtectedOperation, type OperatorInput } from './protected-operation.ts';

type Invite = components['schemas']['Invite'];

export function invitationRoutes(contract: ProductContract, context: KernelContext, origin: string) {
  const invitations = teamInvitations(context.store, async (invitation, label) => {
    if (context.email.driver === 'none') return { error: 'Configure the installation email relay' };
    const link = new URL('/dashboard/invitations', origin);
    link.searchParams.set('invitationId', invitation.id);
    const result = await context.email.send({
      correlationId: invitation.id, to: [invitation.email], subject: 'You’re invited to a Platfolio team',
      text: [
        'You’re invited to join ' + (label ?? 'a Platfolio team') + ' as ' + invitation.role + '.',
        'Open ' + link.href + ' and sign in or create an account with ' + invitation.email + '.',
        'Verify the invited address, then accept the invitation in Platfolio.',
        'This invitation expires on ' + invitation.expiresAt + '.',
      ].join('\n\n'),
    });
    return result.accepted ? { receipt: result.providerId ?? result.messageId } : { error: 'The configured relay could not deliver the invitation' };
  });
  const proof = ({ operator }: OperatorInput) => ({ personId: operator.person.id,
    ...(operator.claims.emailVerified && operator.claims.email ? { email: operator.claims.email } : {}) });
  const page = ({ query }: OperatorInput) => ({
    ...(typeof query.limit === 'number' ? { limit: query.limit } : {}),
    ...(typeof query.cursor === 'string' ? { cursor: query.cursor } : {}),
  });
  const write = (input: OperatorInput, replacesId?: string) => invitations.write(
    String(input.path.teamId), input.operator.person.id, input.headers.get('Idempotency-Key')!, input.body as Invite, replacesId);
  return [
    bindProtectedOperation(contract, context, 'listInvitations', (input) => invitations.listOwn(proof(input), page(input))),
    bindProtectedOperation(contract, context, 'listTeamInvitations', (input) =>
      invitations.listTeam(String(input.path.teamId), input.operator.person.id, page(input))),
    bindProtectedOperation(contract, context, 'inviteMember', (input) => write(input)),
    bindProtectedOperation(contract, context, 'replaceInvitation', (input) => write(input, String(input.path.invitationId))),
    bindProtectedOperation(contract, context, 'revokeInvitation', ({ path, operator }) =>
      invitations.revoke(String(path.teamId), operator.person.id, String(path.invitationId))),
    bindProtectedOperation(contract, context, 'resendInvitation', ({ path, operator, headers }) =>
      invitations.resend(String(path.teamId), operator.person.id, String(path.invitationId), headers.get('Idempotency-Key')!)),
    bindProtectedOperation(contract, context, 'acceptInvitation', (input) =>
      invitations.accept(proof(input), String(input.path.invitationId))),
  ];
}
