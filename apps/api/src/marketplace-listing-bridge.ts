import { validateAgainst, validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import { marketplaceListingPaths, marketplaceListingTarget, verifyMarketplaceListingDecision, type MarketplaceListingOperation } from '@platfolio/workspaces/marketplace-enrollment';
import { productProblem } from './product-problem.ts';
import { declaredParameters, operationPath, validateParameters, type Groups } from './public-operations.ts';

type Schemas = components['schemas'];
type StoreAccess = Pick<Store, 'readMarketplaceListingAvailability' | 'changeMarketplaceListingAvailability' |
  'readMarketplacePublisherCoverage' | 'readMarketplaceBuyerCoverage' | 'changeMarketplaceCoverage'>;
type Grant = NonNullable<ReturnType<typeof verifyMarketplaceListingDecision>>;
type RequestInput = { operation: MarketplaceListingOperation; approval?: string };

export function bindMarketplaceListingBridge(contract: ProductContract, store: StoreAccess, secret: string,
  origin: string, now = Date.now) {
  function route(name: string, type: keyof typeof marketplaceListingPaths, method: 'GET' | 'PUT',
    decode: (fields: Groups, value: unknown, requestKey: string) => RequestInput) {
    const operation = contract.operations.get(name)!;
    const path = operationPath(contract.base, operation);
    if (path !== marketplaceListingPaths[type] || operation.method !== method || operation.installation !== 'hub' ||
        !operation.security.includes('InstallationGrant')) throw new Error('Marketplace decisions must match their installation contract');
    const parameters = declaredParameters(contract.api, operation);
    const header = parameters.find(({ in: place, name }) => place === 'header' && name === 'Idempotency-Key');
    return { path, method, async request(request: Request, raw: Groups) {
      const token = /^Bearer ([A-Za-z0-9_.-]+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
      if (!token) return productProblem(401);
      const requestKey = request.headers.get('Idempotency-Key') ?? '';
      if (header && !validateAgainst(contract.api, header.schema, requestKey).ok) return productProblem(400);
      const checked = validateParameters(contract.api, parameters.filter(({ in: place }) => place !== 'header'), raw);
      if (!checked.valid) return productProblem(400);
      const value: unknown = method === 'PUT' ? await request.json().catch(() => null) : undefined;
      if (method === 'PUT' && !validateRequestBody(contract.api, name, value).ok) return productProblem(400);
      const { operation, approval } = decode(checked.input, value, requestKey);
      const grant = verifyMarketplaceListingDecision(secret, origin, token, operation, approval, now());
      if (!grant) return productProblem(401);
      try {
        const result = await handleDecision(store, grant, operation);
        if (!result) return productProblem(404);
        if (result === 'conflict') return productProblem(409, 'Listing or coverage changed. Prepare a fresh review.');
        if (result === 'invalid') return productProblem(422, 'Choose a coverage end date in the future.');
        return validateResponse(contract.api, name, 200, result).ok
          ? Response.json(result, { headers: { 'Cache-Control': 'no-store' } }) : productProblem(503);
      } catch { return productProblem(503); }
    } };
  }

  return [
    route('readMarketplaceListingVisibility', 'visibility', 'GET', ({ path }) => ({
      operation: { kind: 'visibility-read', listingId: String(path.listingId) },
    })),
    route('applyMarketplaceListingVisibility', 'visibility', 'PUT', ({ path }, value, requestKey) => {
      const { approvalProof, ...decision } = value as Schemas['MarketplaceListingVisibilityDecision'];
      return { approval: approvalProof, operation: { kind: 'visibility-write', listingId: String(path.listingId), decision, requestKey } };
    }),
    route('readMarketplaceListingCoverage', 'coverage', 'GET', ({ path, query }) => ({
      operation: { kind: 'coverage-read', listingId: String(path.listingId), buyerTeamId: String(path.buyerTeamId),
        view: query.view === 'publisher' ? 'publisher' : 'buyer' },
    })),
    route('applyMarketplaceListingCoverage', 'coverage', 'PUT', ({ path }, value, requestKey) => {
      const { approvalProof, ...decision } = value as Schemas['MarketplaceListingCoverageDecision'];
      return { approval: approvalProof, operation: { kind: 'coverage-write', listingId: String(path.listingId),
        buyerTeamId: String(path.buyerTeamId), decision, requestKey } };
    }),
  ];
}

async function handleDecision(store: StoreAccess, { hubTeamId, spokeId, registryDigest }: Grant, operation: MarketplaceListingOperation) {
  const { listingId } = operation;
  const scope = { platformId: listingId, publisherTeamId: hubTeamId, spokeId, registryDigest };
  switch (operation.kind) {
    case 'visibility-read': {
      const current = await store.readMarketplaceListingAvailability(scope);
      return current && { listingId, ...current };
    }
    case 'visibility-write': {
      const { planId, state, expectedRevision } = operation.decision;
      const current = await store.changeMarketplaceListingAvailability({ ...scope, operationId: planId, decisionKey: marketplaceListingTarget(operation).digest, state, expectedRevision });
      return !current || current === 'conflict' ? current : { listingId, ...current };
    }
    case 'coverage-read': {
      const { buyerTeamId, view } = operation;
      if (view === 'publisher') return store.readMarketplacePublisherCoverage({ ...scope, buyerTeamId });
      if (buyerTeamId !== hubTeamId) return;
      return store.readMarketplaceBuyerCoverage({ platformId: listingId, buyerTeamId, spokeId, registryDigest });
    }
    case 'coverage-write': {
      const { planId, action, endsAt, expectedRevision } = operation.decision;
      return store.changeMarketplaceCoverage({ ...scope, buyerTeamId: operation.buyerTeamId, operationId: planId,
        decisionKey: marketplaceListingTarget(operation).digest, action, expectedRevision, ...(endsAt ? { endsAt } : {}) });
    }
  }
}
