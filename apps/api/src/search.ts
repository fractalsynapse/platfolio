import { validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { operations, components } from '@platfolio/api-contract/product-types';
import { installationSearch } from '@platfolio/catalog/search';
import type { KernelContext } from '@platfolio/kernel';
import { bindOperatorReader } from './operator-reader.ts';
import { marketplaceOrigin, type publicReaders, type RemoteCatalog } from './public-operations.ts';

export function bindSearch(contract: ProductContract, context: KernelContext,
  installation: components['schemas']['Installation'], siteOrigin: string, marketplaceTeamId: string | undefined,
  listPlatforms: ReturnType<typeof publicReaders>['listPlatforms'], hub: RemoteCatalog | undefined) {
  const search = installationSearch(context.store, {
    installationId: installation.id, role: installation.role, siteOrigin, marketplaceTeamId,
    marketplaceOrigin: () => marketplaceOrigin(contract, installation, hub),
    listPlatforms: async (query) => {
      const body = await listPlatforms({ path: {}, query });
      if (!validateResponse(contract.api, 'listPlatforms', 200, body).ok) throw new Error('Catalog search is unavailable');
      return body as components['schemas']['ListingPage'];
    },
  });
  return bindOperatorReader(contract, context, 'search',
    (personId, { query }) => search(personId, query as operations['search']['parameters']['query']));
}
