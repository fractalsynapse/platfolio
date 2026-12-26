import { createHmac } from 'node:crypto';
import { validateAgainst, validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { projectRelease } from '@platfolio/catalog';
import type { Store } from '@platfolio/contracts';
import { MarketplacePlatformDescriptorSchema, type MarketplacePlatformDescriptor } from '../../../packages/contracts/src/marketplace-release.ts';
import { approvedInstallBundle, marketplaceBundleManifest } from '../../../packages/manifest/src/index.ts';
import { verifyReleaseSubmission } from '@platfolio/workspaces/marketplace-enrollment';
import { approvedArtifactNamespace, publicArtifactRepository, publicPublicationInstaller, retainedPublicationInstaller,
  marketplacePublicationDigest as digest, marketplacePublicationPath, type ApprovedMarketplaceResult } from '../../../packages/contracts/src/marketplace-publication.ts';
import { promoteIntakeImage, verifyCustomerCopy } from '@platfolio/deployments/artifacts/artifact-transfer';
import { issueArtifactIntakeGrant } from '@platfolio/deployments/artifacts/artifact-intake-grant';
import type { ArtifactConfig } from '@platfolio/deployments/artifacts/marketplace-artifacts';
import { readPublicSourceRelease } from '../../../packages/deployments/src/github-source-release.ts';
import { checkPublicSourceImage } from '@platfolio/deployments/artifacts/customer-source-images';
import { productProblem } from './product-problem.ts';
import { declaredParameters, operationPath } from './public-operations.ts';

type StoreAccess = Pick<Store, 'verifyMarketplaceCredential' | 'getMarketplacePublisherPlatformBySlug' |
  'recordApprovedMarketplacePublication' | 'findApprovedMarketplacePublication'>;

export function bindMarketplacePublicationBridge(contract: ProductContract, store: StoreAccess, secret: string, origin: string,
  verifyImage: (reference: string) => Promise<boolean> = checkPublicSourceImage, now = Date.now, artifacts?: ArtifactConfig,
  verifySource = readPublicSourceRelease, firstPartyPublisherTeam?: string) {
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
        const { listing, recipe, images, delivery, version, visibility, offer } = projection;
        if (offer === 'maintenance' && grant.hubTeamId !== firstPartyPublisherTeam) {
          return productProblem(403, 'Maintenance publication requires the approved first-party publisher.');
        }
        const variant = listing.kind === 'starter_template' ? 'starter-template'
          : listing.kind === 'shared_service' ? 'shared-service' : 'hosted-application';
        const previous = await store.getMarketplacePublisherPlatformBySlug(grant.hubTeamId, listing.slug);
        const platformId = previous?.id ?? 'platform-' + digest([grant.hubTeamId, listing.slug]).slice(7, 40);
        const publish = (descriptor: MarketplacePlatformDescriptor, recipeDigest: string,
          mode: 'source' | 'hub_registry' | 'public_upstream' | 'mixed') => store.recordApprovedMarketplacePublication({
          platform: { id: platformId, publisherTeamId: grant.hubTeamId, slug: listing.slug, title: listing.title, variant },
          descriptor, visibility, delivery: mode, summary: listing.summary ?? '',
          ...(listing.presentation ? { presentation: listing.presentation } : {}), ...(projection.changes ? { changes: projection.changes } : {}),
          spokeId: grant.spokeId, registryDigest: grant.registryDigest, publicationDigest, recipeDigest,
        });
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
        if (delivery === 'source') {
          const source = projection.sourceMaterials;
          if (!source || variant !== 'starter-template' || (phase === 'finalize' && intake !== input.intakeId)) {
            return productProblem(409);
          }
          const ticket = { id: intake, expiresAt: grant.expiresAt };
          const saved = await lookup();
          if (saved === 'conflict') return conflict();
          if (saved) return phase === 'begin' ? respond(ticket) : fromSaved(saved);
          const checked = await verifySource({ repository: source.repository, repositoryId: source.repositoryId,
            commit: source.commit, tag: version, composePath: source.compose.path,
            overrides: source.overrides.map(({ path }) => path), profiles: source.profiles,
            ...(source.inventory ? { inventory: source.inventory.path } : {}), publicationWorkflow: source.publicationWorkflow });
          if (!checked || digest(checked) !== digest(source)) return productProblem(422, 'The reviewed source files or tag changed.');
          if (phase === 'begin') return respond(ticket);
          const descriptor = MarketplacePlatformDescriptorSchema.safeParse({
            platformId, version, installer: 'source-compose@1', images: [],
            source: { repo: source.repository, revision: source.commit, materials: source },
          });
          if (!descriptor.success) return productProblem(422, 'The exact source release did not pass validation.');
          const status = await publish(descriptor.data, digest([version, source]), delivery);
          if (status === 'conflict') return conflict();
          if (status === 'not-found') return productProblem(404);
          const recorded = await lookup();
          return recorded ? fromSaved(recorded) : productProblem(503);
        }
        if (!recipe || !images?.length || variant === 'starter-template') {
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

        const refs = [...new Set(images.map(({ repository, digest }) => repository + '@' + digest))];
        let bundle: ReturnType<typeof approvedInstallBundle>;
        try {
          bundle = approvedInstallBundle(recipe, images, offer);
          const { manifest } = marketplaceBundleManifest(bundle, refs, variant, version, true);
          if (manifest.metadata.name !== listing.slug || manifest.metadata.title !== listing.title) {
            return productProblem(422, 'The recipe and listing must have the same name.');
          }
        } catch { return productProblem(422, 'The approved portable recipe did not pass validation.'); }
        const descriptor = MarketplacePlatformDescriptorSchema.safeParse({
          platformId, version, bundle, images: refs, installer: retained.length ? retainedPublicationInstaller : publicPublicationInstaller,
        });
        if (!descriptor.success) return productProblem(422, 'The approved version or image map did not pass validation.');
        const uploads = retained.map(({ service, digest }) => ({ repo: 'intake/' + intake.slice(7) + '/' + service, tag: digest, digest }));
        if (phase === 'begin') {
          const ticket = { id: intake, expiresAt: grant.expiresAt };
          if (!uploads.length || !artifacts) return respond(ticket);
          const saved = await lookup();
          if (saved === 'conflict') return conflict();
          if (saved) return respond(ticket);
          // The proof authenticates this request. The isolated upload has its own bounded lifetime.
          return respond({ id: intake, ...issueArtifactIntakeGrant(artifacts, 'intake/' + intake.slice(7), uploads, { now: now() }) });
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
        const status = await publish(descriptor.data, recipe.digest, expectedDelivery);
        if (status === 'conflict') return conflict();
        if (status === 'not-found') return productProblem(404);
        const recorded = await lookup();
        return recorded ? fromSaved(recorded) : productProblem(503);
      } catch { return productProblem(503); }
    },
  };
}
