import { InvalidCursor, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import { identifyOperator, type Operator } from './operator.ts';
import { describeProblem, productProblem } from './product-problem.ts';
import { declaredParameters, operationPath, validateParameters, type Groups } from './public-operations.ts';

type Reader = (personId: string, input: Groups, operator?: Operator) => Promise<
  | { status: 200 | 201 | 202; body: object; etag?: string; location?: string }
  | { status: 400 | 403 | 404 | 409 | 412 | 422 | 503; reason?: string }
>;

export function bindOperatorReader(contract: ProductContract, context: KernelContext, name: string, read: Reader) {
  const op = contract.operations.get(name);
  if (!op || op.method !== 'GET' || op.policy.effect !== 'read' || !op.security.includes('Operator')) {
    throw new Error(`${name} must declare an operator read`);
  }
  const parameters = declaredParameters(contract.api, op);

  async function call(personId: string, raw: Groups, operator?: Operator) {
    const checked = validateParameters(contract.api, parameters, raw);
    if (!checked.valid) return { status: 400, body: describeProblem(400, 'Check the ' + checked.name + ' parameter') };
    try {
      const result = await read(personId, checked.input, operator);
      if (!('body' in result)) return { status: result.status, body: describeProblem(result.status, result.reason) };
      if (!validateResponse(contract.api, name, result.status, result.body).ok) {
        return { status: 503, body: describeProblem(503) };
      }
      return result;
    } catch (error) {
      return error instanceof InvalidCursor
        ? { status: 400, body: describeProblem(400, 'Restart the list from its first page') }
        : { status: 503, body: describeProblem(503) };
    }
  }

  return {
    name, operation: op, path: operationPath(contract.base, op), call,
    async request(request: Request, input: Groups) {
      try {
        const identity = await identifyOperator(context, request);
        if (identity.status !== 200) return productProblem(identity.status);
        const reply = await call(identity.operator.person.id, input, identity.operator);
        return Response.json(reply.body, { status: reply.status, headers: {
          'Cache-Control': 'no-store', 'Content-Type': reply.status < 300 ? 'application/json' : 'application/problem+json',
          ...('etag' in reply && reply.etag ? { ETag: reply.etag } : {}),
          ...('location' in reply && reply.location ? { Location: reply.location } : {}),
        } });
      } catch {
        return productProblem(503);
      }
    },
  };
}
