import { validateAgainst, validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { projectRelease } from '@platfolio/catalog';
import { MarketplaceOrderSchema, matchesMarketplaceRelease, type Store } from '@platfolio/contracts';
import { marketplaceAcquisitionPath, verifyMarketplaceAcquisition } from '@platfolio/workspaces/marketplace-enrollment';
import type { loadStagingPlatform } from './staging-platform.ts';
import { productProblem } from './product-problem.ts';
import { declaredParameters, operationPath } from './public-operations.ts';

type AcquisitionStore = Pick<Store, 'verifyMarketplaceCredential' | 'readMarketplaceCatalogPublications' |
  'hasMarketplaceAcquisition' | 'getMarketplaceOrder' | 'acquireMarketplacePlatformRelease'>;

export function bindMarketplaceAcquisitionBridge(contract: ProductContract, { store }: { store: AcquisitionStore },
  secret: string, origin: string, preview?: () => ReturnType<typeof loadStagingPlatform>) {
  const name = 'issueSpokeReceipt';
  const operation = contract.operations.get(name)!;
  const path = operationPath(contract.base, operation);
  if (path !== marketplaceAcquisitionPath || operation.method !== 'POST' || !operation.security.includes('InstallationGrant')) {
    throw new Error('Marketplace acquisition must match the installation bridge contract');
  }
  const idempotency = declaredParameters(contract.api, operation).find(({ in: place, name }) =>
    place === 'header' && name === 'Idempotency-Key')!;
  return {
    method: operation.method, path,
    async request(request: Request) {
      const authorization = request.headers.get('authorization');
      if (!authorization?.startsWith('Bearer ')) return productProblem(401);
      const requestKey = request.headers.get('Idempotency-Key');
      const body: unknown = await request.json().catch(() => null);
      if (!requestKey || !validateAgainst(contract.api, idempotency.schema, requestKey).ok ||
          !validateRequestBody(contract.api, name, body).ok) return productProblem(400);
      const input = body as components['schemas']['Acquire'];
      const grant = verifyMarketplaceAcquisition(secret, origin, authorization.slice(7), { ...input, requestKey });
      if (!grant) return productProblem(401);
      try {
        if (!await store.verifyMarketplaceCredential(grant.spokeId, grant.registryDigest)) return productProblem(404);
        let publication = (await store.readMarketplaceCatalogPublications()).find(({ releaseId }) => releaseId === input.releaseId);
        if (!publication) {
          const scoped = await preview?.();
          if (scoped?.spokeId === grant.spokeId && scoped.teamId === grant.hubTeamId &&
              scoped.publication.releaseId === input.releaseId) publication = scoped.publication;
        }
        if (!publication) return productProblem(404);
        const release = projectRelease(publication);
        const { descriptor } = publication;
        const selection = { platformId: descriptor.platformId, version: descriptor.version, descriptorDigest: release.pin.digest.slice(7) };
        if (publication.visibility === 'retired' && !await store.hasMarketplaceAcquisition(grant.spokeId, grant.registryDigest, selection)) {
          return productProblem(404);
        }
        let coverageUntil: string | undefined;
        if (input.orderId) {
          if (!MarketplaceOrderSchema.shape.id.safeParse(input.orderId).success) return productProblem(404);
          const order = (await store.getMarketplaceOrder(grant.hubTeamId, input.orderId))?.order;
          if (!order || order.quote.offer.kind !== 'release' || !matchesMarketplaceRelease(order.quote.offer.release, selection)) {
            return productProblem(404);
          }
          if (order.fulfillment.state !== 'fulfilled' || !['paid', 'partially-refunded'].includes(order.payment)) {
            return productProblem(409, 'The order must be paid and fulfilled before using it for this release.');
          }
          coverageUntil = order.fulfillment.through;
        }
        const acquired = await store.acquireMarketplacePlatformRelease(grant.spokeId, grant.registryDigest, selection,
          descriptor.bundle?.offer === 'maintenance');
        if (!acquired || acquired.teamId !== grant.hubTeamId) {
          return productProblem(409, 'Check that this marketplace connection still grants access to the release.');
        }
        const receipt: components['schemas']['Receipt'] = { ...acquired, releaseId: release.id, pin: release.pin,
          ...(input.orderId ? { orderId: input.orderId } : {}), ...(coverageUntil ? { coverageUntil } : {}),
          ...(release.sourceMaterials ? { sourceMaterials: release.sourceMaterials } : {}) };
        if (!validateResponse(contract.api, name, 200, receipt).ok) return productProblem(503);
        return Response.json(receipt, { headers: { 'Cache-Control': 'no-store' } });
      } catch { return productProblem(503); }
    },
  };
}
