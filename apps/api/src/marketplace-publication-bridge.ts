import { createHmac } from 'node:crypto';
import { validateAgainst, validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { projectRelease } from '@platfolio/catalog';
import type { Store } from '@platfolio/contracts';
import { MarketplacePlatformDescriptorSchema } from '../../../packages/contracts/src/marketplace-release.ts';
import { approvedInstallBundle, marketplaceBundleManifest } from '../../../packages/manifest/src/index.ts';
import { verifyReleaseSubmission } from '@platfolio/workspaces/marketplace-enrollment';
import { approvedArtifactNamespace, publicArtifactRepository, publicPublicationInstaller, retainedPublicationInstaller,
  marketplacePublicationDigest as digest, marketplacePublicationPath, type ApprovedMarketplaceResult } from '../../../packages/contracts/src/marketplace-publication.ts';
import { promoteIntakeImage, verifyCustomerCopy } from '../../control-plane/src/artifact-transfer.ts';
import { issueArtifactIntakeGrant } from '../../control-plane/src/artifact-intake-grant.ts';
import type { ArtifactConfig } from '../../control-plane/src/marketplace-artifacts.ts';
import { checkPublicSourceImage } from '../../../scripts/customer-source-images.ts';
import { productProblem } from './product-problem.ts';
import { declaredParameters, operationPath } from './public-operations.ts';

type StoreAccess = Pick<Store, 'verifyMarketplaceCredential' | 'getMarketplacePublisherPlatformBySlug' |
  'recordApprovedMarketplacePublication' | 'findApprovedMarketplacePublication'>;

export function bindMarketplacePublicationBridge(contract: ProductContract, store: StoreAccess, secret: string, origin: string,
  verifyImage: (reference: string) => Promise<boolean> = checkPublicSourceImage, now = Date.now, artifacts?: ArtifactConfig) {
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
        if (!recipe || !images?.length || listing.kind === 'starter_template') {
          return productProblem(422, 'Use an approved recipe and exact images for every released service.');
        }
        const retained = images.filter((image) => image.delivery === 'hub_registry');
        const upstream = images.filter((image) => image.delivery === 'public_upstream');
        const expectedDelivery = retained.length ? upstream.length ? 'mixed' : 'hub_registry' : 'public_upstream';
        if (delivery !== expectedDelivery || retained.length + upstream.length !== images.length ||
            upstream.some(({ repository }) => !publicArtifactRepository.test(repository))) {
          return productProblem(422, 'Each released service needs verified public or retained delivery.');
        }
        if (retained.length && !artifacts) return productProblem(503, 'The hub registry is unavailable.');
        const namespace = approvedArtifactNamespace(listing.slug, version, retained);
        if (artifacts && retained.some(({ service, repository }) =>
          repository !== new URL(artifacts.origin).host + '/' + namespace + '/' + service)) {
          return productProblem(422, 'The approved retained images must use this hub registry.');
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
          platformId, version, bundle, images: refs, installer: retained.length ? retainedPublicationInstaller : publicPublicationInstaller,
        });
        if (!descriptor.success) return productProblem(422, 'The approved version or image map did not pass validation.');
        const intake = 'intake-' + createHmac('sha256', secret).update(JSON.stringify([
          'approved-marketplace-intake', grant.spokeId, grant.registryDigest, planId, input.digest,
        ])).digest('hex');
        const publicationDigest = digest(projection);
        const lookup = () => store.findApprovedMarketplacePublication({
          publisherTeamId: grant.hubTeamId, platformId, version, publicationDigest,
          spokeId: grant.spokeId, registryDigest: grant.registryDigest,
        });
        const conflict = () => productProblem(409, 'This listing or version already has different publication details.');
        const fromSaved = (recorded: NonNullable<ApprovedMarketplaceResult>) =>
          recorded === 'conflict' ? conflict() : respond(projectRelease(recorded));
        const uploads = retained.map(({ service, digest }) => ({ repo: 'intake/' + intake.slice(7) + '/' + service, tag: digest, digest }));
        if (phase === 'begin') {
          const ticket = { id: intake, expiresAt: grant.expiresAt };
          if (!uploads.length || !artifacts) return respond(ticket);
          const saved = await lookup();
          if (saved === 'conflict') return conflict();
          if (saved) return respond(ticket);
          return respond({ ...ticket, transfer: issueArtifactIntakeGrant(artifacts, 'intake/' + intake.slice(7),
            uploads, Date.parse(grant.expiresAt), now()) });
        }
        if (intake !== input.intakeId) return productProblem(409);
        const saved = await lookup();
        if (saved) return fromSaved(saved);
        try {
          const eligible = await Promise.all(upstream.map(({ repository, digest }) => verifyImage(repository + '@' + digest)));
          if (!eligible.every(Boolean)) throw new Error('A public image could not be verified');
          if (artifacts) {
            const backend = { origin: artifacts.backend };
            for (const [index, upload] of uploads.entries()) {
              const image = { ...upload, repo: namespace + '/' + retained[index]!.service, tag: 'release' };
              await verifyCustomerCopy(backend, upload);
              await promoteIntakeImage(backend, upload, image);
              await verifyCustomerCopy(backend, image);
            }
          }
        } catch {
          // A concurrent finalize may already have committed the exact release.
          const concurrent = await lookup();
          return concurrent ? fromSaved(concurrent)
            : productProblem(503, 'The exact image graph could not be verified. Retry the same release.');
        }
        const status = await store.recordApprovedMarketplacePublication({ platform: { id: platformId, publisherTeamId: grant.hubTeamId,
          slug: listing.slug, title: listing.title, variant }, descriptor: descriptor.data, visibility, delivery, summary: listing.summary ?? '',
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
