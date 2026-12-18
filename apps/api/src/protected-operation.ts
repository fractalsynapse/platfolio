import { InvalidCursor, validateAgainst, validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import { identifyOperator, type Operator } from './operator.ts';
import { productProblem, type ProductProblem } from './product-problem.ts';
import { declaredParameters, operationPath, validateParameters, type Groups } from './public-operations.ts';

type ProtectedResult =
  | { status: 200 | 201 | 202; body: object; location?: string; etag?: string }
  | { status: 204 }
  | { status: 400 | 401 | 403 | 404 | 409 | 412 | 422 | 429 | 503; reason?: string; code?: ProductProblem['code']; next?: ProductProblem['next'] };

export interface OperatorInput extends Groups {
  operator: Operator;
  body: unknown;
  headers: Headers;
}

export function bindProtectedOperation(
  contract: ProductContract, context: KernelContext, name: string,
  handle: (input: OperatorInput) => Promise<ProtectedResult>,
  decode?: (request: Request) => Promise<unknown>,
) {
  const op = contract.operations.get(name);
  if (!op || !op.security.includes('Operator') && !op.security.includes('InteractiveOperator')) {
    throw new Error(name + ' must declare operator authorization');
  }
  const parameters = declaredParameters(contract.api, op);
  const headers = parameters.filter(({ in: place }) => place === 'header');
  const target = parameters.filter(({ in: place }) => place !== 'header');
  const schema = contract.api.paths[op.path][op.method.toLowerCase()];
  return {
    method: op.method,
    path: operationPath(contract.base, op),
    async request(request: Request, raw: Groups) {
      try {
        const identity = await identifyOperator(context, request);
        if (identity.status !== 200) return productProblem(identity.status);
        if (op.security.includes('InteractiveOperator') && identity.operator.claims.clientId !== 'platfolio-web') {
          return productProblem(403, 'Open this action in the Platfolio workspace');
        }
        const params = validateParameters(contract.api, target, raw);
        if (!params.valid) return productProblem(400, 'Check the ' + params.name + ' parameter');
        for (const header of headers) {
          const value = request.headers.get(header.name);
          if (value === null && !header.required) continue;
          if (!validateAgainst(contract.api, header.schema, value).ok) return productProblem(400, 'Check the ' + header.name + ' header');
        }
        const body: unknown = schema.requestBody
          ? await (decode ? decode(request) : request.json()).catch(() => null) : undefined;
        if (schema.requestBody && (decode ? body === null : !validateRequestBody(contract.api, name, body).ok)) {
          return productProblem(400, 'Check the submitted details');
        }
        const response = await handle({ ...params.input, body, headers: request.headers, operator: identity.operator });
        if (response.status === 204) return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
        if (!('body' in response)) return productProblem(response.status, response.reason, response.code, response.next);
        if (!validateResponse(contract.api, name, response.status, response.body).ok) return productProblem(503);
        return Response.json(response.body, { status: response.status, headers: {
          'Cache-Control': 'no-store',
          ...(response.location ? { Location: response.location } : {}),
          ...(response.etag ? { ETag: response.etag } : {}),
        } });
      } catch (error) {
        return error instanceof InvalidCursor ? productProblem(400, 'Restart the list from its first page') : productProblem(503);
      }
    },
  };
}
