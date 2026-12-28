import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { marketplacePlatformDescriptorDigest, RetainedCatalogReleaseSchema,
  type MarketplaceOfferRevision, type RetainedCatalogRelease } from '@platfolio/contracts';
import type { MarketplaceCheckoutPolicy } from '../../control-plane/src/marketplace-checkout-policy.ts';
import type { KernelContext } from '@platfolio/kernel';
import { marketplaceBundleManifest } from '../../../packages/manifest/src/marketplace-bundle.ts';
import { approvedArtifactCoordinates, approvedArtifactNamespace, retainedPublicationInstaller } from '../../../packages/contracts/src/marketplace-publication.ts';
import { promoteIntakeImage } from '../../../packages/deployments/src/artifacts/artifact-transfer.ts';
import { artifactNamespace, issueArtifactGrant, readArtifactGraph, type ArtifactConfig } from '../../../packages/deployments/src/artifacts/marketplace-artifacts.ts';
import { verifyMarketplaceExtension, type MarketplaceExtensionRequest } from '@platfolio/workspaces/marketplace-enrollment';
import type { ProductContract } from '@platfolio/api-contract/product';
import { bindPublicReader, platformCatalogReaders, platformCatalogOperations, type PlatformCatalogOperation } from './public-operations.ts';
import { identifyOperator } from './operator.ts';
import { retainStagingPlatform } from './staging-platform-store.ts';
import { productProblem } from './product-problem.ts';

export const stagingPlatformBrowsePath = '/api/v2/bridge/extensions/staging-platforms/catalog';
export const stagingPlatformIntakePath = '/api/v2/staging/platforms/intake';
const candidateSchema = z.strictObject({
  apiOrigin: z.url(),
  spokeId: z.uuid(),
  release: RetainedCatalogReleaseSchema,
  intakeKeyDigest: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine(({ release }) => !release.visibility && (release.platform.id.startsWith('platform-staging-') ||
  release.descriptor.bundle?.offer === 'free') &&
  release.descriptor.installer === retainedPublicationInstaller);

type PaidPreview = {
  approval: NonNullable<MarketplaceCheckoutPolicy['pilot']>;
  saveOffer: KernelContext['store']['saveMarketplaceOfferRevision'];
};

function previewBuyer(release: RetainedCatalogRelease, paid?: PaidPreview) {
  if (release.descriptor.bundle?.offer === 'free') return release.platform.publisherTeamId;
  if (release.descriptor.bundle?.offer === 'maintenance' && paid?.approval.revision === 1 &&
      paid.approval.sellerTeamId === release.platform.publisherTeamId) return paid.approval.buyerTeamId;
}
const browse = z.strictObject({
  operation: z.enum(platformCatalogOperations),
  path: z.partialRecord(z.enum(['listingId', 'releaseId']), z.string().max(160)),
  query: z.record(z.string().max(40), z.union([z.string().max(2048), z.number().int()])),
});

export async function loadStagingPlatform(raw: string | undefined, installationId: string, apiOrigin: string,
  database: KernelContext['store']['config'], artifacts: ArtifactConfig | undefined, request = fetch, paid?: PaidPreview) {
  if (!raw) return;
  const { release, spokeId, apiOrigin: expectedOrigin } = candidateSchema.parse(JSON.parse(raw));
  if (installationId !== 'platfolio-hub' || apiOrigin !== expectedOrigin || !artifacts?.r2 || !database.connectionString) {
    throw new Error('The preview platform requires the approved staging hub and its private OCI registry');
  }
  const { descriptor, platform } = release;
  const teamId = previewBuyer(release, paid);
  if (!teamId) throw new Error('The paid staging platform requires the exact sandbox checkout pilot');
  const incoming = artifactNamespace(platform.id, descriptor.version);
  if (platform.variant === 'starter-template') throw new Error('The preview candidate must be a deployable OCI bundle');
  const { manifest } = marketplaceBundleManifest(descriptor.bundle!, descriptor.images, platform.variant, descriptor.version, true);
  if (manifest.metadata.name !== platform.slug || manifest.metadata.title !== platform.title) {
    throw new Error('The preview platform listing must match its portable recipe');
  }
  const coordinates = descriptor.images.map(approvedArtifactCoordinates);
  const registry = new URL(artifacts.origin).host;
  const images = coordinates.map(entry => {
    if (entry?.host !== registry) throw new Error('Use the staging hub private registry for each preview image');
    return entry.image;
  });
  const namespace = approvedArtifactNamespace(platform.slug, descriptor.version,
    images.map(({ repo, digest }) => ({ service: repo.split('/').at(-1)!, digest })));
  if (coordinates.some(entry => entry?.namespace !== namespace)) throw new Error('The preview image must use the reviewed release namespace');
  // Reserving the draft gives its publisher the ordinary scoped upload grant. The
  // signed catalog and acquisition paths are unavailable until every digest verifies.
  const publication = await retainStagingPlatform(database.connectionString, database.schema, release, spokeId, teamId);
  for (const image of images) {
    const verified = await readArtifactGraph(artifacts.backend, image, request).then(() => true, () => false);
    if (!verified) {
      const upload = { ...image, repo: incoming + '/' + image.repo.split('/').at(-1)! };
      await readArtifactGraph(artifacts.backend, upload, request);
      await promoteIntakeImage({ origin: artifacts.backend }, upload, image);
      await readArtifactGraph(artifacts.backend, image, request);
    }
  }
  let offerId: string | undefined;
  if (descriptor.bundle?.offer === 'maintenance' && paid) {
    const { approval } = paid;
    const saved = await paid.saveOffer({ id: approval.offerId, sellerTeamId: approval.sellerTeamId, revision: approval.revision,
      offer: { kind: 'release', title: platform.title, available: true, maintenanceDays: 1, releaseAccessOnly: true,
        price: { currency: 'USD', amountMinor: approval.amountMinor },
        release: { platformId: platform.id, version: descriptor.version,
          descriptorDigest: marketplacePlatformDescriptorDigest(descriptor) } } }, 'staging-release-pilot');
    if (!saved.ok) throw new Error('The reviewed staging offer conflicts with an existing offer');
    offerId = approval.offerId;
  }
  return { spokeId, teamId, publication, offerId };
}
type Preview = NonNullable<Awaited<ReturnType<typeof loadStagingPlatform>>>;

export function stagingCheckoutPublication(preview: Preview | undefined, teamId: string, quote: MarketplaceOfferRevision) {
  if (!preview?.offerId || preview.teamId !== teamId || preview.offerId !== quote.id ||
      quote.revision !== 1 || quote.offer.kind !== 'release' || !quote.offer.releaseAccessOnly || quote.offer.connectedSeller) return;
  const { publication } = preview;
  const { descriptor, platform } = publication;
  const release = quote.offer.release;
  if (platform.publisherTeamId === quote.sellerTeamId && descriptor.platformId === release.platformId &&
      descriptor.version === release.version && marketplacePlatformDescriptorDigest(descriptor) === release.descriptorDigest) return publication;
}

export function stagingPlatformReader(contract: ProductContract, context: KernelContext, preview: Preview,
  secret: string, apiOrigin: string) {
  const { spokeId, teamId } = preview;
  const handlers = platformCatalogReaders(async () => [
    ...await context.store.readMarketplaceCatalogPublications(), preview.publication,
  ]);
  const readers = new Map(platformCatalogOperations.map(name => [name, bindPublicReader(contract, name, handlers[name])]));

  return {
    async operator(request: Request, operation: PlatformCatalogOperation) {
      if (!request.headers.has('authorization')) return;
      const actor = await identifyOperator(context, request);
      if (actor.status !== 200 || !(await context.store.getTeamMember(teamId, actor.operator.person.id)).ok ||
          !await context.store.readMarketplaceLinkRevision(teamId, spokeId)) return;
      return readers.get(operation);
    },
    async bridge(request: Request) {
      const token = /^Bearer ([A-Za-z0-9_.-]+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
      const key = request.headers.get('Idempotency-Key');
      if (!token || !key || key.length < 16 || key.length > 160) return productProblem(404);
      const raw = await request.text();
      const signed: MarketplaceExtensionRequest = { method: 'POST', path: stagingPlatformBrowsePath, requestKey: key, body: raw };
      const grant = verifyMarketplaceExtension(secret, apiOrigin, token, signed);
      if (grant?.hubTeamId !== teamId || grant.spokeId !== spokeId ||
          grant.registryDigest !== await context.store.readMarketplaceLinkRevision(teamId, spokeId)) return productProblem(404);
      const body = browse.safeParse(parseBrowse(raw));
      if (!body.success) return productProblem(400);
      const { operation, ...groups } = body.data;
      const result = await readers.get(operation)!.call(groups);
      return Response.json(result.body, { status: result.status, headers: { 'Cache-Control': 'no-store' } });
    },
  };
}

function parseBrowse(raw: string): unknown {
  try { return JSON.parse(raw); } catch { return undefined; }
}

export function stagingPlatformIntake(raw: string, context: KernelContext, apiOrigin: string,
  artifacts: ArtifactConfig | undefined, refresh: () => Promise<Preview | undefined>, paid?: PaidPreview) {
  const parsed = candidateSchema.safeParse(parseBrowse(raw));
  if (!parsed.success || parsed.data.apiOrigin !== apiOrigin || !parsed.data.intakeKeyDigest || !artifacts?.r2) return [];
  const { intakeKeyDigest, release, spokeId } = parsed.data;
  const teamId = previewBuyer(release, paid);
  if (!teamId) return [];
  let namespace: string;
  try { namespace = artifactNamespace(release.platform.id, release.descriptor.version); }
  catch { return []; }
  const expected = Buffer.from(intakeKeyDigest, 'hex');
  return (['POST', 'PUT'] as const).map(method => ({
    method, path: stagingPlatformIntakePath,
    async request(request: Request) {
      const key = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization') ?? '')?.[1];
      if (!key || !timingSafeEqual(createHash('sha256').update(key).digest(), expected) ||
          !await context.store.readMarketplaceLinkRevision(teamId, spokeId)) return productProblem(404);
      if (!release.platform.id.startsWith('platform-staging-')) {
        const { id, publisherTeamId, slug, title, variant } = release.platform;
        const platform = await context.store.getMarketplacePublisherPlatform(publisherTeamId, id);
        if (platform?.id !== id || platform.slug !== slug || platform.title !== title || platform.variant !== variant) {
          return productProblem(404);
        }
      }
      if (method === 'PUT') return await refresh() ? new Response(null, { status: 204 }) :
        productProblem(409, 'The exact staging image is not yet available.');
      return Response.json(issueArtifactGrant(artifacts, namespace), { headers: { 'Cache-Control': 'no-store' } });
    },
  }));
}

export function isPlatformCatalogOperation(operation: string): operation is PlatformCatalogOperation {
  return platformCatalogOperations.some(value => value === operation);
}
