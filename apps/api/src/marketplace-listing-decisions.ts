import { validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import type { customerLaunch } from '@platfolio/control-plane';
import { marketplaceListingDecisions, type ListingCommand } from '../../../packages/deployments/src/marketplace-listing-decisions.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { bindRecordTool } from './record-tool.ts';

type Models = components['schemas'];
type Listings = Parameters<typeof marketplaceListingDecisions>[3];

const resultOperation = {
  'visibility-read': 'readMarketplaceListingVisibility',
  'visibility-write': 'applyMarketplaceListingVisibility',
  'coverage-read': 'readMarketplaceListingCoverage',
  'coverage-write': 'applyMarketplaceListingCoverage',
  'buyer-coverage-read': 'readMarketplaceListingCoverage',
} satisfies Record<ListingCommand['kind'], string>;

export function marketplaceDecisionClient(contract: ProductContract, worker: ReturnType<typeof customerLaunch>) {
  return async (teamId: string, command: ListingCommand) => {
    if (teamId !== worker.teamId) return { status: 404 };
    const result = await worker.call('marketplace-listing-decision', command);
    if (!result.ok) return { status: result.status ?? 503 };
    if (!validateResponse(contract.api, resultOperation[command.kind], 200, result.body).ok) return { status: 503 };
    return { status: 200, body: result.body as Models['MarketplaceListingVisibilityState'] |
      Models['MarketplacePublisherCoverageState'] | Models['Coverage'] };
  };
}

export function bindMarketplaceListingDecisions(contract: ProductContract, context: KernelContext,
  installationId: string, siteOrigin: string, lookup: Listings, remote: ReturnType<typeof marketplaceDecisionClient>) {
  const decisions = marketplaceListingDecisions(context.store, installationId, siteOrigin, lookup, remote);
  const scope = (personId: string, path: Record<string, unknown>) => ({ personId, teamId: String(path.teamId) });
  const plan = (personId: string, path: Record<string, unknown>, body: unknown, key: string) =>
    decisions.plan(scope(personId, path), body as Models['ListingVisibility'] | Models['CoverageGrant'], key);
  const operationIds = ['planListingVisibility', 'planCoverage'] as const;
  const tools = operationIds.map((name) => bindRecordTool(contract, name,
    (args, personId) => plan(personId, args, args.input, String(args.requestKey)), 'preview'));
  return {
    execution: decisions,
    readers: [
      bindOperatorReader(contract, context, 'getCoverage', (personId, { path }) =>
        decisions.buyerCoverage(scope(personId, path), String(path.listingId))),
    ],
    routes: operationIds.map((name) => bindProtectedOperation(contract, context, name, ({ operator, path, body, headers }) =>
      plan(operator.person.id, path, body, headers.get('Idempotency-Key')!))),
    planVisibilityTool: tools[0], planCoverageTool: tools[1],
  };
}
