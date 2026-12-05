import { randomUUID } from 'node:crypto';
import { validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { Person, VerificationResult } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';

type Session = components['schemas']['Session'];
type Problem = components['schemas']['Problem'];

export function sessionReader(contract: ProductContract, context: KernelContext, installationId: string) {
  const operation = contract.operations.get('getSession');
  if (operation?.method !== 'GET' || operation.policy.scope !== 'person' || operation.policy.actor !== 'session') {
    throw new Error('getSession must be a declared person-scoped read');
  }

  return {
    path: contract.base + operation.path,
    async read(request: Request): Promise<Response> {
      const headers = { 'Cache-Control': 'no-store' };
      function problem(status: 401 | 403 | 503, code: Problem['code'], title: string) {
        return Response.json({ type: 'about:blank', status, code, title, requestId: randomUUID(), retryable: status === 503 },
          { status, headers: { ...headers, 'Content-Type': 'application/problem+json',
            ...(status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {}) } });
      }
      const token = request.headers.get('authorization')?.match(/^Bearer ([^\s,]+)$/i)?.[1];
      if (!token) return problem(401, 'authentication_required', 'Sign in to this installation');

      try {
        const identity: VerificationResult & { person?: Person } = await context.identity.verifyUserAccessToken(token);
        if (!identity.ok) return problem(401, 'authentication_required', 'Sign in to this installation');
        const { claims } = identity;
        const linkedPerson = identity.person;
        if (!linkedPerson && !claims.scope.includes('platfolio.user')) {
          return problem(403, 'permission_denied', 'This session does not grant operator access');
        }
        const result = linkedPerson ? { ok: true as const, value: { person: linkedPerson } } :
          await context.store.resolvePerson({ issuer: claims.issuer, subject: claims.subject });
        if (!result.ok) {
          console.warn('Unable to load the authenticated operator record', { problem: result.code });
          return problem(503, 'temporarily_unavailable', 'Platfolio could not resolve this account');
        }
        const session: Session = {
          installationId, subjectId: result.value.person.id, issuer: claims.issuer, expiresAt: claims.expiresAt,
          ...(claims.emailVerified && claims.email ? { verifiedPrimaryEmail: claims.email } : {}),
        };
        const checked = validateResponse(contract.api, operation.operationId, 200, session);
        if (!checked.ok) {
          console.warn('The authenticated operator record failed its response contract');
          return problem(503, 'temporarily_unavailable', 'Platfolio could not verify this session');
        }
        return Response.json(session, { headers });
      } catch (error) {
        console.warn('Unable to check the operator session', { reason: error instanceof Error ? error.name : 'unknown' });
        return problem(503, 'temporarily_unavailable', 'Platfolio could not resolve this account');
      }
    },
  };
}
