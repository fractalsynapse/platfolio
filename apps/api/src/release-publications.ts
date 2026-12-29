import { paginateById } from '@platfolio/api-contract';
import { publicCatalog } from '@platfolio/catalog';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import type { releasePublications } from '@platfolio/deployments/release-publications';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { bindRecordTool } from './record-tool.ts';

type Model = components['schemas'];

export function bindHubPublishing(contract: ProductContract, context: KernelContext) {
  return bindOperatorReader(contract, context, 'listHubPublishing', async (personId, { path, query }) => {
    const teamId = String(path.teamId);
    if (!(await context.store.getTeamMember(teamId, personId)).ok) return { status: 404 };
    const records = (await context.store.readMarketplaceCatalogPublications())
      .filter(({ platform, visibility }) => platform.publisherTeamId === teamId && visibility === 'published');
    const catalog = publicCatalog(records);
    const listings = [...new Set(records.map(({ platform }) => platform.id))].map(id => catalog.getPlatform(id)!);
    listings.sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '') || a.id.localeCompare(b.id));
    return { status: 200, body: paginateById(listings, Number(query.limit ?? 30),
      typeof query.cursor === 'string' ? query.cursor : undefined, ['hub-publishing', teamId]) };
  });
}

export function bindReleasePublications(contract: ProductContract, context: KernelContext, publication: ReturnType<typeof releasePublications>) {
  const scope = (personId: string, path: Record<string, unknown>) => ({ personId, teamId: String(path.teamId) });
  const cursor = (query: Record<string, unknown>) => typeof query.cursor === 'string' ? query.cursor : undefined;
  const draft = (personId: string, path: Record<string, unknown>, input: unknown, key: string) =>
    publication.createDraft(scope(personId, path), input as Model['ReleaseDraft'], key);
  const plan = (personId: string, path: Record<string, unknown>, input: unknown, key: string) =>
    publication.plan(scope(personId, path), input as Model['PublicationPlan'], key);
  return {
    execution: publication,
    readers: [
      bindOperatorReader(contract, context, 'listPublishingListings', (personId, { path, query }) =>
        publication.listings(scope(personId, path), Number(query.limit ?? 25), cursor(query))),
      bindOperatorReader(contract, context, 'getPublishingListing', (personId, { path }) =>
        publication.getListing(scope(personId, path), String(path.listingId))),
      bindOperatorReader(contract, context, 'listPublishingReleases', (personId, { path, query }) =>
        publication.releases(scope(personId, path), String(path.listingId), Number(query.limit ?? 25), cursor(query))),
    ],
    routes: [
      bindProtectedOperation(contract, context, 'createListing', ({ operator, path, body, headers }) =>
        publication.writeListing(scope(operator.person.id, path), body as Model['ListingWrite'], headers.get('Idempotency-Key')!)),
      bindProtectedOperation(contract, context, 'updateListing', ({ operator, path, body, headers }) =>
        publication.writeListing(scope(operator.person.id, path), body as Model['ListingWrite'], headers.get('Idempotency-Key')!,
          { id: String(path.listingId), previousRevision: headers.get('If-Match')! })),
      bindProtectedOperation(contract, context, 'draftRelease', ({ operator, path, body, headers }) =>
        draft(operator.person.id, path, body, headers.get('Idempotency-Key')!)),
      bindProtectedOperation(contract, context, 'planPublication', ({ operator, path, body, headers }) =>
        plan(operator.person.id, path, body, headers.get('Idempotency-Key')!)),
    ],
    draftTool: bindRecordTool(contract, 'draftRelease', (args, personId) => draft(personId, args, args.input, String(args.requestKey))),
    planTool: bindRecordTool(contract, 'planPublication', (args, personId) => plan(personId, args, args.input, String(args.requestKey)), 'preview'),
  };
}
