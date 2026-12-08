import { validateRequestBody, validateResponse } from '@platfolio/api-contract';
import { readBoundedBody } from '@platfolio/api-contract/avatars';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { workerProcessing } from '@platfolio/deployments/worker-processing';
import { productProblem } from './product-problem.ts';
import { operationPath } from './public-operations.ts';

export function bindWorkerProcessing(contract: ProductContract, reports: ReturnType<typeof workerProcessing>) {
  const name = 'recordWorkerProcessingReport';
  const operation = contract.operations.get(name)!;
  if (operation.method !== 'PUT' || operation.installation !== 'spoke' ||
    operation.security === 'undeclared' || operation.security.join() !== 'WorkerReportGrant') {
    throw new Error('Worker processing ingress requires a dedicated spoke report grant.');
  }
  return {
    method: operation.method, path: operationPath(contract.base, operation),
    async request(request: Request) {
      const authorization = request.headers.get('Authorization');
      const assignment = authorization?.startsWith('Bearer ') && reports.authenticate(authorization.slice(7));
      if (!assignment) return productProblem(401);
      let body: unknown;
      try {
        const bytes = await readBoundedBody(request.body, 1024);
        body = bytes && JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      } catch { return productProblem(400); }
      if (!validateRequestBody(contract.api, name, body).ok) return productProblem(400);
      try {
        const status = await reports.record(assignment, body as components['schemas']['WorkerProcessingReport']);
        if (status !== 200) return productProblem(status);
        const accepted = { accepted: true };
        return validateResponse(contract.api, name, status, accepted).ok
          ? Response.json(accepted, { headers: { 'Cache-Control': 'no-store' } }) : productProblem(503);
      } catch { return productProblem(503); }
    },
  };
}
