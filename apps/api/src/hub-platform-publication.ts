import type { ProductContract } from '@platfolio/api-contract/product';
import { validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import { projectRelease, publicCatalog } from '@platfolio/catalog';
import type { Store } from '@platfolio/contracts';
import type { AppDraftScope } from '@platfolio/deployments/drafts';
import { checkPublicSourceImage } from '@platfolio/deployments/artifacts/customer-source-images';
import { marketplacePublicationDigest as digest, publicPublicationInstaller, type ApprovedHubMarketplacePublication,
  type MarketplacePublicationIntent, type TaggedComposeAutomation } from '../../../packages/contracts/src/marketplace-publication.ts';
import { MarketplacePlatformDescriptorSchema } from '../../../packages/contracts/src/marketplace-release.ts';
import { prepareTaggedPlatformRelease, readTaggedPublicationWorkflow } from '../../../packages/deployments/src/tagged-platform-release.ts';
import { operationPath } from './public-operations.ts';
import { productProblem } from './product-problem.ts';

type Model = components['schemas'];
type Projection = Model['ReleasePublicationProjection'];
type Prepared = Awaited<ReturnType<typeof prepareTaggedPlatformRelease>>;
type Outcome = { status: 200 | 401 | 404 | 409 | 422 | 503; release?: Model['Release'] };
type GithubIdentity = (teamId: string, proof?: { token: string; audience: string }) =>
  Promise<{ revision: number; bundleDigest: string; claims?: Record<string, unknown> } | undefined>;

type PublicationStore = Pick<Store, 'getMarketplacePublisherPlatformBySlug' | 'readTaggedComposeAutomation' |
  'recordApprovedHubMarketplacePublication' | 'findApprovedHubMarketplacePublication' |
  'readMarketplaceCatalogPublications' | 'readWorkspaceReview'>;

export function hubPlatformPublication(store: PublicationStore, installationId: string,
  prepare = prepareTaggedPlatformRelease, checkImage = checkPublicSourceImage, githubIdentity?: GithubIdentity,
  readWorkflow = readTaggedPublicationWorkflow) {
  async function listings(teamId: string) {
    const records = (await store.readMarketplaceCatalogPublications()).filter(({ platform }) => platform.publisherTeamId === teamId);
    const catalog = publicCatalog(records);
    return [...new Set(records.map(({ platform }) => platform.id))].flatMap(id => {
      const listing = catalog.getPlatform(id);
      return listing ? [listing] : [];
    });
  }

  function findPublication(teamId: string, platformId: string, personId: string, projection: Projection) {
    return store.findApprovedHubMarketplacePublication({
      publisherTeamId: teamId, hubPersonId: personId, platformId, version: projection.version, publicationDigest: digest(projection),
    });
  }

  async function publish(teamId: string, platformId: string, prepared: Prepared, projection: Projection,
    authority: Pick<ApprovedHubMarketplacePublication, 'hubApproval' | 'automation' | 'expectedAutomation'>): Promise<Outcome> {
    const { listing, version, visibility, changes } = projection;
    const descriptor = MarketplacePlatformDescriptorSchema.safeParse({
      platformId, version, bundle: prepared.bundle, images: prepared.refs, installer: publicPublicationInstaller,
    });
    if (!descriptor.success) return { status: 422 };
    for (const reference of prepared.refs) {
      if (!await checkImage(reference)) return { status: 503 };
    }
    const result = await store.recordApprovedHubMarketplacePublication({
      ...authority,
      platform: { id: platformId, publisherTeamId: teamId, slug: listing.slug, title: listing.title, variant: prepared.variant },
      descriptor: descriptor.data, publicationDigest: digest(projection), recipeDigest: prepared.recipe.digest, summary: listing.summary,
      visibility, delivery: 'public_upstream', ...(listing.presentation ? { presentation: listing.presentation } : {}),
      ...(changes ? { changes } : {}),
    });
    if (result === 'conflict' || result === 'not-found') return { status: 409 };
    const recorded = await findPublication(teamId, platformId, authority.hubApproval.personId, projection);
    return recorded && recorded !== 'conflict' ? { status: 200, release: projectRelease(recorded) } : { status: 503 };
  }

  async function prepareAutomation({ teamId }: AppDraftScope, pin: Model['TaggedComposePin'],
    selection: Model['TaggedComposeAutomationSelection']): Promise<Model['TaggedComposeAutomationPin'] | undefined> {
    const [binding, workflowDigest] = await Promise.all([
      githubIdentity?.(teamId), readWorkflow(pin, selection.workflow),
    ]).catch(() => []);
    if (binding && workflowDigest) {
      return { ...selection, workflowDigest, integrationRevision: binding.revision, integrationDigest: binding.bundleDigest };
    }
  }

  return {
    prepareTagged: prepare,
    prepareAutomation,
    checkPublicImage: checkImage,
    hubListings: listings,
    async hubReleases(teamId: string, slug: string) {
      return (await store.readMarketplaceCatalogPublications()).filter(({ platform }) =>
        platform.publisherTeamId === teamId && platform.slug === slug).map(projectRelease);
    },
    async submit(input: MarketplacePublicationIntent, { teamId, personId }: AppDraftScope): Promise<Outcome> {
      const projection = input.projection as Projection;
      const { listing, taggedCompose, images, recipe, version, automation } = projection;
      if (!taggedCompose || !images || !recipe || version !== taggedCompose.tag ||
          projection.delivery !== 'public_upstream' || projection.offer || projection.sourceMaterials ||
          digest([installationId, input.draftReleaseId, projection]) !== input.digest) return { status: 422 };
      const saved = await store.readWorkspaceReview(input.planId, personId);
      if (!saved?.approvalId || saved.teamId !== teamId || saved.digest !== input.digest) return { status: 409 };
      const previous = await store.getMarketplacePublisherPlatformBySlug(teamId, listing.slug);
      const platformId = previous?.id ?? 'platform-' + digest([teamId, listing.slug]).slice(7, 40);
      const earlier = await findPublication(teamId, platformId, personId, projection);
      if (earlier === 'conflict') return { status: 409 };
      if (earlier) return { status: 200, release: projectRelease(earlier) };
      let current;
      try {
        current = await prepare({ repository: taggedCompose.repository, tag: taggedCompose.tag, composePath: taggedCompose.compose.path }, listing);
      } catch {
        return { status: 422 };
      }
      if (digest([current.taggedCompose, current.images, current.recipe]) !== digest([taggedCompose, images, recipe])) return { status: 422 };
      if (automation) {
        const checked = await prepareAutomation({ teamId, personId }, taggedCompose,
          { workflow: automation.workflow, tagPrefix: automation.tagPrefix });
        if (!checked || digest(checked) !== digest(automation)) return { status: 422 };
      }
      return publish(teamId, platformId, current, projection, { hubApproval: { personId, planId: input.planId, digest: input.digest },
        ...(automation ? { automation: { ...automation, repository: taggedCompose.repository,
          repositoryId: taggedCompose.repositoryId, composePath: taggedCompose.compose.path } } : {}) });
    },
    async automatic({ teamId, platformId, tag }: Model['TaggedPlatformPublicationEvent'], token: string, audience: string): Promise<Outcome> {
      const policy = await store.readTaggedComposeAutomation(teamId, platformId);
      if (!policy || !tag.startsWith(policy.tagPrefix)) return { status: 404 };
      const binding = await githubIdentity?.(teamId, { token, audience });
      const proof = binding?.claims;
      if (!proof || binding.revision !== policy.integrationRevision || binding.bundleDigest !== policy.integrationDigest ||
          !matchesTaggedPublication(proof, policy, tag)) return { status: 401 };
      const saved = await store.readWorkspaceReview(policy.grant.planId, policy.grant.personId);
      if (!saved?.approvalId || saved.teamId !== teamId || saved.digest !== policy.grant.digest) return { status: 404 };
      const catalog = (await listings(teamId)).find(({ id }) => id === platformId);
      if (!catalog || catalog.status !== 'published' && catalog.status !== 'unlisted') return { status: 404 };
      const { kind, slug, title, summary, presentation } = catalog;
      const listing = { kind, slug, title, summary: summary ?? '', ...(presentation ? { presentation } : {}) };
      let current;
      try {
        current = await prepare({ repository: policy.repository, tag, composePath: policy.composePath }, listing);
        if (current.taggedCompose.commit !== proof.sha || current.taggedCompose.repositoryId !== policy.repositoryId ||
            await readWorkflow(current.taggedCompose, policy.workflow) !== policy.workflowDigest) return { status: 422 };
      } catch {
        return { status: 422 };
      }
      const projection: Projection = { listing, version: tag, visibility: catalog.status, delivery: 'public_upstream',
        recipe: current.recipe, images: current.images, taggedCompose: current.taggedCompose };
      const earlier = await findPublication(teamId, platformId, policy.grant.personId, projection);
      if (earlier === 'conflict') return { status: 409 };
      if (earlier) return { status: 200, release: projectRelease(earlier) };
      return publish(teamId, platformId, current, projection, { hubApproval: policy.grant, expectedAutomation: policy });
    },
  };
}

function matchesTaggedPublication(claims: Record<string, unknown>, policy: TaggedComposeAutomation, tag: string) {
  const ref = 'refs/tags/' + tag;
  return claims.repository === policy.repository && claims.repository_id === String(policy.repositoryId) &&
    claims.event_name === 'push' && claims.ref_type === 'tag' && claims.ref === ref &&
    claims.workflow_ref === policy.repository + '/' + policy.workflow + '@' + ref &&
    typeof claims.sha === 'string' && /^[a-f0-9]{40}$/.test(claims.sha) && claims.workflow_sha === claims.sha;
}

export function bindTaggedPlatformAutomation(contract: ProductContract, publication: ReturnType<typeof hubPlatformPublication>,
  apiOrigin: string) {
  const name = 'publishTaggedPlatformRelease';
  const operation = contract.operations.get(name)!;
  const path = operationPath(contract.base, operation);
  return { method: operation.method, path, async request(request: Request) {
    const token = request.headers.get('authorization');
    if (!token?.startsWith('Bearer ') || token.length > 12_007) return productProblem(401);
    const raw: unknown = await request.json().catch(() => null);
    if (!validateRequestBody(contract.api, name, raw).ok) return productProblem(400);
    const input = raw as Model['TaggedPlatformPublicationEvent'];
    const audience = new URL(path, apiOrigin).href + '#' + input.teamId + '/' + input.platformId;
    try {
      const { status, release } = await publication.automatic(input, token.slice(7), audience);
      if (status === 200 && release && validateResponse(contract.api, name, status, release).ok) {
        return Response.json(release, { headers: { 'Cache-Control': 'no-store' } });
      }
      return productProblem(status === 200 ? 503 : status, status === 422
        ? 'The tag, Compose recipe or workflow changed. Review a new release before publishing.' : undefined);
    } catch {
      return productProblem(503);
    }
  } };
}
