import { keycloakEmails } from '@platfolio/accounts/email';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import { bindProtectedOperation } from './protected-operation.ts';

export function accountEmailRoutes(contract: ProductContract, context: KernelContext, settings: { issuer: string; jwksUri?: string }) {
  const { issuer, jwksUri } = settings;
  const backchannel = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(issuer).hostname) && jwksUri
    ? new URL(jwksUri).origin : undefined;
  const emails = keycloakEmails({ issuer, ...(backchannel ? { backchannel } : {}) });
  const register = (name: string, run: (input: Parameters<Parameters<typeof bindProtectedOperation>[3]>[0], owner: string,
    credential: string) => ReturnType<typeof emails.list>) =>
    bindProtectedOperation(contract, context, name, (input) => {
      const { claims, person, credential } = input.operator;
      return claims.issuer === issuer && claims.clientId === 'platfolio-web'
        ? run(input, person.id, credential) : Promise.resolve({ status: 403, reason: 'Open account settings in this installation' });
    });
  return [
    register('listEmails', ({ query }, owner, credential) =>
      emails.list(owner, credential, Number(query.limit ?? 25), typeof query.cursor === 'string' ? query.cursor : undefined)),
    register('addEmail', ({ body }, owner, credential) =>
      emails.add(owner, credential, (body as components['schemas']['EmailWrite']).address)),
    register('removeEmail', ({ path }, owner, credential) => emails.change(owner, credential, String(path.emailId), 'remove')),
    register('setPrimaryEmail', ({ path }, owner, credential) => emails.change(owner, credential, String(path.emailId), 'make-primary')),
    register('confirmEmailVerification', ({ path, body }, owner, credential) =>
      emails.change(owner, credential, String(path.emailId), 'verify', (body as components['schemas']['EmbedSessionRequest']).handoff)),
    register('sendEmailVerification', ({ path }, owner, credential) => emails.verification(owner, credential, String(path.emailId))),
    register('sendPasswordReset', (_, owner, credential) => emails.passwordReset(owner, credential)),
  ];
}
