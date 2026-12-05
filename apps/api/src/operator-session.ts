import { validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import { identifyOperator } from './operator.ts';
import { productProblem } from './product-problem.ts';

type Session = components['schemas']['Session'];
export function sessionReader(contract: ProductContract, context: KernelContext, installationId: string) {
  const operation = contract.operations.get('getSession');
  if (operation?.method !== 'GET' || operation.policy.scope !== 'person' || operation.policy.actor !== 'session') {
    throw new Error('getSession must be a declared person-scoped read');
  }

  return {
    path: contract.base + operation.path,
    async read(request: Request): Promise<Response> {
      const headers = { 'Cache-Control': 'no-store' };
      try {
        const result = await identifyOperator(context, request);
        if (result.status !== 200) return productProblem(result.status);
        const { claims, person } = result.operator;
        const session: Session = {
          installationId, subjectId: person.id, issuer: claims.issuer, expiresAt: claims.expiresAt,
          ...(claims.emailVerified && claims.email ? { verifiedPrimaryEmail: claims.email } : {}),
        };
        const checked = validateResponse(contract.api, operation.operationId, 200, session);
        if (!checked.ok) {
          console.warn('The authenticated operator record failed its response contract');
          return productProblem(503, 'Platfolio could not verify this session');
        }
        return Response.json(session, { headers });
      } catch (error) {
        console.warn('Unable to check the operator session', { reason: error instanceof Error ? error.name : 'unknown' });
        return productProblem(503, 'Platfolio could not resolve this account');
      }
    },
  };
}
