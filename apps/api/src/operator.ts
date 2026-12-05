import type { Person, VerificationResult, VerifiedClaims } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';

export type Operator = { person: Person; claims: VerifiedClaims; credential: string };
type OperatorResult = { status: 200; operator: Operator } | { status: 401 | 403 | 503 };

export async function identifyOperator(context: KernelContext, request: Request): Promise<OperatorResult> {
  const token = request.headers.get('authorization')?.match(/^Bearer ([^\s,]+)$/i)?.[1];
  if (!token) return { status: 401 };
  const verified: VerificationResult & { person?: Person } = await context.identity.verifyUserAccessToken(token);
  if (!verified.ok) return { status: 401 };
  const { claims, person } = verified;
  if (person) return { status: 200, operator: { claims, person, credential: token } };
  if (!claims.scope.includes('platfolio.user')) return { status: 403 };
  const found = await context.store.resolvePerson({ issuer: claims.issuer, subject: claims.subject,
    ...(claims.displayName ? { label: claims.displayName } : {}) });
  if (!found.ok) return { status: 503 };
  return { status: 200, operator: { claims, person: found.value.person, credential: token } };
}
