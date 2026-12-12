import { createHmac } from 'node:crypto';
import { validateAgainst, validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { projectRelease } from '@platfolio/catalog';
import type { Store } from '@platfolio/contracts';
import { MarketplacePlatformDescriptorSchema } from '../../../packages/contracts/src/marketplace-release.ts';
import { approvedInstallBundle, marketplaceBundleManifest } from '../../../packages/manifest/src/index.ts';
import { verifyReleaseSubmission } from '@platfolio/workspaces/marketplace-enrollment';
import { marketplacePublicationDigest as digest, marketplacePublicationPath, type ApprovedMarketplaceResult } from '../../../packages/contracts/src/marketplace-publication.ts';
import { checkPublicSourceImage } from '../../../scripts/customer-source-images.ts';
import { productProblem } from './product-problem.ts';
import { declaredParameters, operationPath } from './public-operations.ts';

type StoreAccess = Pick<Store, 'verifyMarketplaceCredential' | 'getMarketplacePublisherPlatformBySlug' |
  'recordApprovedMarketplacePublication' | 'findApprovedMarketplacePublication'>;

export function bindMarketplacePublicationBridge(contract: ProductContract, store: StoreAccess, secret: string, origin: string,
  verifyImage: (reference: string) => Promise<boolean> = checkPublicSourceImage, now = Date.now) {
  const name = 'acceptPublication';
  const operation = contract.operations.get(name)!;
  const path = operationPath(contract.base, operation);
  if (path !== marketplacePublicationPath || operation.method !== 'POST' || !operation.security.includes('InstallationGrant')) {
    throw new Error('Marketplace publication must match the installation bridge contract');
  }
  const idempotency = declaredParameters(contract.api, operation).find(({ in: place, name }) =>
    place === 'header' && name === 'Idempotency-Key')!;
  function respond(body: components['schemas']['PublicationIntake'] | components['schemas']['Release']) {
    return validateResponse(contract.api, name, 200, body).ok
      ? Response.json(body, { headers: { 'Cache-Control': 'no-store' } }) : productProblem(503);
  }
  return {
    method: operation.method, path,
    async request(request: Request) {
      const token = request.headers.get('authorization');
      if (!token?.startsWith('Bearer ')) return productProblem(401);
      const key = request.headers.get('Idempotency-Key');
      const raw: unknown = await request.json().catch(() => null);
      if (!key || !validateAgainst(contract.api, idempotency.schema, key).ok || !validateRequestBody(contract.api, name, raw).ok) {
        return productProblem(400);
      }
      const input = raw as components['schemas']['PublishEvidence'];
      const grant = verifyReleaseSubmission(secret, origin, token.slice(7), input.approvalProof, input, key, now());
      if (!grant) return productProblem(401);
      const { projection, phase, draftReleaseId, planId } = input;
      if (digest([grant.spokeId, draftReleaseId, projection]) !== input.digest) return productProblem(409);
      try {
        if (!await store.verifyMarketplaceCredential(grant.spokeId, grant.registryDigest)) return productProblem(404);
        const { listing, recipe, images, delivery, version, visibility } = projection;
        if (delivery !== 'public_upstream' || !recipe || !images || listing.kind === 'starter_template' ||
            images.some(({ repository, delivery: mode }) => mode !== 'public_upstream' ||
              !/^(?:docker\.io|ghcr\.io)\/[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)+$/.test(repository))) {
          return productProblem(422, 'Choose a verified public upstream image for each released service.');
        }
        const variant = listing.kind === 'shared_service' ? 'shared-service' : 'hosted-application';
        const previous = await store.getMarketplacePublisherPlatformBySlug(grant.hubTeamId, listing.slug);
        const platformId = previous?.id ?? 'platform-' + digest([grant.hubTeamId, listing.slug]).slice(7, 40);
        const refs = [...new Set(images.map(({ repository, digest }) => repository + '@' + digest))];
        let bundle: ReturnType<typeof approvedInstallBundle>;
        try {
          bundle = approvedInstallBundle(recipe, images);
          const { manifest } = marketplaceBundleManifest(bundle, refs, variant, version, true);
          if (manifest.metadata.name !== listing.slug || manifest.metadata.title !== listing.title) {
            return productProblem(422, 'The recipe and listing must have the same name.');
          }
        } catch { return productProblem(422, 'The approved portable recipe did not pass validation.'); }
        const descriptor = MarketplacePlatformDescriptorSchema.safeParse({
          platformId, version, bundle, images: refs, installer: 'public-compose@1',
        });
        if (!descriptor.success) return productProblem(422, 'The approved version or image map did not pass validation.');
        const intake = 'intake-' + createHmac('sha256', secret).update(JSON.stringify([
          'approved-marketplace-intake', grant.spokeId, grant.registryDigest, planId, input.digest,
        ])).digest('hex');
        if (phase === 'begin') return respond({ id: intake, expiresAt: grant.expiresAt });
        if (intake !== input.intakeId) return productProblem(409);
        const publicationDigest = digest(projection);
        const lookup = () => store.findApprovedMarketplacePublication({
          publisherTeamId: grant.hubTeamId, platformId, version, publicationDigest,
          spokeId: grant.spokeId, registryDigest: grant.registryDigest,
        });
        const conflict = () => productProblem(409, 'This listing or version already has different publication details.');
        const fromSaved = (recorded: NonNullable<ApprovedMarketplaceResult>) =>
          recorded === 'conflict' ? conflict() : respond(projectRelease(recorded));
        const saved = await lookup();
        if (saved) return fromSaved(saved);
        const results = await Promise.all(refs.map((reference) => verifyImage(reference).catch(() => false)));
        if (!results.every(Boolean)) {
          // A concurrent finalize may already have committed the exact release.
          const concurrent = await lookup();
          return concurrent ? fromSaved(concurrent)
            : productProblem(503, 'The public image graph could not be verified. Retry the same release.');
        }
        const status = await store.recordApprovedMarketplacePublication({ platform: { id: platformId, publisherTeamId: grant.hubTeamId,
          slug: listing.slug, title: listing.title, variant }, descriptor: descriptor.data, visibility, summary: listing.summary ?? '',
          ...(listing.presentation ? { presentation: listing.presentation } : {}), ...(projection.changes ? { changes: projection.changes } : {}),
          spokeId: grant.spokeId, registryDigest: grant.registryDigest, publicationDigest, recipeDigest: recipe.digest });
        if (status === 'conflict') return conflict();
        if (status === 'not-found') return productProblem(404);
        const recorded = await lookup();
        return recorded ? fromSaved(recorded) : productProblem(503);
      } catch { return productProblem(503); }
    },
  };
}
