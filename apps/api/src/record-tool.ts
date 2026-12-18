import { validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import { describeProblem, type ProductProblem } from './product-problem.ts';

type RecordResult = { status: 200 | 201 | 202; body: object } |
  { status: 403 | 404 | 409 | 412 | 422 | 503; reason?: string; code?: ProductProblem['code']; next?: ProductProblem['next'] };

export function bindRecordTool(contract: ProductContract, operationId: string,
  write: (args: Record<string, unknown>, personId: string) => Promise<RecordResult>, effect: 'record' | 'preview' | 'cancel' | 'retry' = 'record') {
  if (contract.operations.get(operationId)?.policy.effect !== effect) {
    throw new Error(operationId + ' must declare a ' + effect + ' operation');
  }
  return async (args: Record<string, unknown>, personId?: string) => {
    if (!personId) return { status: 403, body: describeProblem(403) };
    try {
      const reply = await write(args, personId);
      if (!('body' in reply)) return { status: reply.status, body: {
        ...describeProblem(reply.status, reply.reason, reply.code), ...(reply.next ? { next: reply.next } : {}),
      } };
      if (validateResponse(contract.api, operationId, reply.status, reply.body).ok) return reply;
    } catch {
      // Return the public failure shape without exposing persistence details.
    }
    return { status: 503, body: describeProblem(503) };
  };
}
