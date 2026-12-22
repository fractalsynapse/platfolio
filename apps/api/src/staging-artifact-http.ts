import type { RequestListener } from 'node:http';
import type { ProductContract } from '@platfolio/api-contract/product';
import { matchPath } from '@platfolio/kernel';

const artifactOperations = [
  'importStagingIntegrationCandidate',
  'decideStagingIntegrationCandidate',
  'downloadSharedServerFleetUpdateArtifact',
];

export function withStagingArtifactTimeout(contract: ProductContract, listener: RequestListener): RequestListener {
  const routes = artifactOperations.flatMap(name => {
    const operation = contract.operations.get(name);
    return operation ? [{ method: operation.method, path: contract.base + operation.path }] : [];
  });
  return (request, response) => {
    const path = request.url?.split('?', 1)[0] ?? '';
    if (routes.some(route => route.method === request.method && matchPath(route.path, path) !== null)) {
      // Verification can read several large assets before the first response byte.
      // Keep the ordinary listener's idle deadline for other requests.
      response.setTimeout(145_000);
    }
    listener(request, response);
  };
}
