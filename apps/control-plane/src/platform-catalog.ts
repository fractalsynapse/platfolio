import { approvedArtifactCoordinates, portablePublicationInstaller, publicPublicationInstaller, retainedPublicationInstaller } from '../../../packages/contracts/src/marketplace-publication.ts';
import { marketplaceSourceMaterialsView } from '../../../packages/contracts/src/marketplace-source.ts';
import type { SuccessOf } from '@platfolio/api-contract/generated/types';
import {
  MarketplacePlatformAcquisitionInputSchema, MarketplacePlatformCreationSchema, MarketplacePlatformPublicationSchema,
  MarketplaceArtifactVersionSchema, MarketplaceBundlePublicationSchema, MarketplaceMaintenanceInputSchema,
  MarketplaceOfferInputSchema, MarketplaceOfferRevisionSchema, MarketplaceAcquisitionLookupSchema,
  marketplacePlatformDescriptorDigest, reasonOf, type MarketplacePlatformDescriptor, type Store,
} from '@platfolio/contracts';
import type { ExtensionDescriptor, KernelContext, Request, Response_, RouteDefinition } from '@platfolio/kernel';
import { marketplaceBundleManifest, marketplaceCatalog, newestMarketplaceVersionFirst, templateCatalogEntry } from '@platfolio/manifest';
import { artifactImages, artifactNamespace, issueArtifactGrant, readArtifactGraph, type ArtifactConfig } from '@platfolio/deployments/artifacts/marketplace-artifacts';
import type { scoped } from './capabilities.ts';
import { badRequest, notFound, send } from './respond.ts';
import type { customerLaunch } from './customer-launch.ts';
import { workspacePaths } from './provider-return-paths.ts';

type Platform = SuccessOf<'listMarketplacePlatforms'>[number];
type Release = SuccessOf<'listMarketplacePlatformReleases'>[number];

type RegistryRoute = (path: string, operationId: string,
  handle: (context: KernelContext, request: Request, installationId: string, registryDigest: string) => Promise<Response_>) => RouteDefinition;

function summarize(descriptor: MarketplacePlatformDescriptor, publicCoordinates: boolean): Release {
  const { platformId, version, installer, source, images, bundle } = descriptor;
  return {
    platformId, version, installer,
    ...(publicCoordinates && source ? { source: { repo: source.repo, revision: source.revision,
      ...(source.materials ? { materials: marketplaceSourceMaterialsView(source.materials) } : {}) } } : {}),
    ...(publicCoordinates && bundle ? { bundle: {
      compose: bundle.compose, inventory: bundle.inventory, offer: bundle.offer,
      ...(bundle.deployment ? { deployment: bundle.deployment } : {}),
    } } : {}),
    ...(!publicCoordinates && bundle ? { offer: bundle.offer } : {}),
    images: publicCoordinates ? images : [],
    descriptorDigest: marketplacePlatformDescriptorDigest(descriptor),
  };
}

async function readPlatforms(store: Pick<Store, 'listMarketplacePlatformAliases' | 'listMarketplaceReleases' | 'listMarketplacePublishedPlatformReleases'>) {
  const [aliases, published, teamReleases] = await Promise.all([
    store.listMarketplacePlatformAliases(), store.listMarketplaceReleases(), store.listMarketplacePublishedPlatformReleases(),
  ]);
  const catalog = marketplaceCatalog(published);
  const official = aliases.map(({ id, variant, legacyTemplate }) => {
    const byVersion = new Map<string, MarketplacePlatformDescriptor>();
    for (const entry of catalog) {
      if (entry.template !== legacyTemplate) continue;
      const prior = byVersion.get(entry.version);
      if (prior && (prior.source?.revision !== entry.revision || prior.installer !== entry.installer || prior.images[0] !== entry.image)) {
        throw new Error(`Marketplace version ${id}@${entry.version} has conflicting release pins`);
      }
      byVersion.set(entry.version, {
        platformId: id,
        version: entry.version,
        source: { repo: entry.repo, revision: entry.revision },
        images: entry.image ? [entry.image] : [],
        installer: entry.installer,
      });
    }
    const descriptors = [...byVersion.values()];
    const releases = descriptors.map((descriptor) => summarize(descriptor, true));
    const latestRelease = releases[0];
    if (!latestRelease) throw new Error(`Marketplace platform ${id} has no published release`);
    const platform: Platform = { id, title: templateCatalogEntry(legacyTemplate).label, variant, latestRelease };
    return { platform, releases, descriptors };
  });

  const byPlatform = new Map<string, typeof teamReleases>();
  for (const entry of teamReleases) {
    if (portablePublicationInstaller(entry.descriptor.installer) || entry.platform.id.startsWith('platform-staging-')) continue;
    const entries = byPlatform.get(entry.platform.id) ?? [];
    entries.push(entry);
    byPlatform.set(entry.platform.id, entries);
  }
  const owned = [...byPlatform.values()].map((entries) => {
    const platform = entries[0]!.platform;
    const descriptors = entries.map(({ descriptor }) => descriptor)
      .sort((a, b) => newestMarketplaceVersionFirst(a.version, b.version));
    const releases = descriptors.map((descriptor) => summarize(descriptor, false));
    return { platform: { ...platform, latestRelease: releases[0]! }, releases, descriptors };
  }).sort((a, b) => a.platform.id.localeCompare(b.platform.id));
  return [...official, ...owned];
}

const unavailable = () => ({
  status: 503,
  body: { error: 'marketplace-unavailable', message: 'The platform catalog is unavailable. Check the hub catalog and release pins.' },
});

export async function publishArtifactBundle(operation: string, store: Pick<Store, 'publishMarketplacePlatformRelease' | 'appendAudit'>,
  platform: { id: string; variant: Platform['variant'] }, teamId: string, personId: string,
  artifacts: ArtifactConfig, input: ReturnType<typeof MarketplaceBundlePublicationSchema.parse>) {
  const descriptor = {
    platformId: platform.id, version: input.version, installer: 'compose-bundle@1',
    bundle: input.bundle, images: [...input.images].sort(),
  };
  let images: ReturnType<typeof artifactImages>;
  try {
    if (platform.variant === 'starter-template') return badRequest('Publish the source commit for a starter template.');
    marketplaceBundleManifest(descriptor.bundle, descriptor.images, platform.variant, descriptor.version);
    images = artifactImages(artifacts, artifactNamespace(platform.id, descriptor.version), descriptor.images);
  } catch {
    return badRequest('Verify the deployment recipe, secret declarations and exact pins in this release namespace.');
  }
  try {
    await Promise.all(images.map((image) => readArtifactGraph(artifacts.backend, image)));
  } catch {
    return badRequest('Push every pinned image and its layers to the marketplace registry before publishing.');
  }
  const result = await store.publishMarketplacePlatformRelease(teamId, descriptor);
  if (result === 'not-found') return notFound('platform', '');
  if (result === 'conflict') return send(operation, 409, {
    error: 'release-already-published', message: 'This version has a different pin. Publish a new version.',
  });
  if (result === 'created') await store.appendAudit({ actorKind: 'user', actorRef: personId, action: 'marketplace.platform.publish',
    target: `${platform.id}@${descriptor.version}`, detail: { teamId } });
  return send(operation, 200, summarize(descriptor, false));
}

export function platformCatalog(enabled: boolean, publisherRoute: typeof scoped, registryRoute: RegistryRoute,
  artifacts?: ArtifactConfig, customer?: ReturnType<typeof customerLaunch>, firstPartyPublisherTeam?: string, siteOrigin?: string,
  connect?: import('./stripe-connect.ts').StripeConnect, coverageSandbox = false): ExtensionDescriptor {
  const publishing = '/api/v1/teams/{teamId}/marketplace/platforms';
  function acquire(operation: 'acquireMarketplacePlatformRelease' | 'acquireMarketplaceArtifactRelease') {
    return registryRoute(operation === 'acquireMarketplacePlatformRelease' ? '/acquisitions' : '/bundle-acquisitions', operation,
      async ({ store }, request, installationId, registryDigest) => {
        const input = MarketplacePlatformAcquisitionInputSchema.safeParse(request.body);
        if (request.bodyError || !input.success) return badRequest('Supply a platform, published version, and descriptor digest.');
        try {
          if (!await store.verifyMarketplaceCredential(installationId, registryDigest)) return notFound('marketplace installation', '');
          const { platformId, version, descriptorDigest } = input.data;
          const entry = (await readPlatforms(store)).find(({ platform }) => platform.id === platformId);
          const descriptor = entry?.descriptors.find((release) => release.version === version);
          if (!entry || !descriptor) return notFound('marketplace release', '');
          const release = summarize(descriptor, true);
          if (release.descriptorDigest !== descriptorDigest) return send(operation, 409, {
            error: 'release-pin-mismatch', message: 'Refresh the catalog and approve the exact release digest.',
          });
          if (descriptor.bundle && operation === 'acquireMarketplacePlatformRelease') return send(operation, 409, {
            error: 'artifact-delivery-required', message: 'Use the OCI bundle acquisition endpoint for this version.',
          });
          if (!descriptor.bundle && operation === 'acquireMarketplaceArtifactRelease') return notFound('marketplace bundle', '');
          const receipt = await store.acquireMarketplacePlatformRelease(installationId, registryDigest, input.data, descriptor.bundle?.offer === 'maintenance');
          if (!receipt) return descriptor.bundle?.offer === 'maintenance' ? send(operation, 409, {
            error: 'maintenance-required', message: 'Renew this team’s maintenance coverage to acquire this release.',
          }) : notFound('marketplace installation', '');
          const fields = { ...receipt, variant: entry.platform.variant };
          const response = descriptor.bundle
            ? send('acquireMarketplaceArtifactRelease', 200, { ...fields, release: { ...release, bundle: descriptor.bundle } })
            : send('acquireMarketplacePlatformRelease', 200, { ...fields, release: { ...release, source: descriptor.source! } });
          return { ...response, headers: { 'cache-control': 'no-store' } };
        } catch { return unavailable(); }
      });
  }
  return {
    id: 'platform-catalog',
    requires: ['store', 'identity'],
    routes: [{
      method: 'GET', path: '/api/v1/marketplace/platforms/{platformId}/purchase', operationId: 'getMarketplacePurchaseOptions',
      async handle(_request, { platformId }, { store }) {
        if (!platformId || !/^[a-z0-9][a-z0-9.-]{0,127}$/.test(platformId)) return notFound('marketplace listing', '');
        if (!enabled) {
          if (!customer) return notFound('marketplace listing', '');
          const result = await customer.call('marketplace-purchase-options', { platformId });
          if (!result.ok) return result.status === 404 ? notFound('marketplace listing', '') : unavailable();
          return { ...send('getMarketplacePurchaseOptions', 200, result.body), headers: { 'cache-control': 'no-store' } };
        }
        if (!siteOrigin) return notFound('marketplace listing', '');
        try {
          const listingUrl = new URL(workspacePaths.marketplacePlatform(platformId), siteOrigin).href;
          // The spoke directs purchases to the hub. Keep its discovery payload readable by older installers.
          const offers = (await store.listMarketplaceOffers(platformId)).filter(row => row.offer.kind !== 'service-delivery').map(revision => {
            const { offer } = revision;
            if (offer.kind !== 'release' || !offer.connectedSeller) return revision;
            const { connectedSeller: _seller, ...terms } = offer;
            return { ...revision, offer: terms };
          });
          return { ...send('getMarketplacePurchaseOptions', 200, { listingUrl, offers }), headers: { 'cache-control': 'no-store' } };
        } catch { return unavailable(); }
      },
    }, {
      method: 'GET', path: '/api/v1/marketplace/projects/{projectId}/offers', operationId: 'listMarketplaceOffers',
      async handle(_request, { projectId }, { store }) {
        if (!enabled) return notFound('marketplace', '');
        if (!projectId || projectId.length > 128) return badRequest('Supply a marketplace project ID.');
        try { return send('listMarketplaceOffers', 200, (await store.listMarketplaceOffers(projectId)).filter(row => row.offer.kind !== 'service-delivery')); }
        catch { return unavailable(); }
      },
    }, publisherRoute('PUT', '/api/v1/teams/{teamId}/marketplace/offers/{offerId}/revisions/{revision}',
      'putMarketplaceOfferRevision', 'marketplace.manage', async ({ context: { store }, teamId, personId }, request, params) => {
        if (!enabled) return notFound('marketplace', '');
        const input = MarketplaceOfferInputSchema.safeParse(request.body);
        if (request.bodyError || !input.success || !/^\d+$/.test(params.revision ?? '')) return badRequest('Supply valid offer terms and a revision.');
        const revision = MarketplaceOfferRevisionSchema.safeParse({ id: params.offerId, sellerTeamId: teamId,
          revision: Number(params.revision), offer: input.data });
        if (!revision.success) return badRequest('Supply a valid offer ID and revision number.');
        const offer = revision.data.offer;
        const operation = 'putMarketplaceOfferRevision';
        if (offer.kind === 'service-delivery' || offer.sellerRevisionState || offer.description) {
          return send(operation, 409, { error: 'conflict', message: 'Review this offer through the seller workspace.' });
        }
        try {
          const current = await store.getMarketplaceOffer(revision.data.id);
          if (current?.offer.kind === 'service-delivery' || current?.offer.description || current?.offer.sellerRevisionState) {
            return send(operation, 409, { error: 'conflict', message: 'Review this offer through the seller workspace.' });
          }
          if (offer.kind === 'release') {
            if ((offer.releaseAccessOnly || offer.coverageInterval) && (teamId !== firstPartyPublisherTeam || !coverageSandbox ||
                offer.connectedSeller || offer.price.currency !== 'USD' || offer.price.amountMinor < 50 ||
                (offer.releaseAccessOnly && offer.coverageInterval))) {
              return send(operation, 409, { error: 'conflict', message: 'Use first-party sandbox billing for exact release access and monthly coverage.' });
            }
            if (offer.available && offer.connectedSeller) {
              const binding = await store.getMarketplaceSellerScope(teamId);
              const seller = connect && connect.teamId === teamId && binding?.enabled && binding.scope === connect.provider.scope
                ? await connect.status() : undefined;
              if (seller?.state !== 'ready' || seller.merchant?.name !== offer.connectedSeller.name ||
                  seller.merchant.supportUrl !== offer.connectedSeller.supportUrl || offer.price.currency !== 'USD' || offer.price.amountMinor < 50) {
                return send(operation, 409, { error: 'conflict', message: 'Finish sandbox seller onboarding and publish in USD with the verified business details.' });
              }
            }
            const { platformId, version, descriptorDigest } = offer.release;
            const descriptor = await store.getMarketplacePublisherRelease(teamId, platformId, version);
            if (!descriptor) return notFound('marketplace release', '');
            if (descriptor.bundle?.offer !== 'maintenance' || marketplacePlatformDescriptorDigest(descriptor) !== descriptorDigest) {
              return send(operation, 409, { error: 'conflict', message: 'Choose the exact digest of a published maintenance release.' });
            }
          } else if (offer.projectId === 'platfolio' ? teamId !== firstPartyPublisherTeam
            : !await store.getMarketplacePublisherPlatform(teamId, offer.projectId)) return notFound('marketplace project', '');
          const result = await store.saveMarketplaceOfferRevision(revision.data, personId);
          if (!result.ok) return result.code === 'not-found' ? notFound('marketplace offer', '')
            : send(operation, 409, { error: 'conflict', message: reasonOf(result) });
          return send(operation, 200, result.value);
        } catch { return unavailable(); }
      }), {
      method: 'GET', path: '/api/v1/marketplace/platforms', operationId: 'listMarketplacePlatforms',
      async handle(_request, _params, { store }) {
        if (!enabled) {
          if (!customer) return notFound('marketplace catalog', '');
          const result = await customer.call('marketplace-platforms');
          return result.ok ? { status: 200, body: result.body, headers: { 'cache-control': 'no-store' } } : unavailable();
        }
        try {
          const entries = await readPlatforms(store);
          return { ...send('listMarketplacePlatforms', 200, entries.map(({ platform }) => platform)), headers: { 'cache-control': 'no-store' } };
        } catch { return unavailable(); }
      },
    }, {
      method: 'GET', path: '/api/v1/marketplace/platforms/{platformId}/releases', operationId: 'listMarketplacePlatformReleases',
      async handle(_request, { platformId }, { store }) {
        if (!enabled) {
          if (!customer || !platformId) return notFound('marketplace platform', '');
          const result = await customer.call('marketplace-platform-releases', { platformId });
          if (!result.ok) return result.status === 404 ? notFound('marketplace platform', '') : unavailable();
          return { status: 200, body: result.body, headers: { 'cache-control': 'no-store' } };
        }
        try {
          const entries = await readPlatforms(store);
          const entry = entries.find(({ platform }) => platform.id === platformId);
          return entry
            ? { ...send('listMarketplacePlatformReleases', 200, entry.releases), headers: { 'cache-control': 'no-store' } }
            : notFound('marketplace platform', platformId ?? '');
        } catch { return unavailable(); }
      },
    }, publisherRoute('POST', publishing, 'createMarketplacePlatform', 'marketplace.manage', async ({ context, teamId, personId }, request) => {
      if (!enabled) return notFound('marketplace', '');
      const input = MarketplacePlatformCreationSchema.safeParse(request.body);
      if (request.bodyError || !input.success) return badRequest('Choose a platform name, slug, and variant.');
      const { store } = context;
      const result = await store.createMarketplacePlatform(teamId, input.data);
      if (!result.ok) return result.code === 'not-found' ? notFound('team', '')
        : send('createMarketplacePlatform', 409, { error: 'conflict', message: reasonOf(result) });
      await store.appendAudit({ actorKind: 'user', actorRef: personId, action: 'marketplace.platform.create',
        target: result.value.id, detail: { teamId } });
      return send('createMarketplacePlatform', 201, result.value);
    }), publisherRoute('POST', publishing + '/{platformId}/releases', 'publishMarketplacePlatformRelease', 'marketplace.manage',
      async ({ context, teamId, personId }, request, { platformId }) => {
        if (!enabled) return notFound('marketplace', '');
        const { store } = context;
        const platform = await store.getMarketplacePublisherPlatform(teamId, platformId ?? '');
        if (!platform) return notFound('platform', '');
        const input = MarketplacePlatformPublicationSchema.safeParse(request.body);
        if (request.bodyError || !input.success) return badRequest('Supply a stable version, a pinned repository revision, and image digests.');
        const starter = platform.variant === 'starter-template';
        if (!starter && input.data.images.length === 0) return badRequest('A shared service or hosted application needs at least one pinned image.');
        const descriptor = {
          ...input.data, platformId: platform.id,
          images: [...new Set(input.data.images)].sort(),
          installer: starter ? 'compose-source@1' : 'compose-image@1',
        };
        const result = await store.publishMarketplacePlatformRelease(teamId, descriptor);
        if (result === 'not-found') return notFound('platform', '');
        if (result === 'conflict') return send('publishMarketplacePlatformRelease', 409, {
          error: 'release-already-published', message: 'This version has a different pin. Publish a new version.',
        });
        if (result === 'created') await store.appendAudit({ actorKind: 'user', actorRef: personId, action: 'marketplace.platform.publish',
          target: `${platform.id}@${descriptor.version}`, detail: { teamId } });
        return send('publishMarketplacePlatformRelease', 200, summarize(descriptor, false));
      }), publisherRoute('POST', publishing + '/{platformId}/uploads', 'issueMarketplaceUploadGrant', 'marketplace.manage',
      async ({ context, teamId }, request, { platformId }) => {
        if (!enabled) return notFound('marketplace', '');
        const platform = await context.store.getMarketplacePublisherPlatform(teamId, platformId ?? '');
        if (!platform || platform.variant === 'starter-template') return notFound('platform', '');
        if (!artifacts) return unavailable();
        const input = MarketplaceArtifactVersionSchema.safeParse(request.body);
        if (request.bodyError || !input.success) return badRequest('Supply the stable version being prepared.');
        return { ...send('issueMarketplaceUploadGrant', 200, issueArtifactGrant(artifacts, artifactNamespace(platform.id, input.data.version))),
          headers: { 'cache-control': 'no-store' } };
      }), publisherRoute('POST', publishing + '/{platformId}/bundles', 'publishMarketplaceArtifactBundle', 'marketplace.manage',
      async ({ context, teamId, personId }, request, { platformId }) => {
        if (!enabled) return notFound('marketplace', '');
        const { store } = context;
        const platform = await store.getMarketplacePublisherPlatform(teamId, platformId ?? '');
        if (!platform || platform.variant === 'starter-template') return notFound('platform', '');
        if (!artifacts) return unavailable();
        const input = MarketplaceBundlePublicationSchema.safeParse(request.body);
        if (request.bodyError || !input.success) return badRequest('Supply the release recipe and all pinned image references.');
        return publishArtifactBundle('publishMarketplaceArtifactBundle', store, platform, teamId, personId, artifacts, input.data);
      }), publisherRoute('PUT', publishing + '/{platformId}/maintenance', 'setMarketplaceMaintenance', 'marketplace.manage',
      async ({ context, teamId, personId }, request, { platformId }) => {
        if (!enabled) return notFound('marketplace', '');
        const input = MarketplaceMaintenanceInputSchema.safeParse(request.body);
        if (request.bodyError || !input.success) return badRequest('Supply an eligible buyer team and coverage end time.');
        const { buyerTeamId, through } = input.data;
        if (!await context.store.setMarketplaceMaintenance(teamId, platformId ?? '', buyerTeamId, through)) return notFound('platform or buyer team', '');
        await context.store.appendAudit({ actorKind: 'user', actorRef: personId, action: 'marketplace.maintenance.set',
          target: platformId!, detail: { teamId } });
        return { status: 204, body: undefined };
      }), acquire('acquireMarketplacePlatformRelease'), acquire('acquireMarketplaceArtifactRelease'),
      registryRoute('/receipt-artifacts', 'readMarketplaceReceiptArtifacts', async ({ store }, request, installationId, registryDigest) => {
        const input = MarketplaceAcquisitionLookupSchema.safeParse(request.body);
        if (request.bodyError || !input.success) return badRequest('Supply the acquisition receipt ID.');
        try {
          const acquired = await store.findMarketplaceAcquisition(installationId, registryDigest, input.data.id);
          if (!acquired) return notFound('marketplace receipt', '');
          const approved = (await store.readMarketplaceCatalogPublications()).find(({ descriptor }) =>
            portablePublicationInstaller(descriptor.installer) && descriptor.platformId === acquired.release.platformId &&
            descriptor.version === acquired.release.version);
          const { platformId, version } = acquired.release;
          // A scoped staging receipt already proves the buyer's team and spoke. The publisher can be a different team.
          const preview = !approved && platformId.startsWith('platform-staging-')
            ? (await store.listMarketplacePublishedPlatformReleases()).find(({ descriptor }) =>
              descriptor.installer === retainedPublicationInstaller && descriptor.platformId === platformId && descriptor.version === version)
            : undefined;
          const legacy = approved || preview ? undefined : (await readPlatforms(store)).find(({ platform }) => platform.id === platformId);
          const variant = approved?.platform.variant ?? preview?.platform.variant ?? legacy?.platform.variant;
          const descriptor = approved?.descriptor ?? preview?.descriptor ?? legacy?.descriptors.find(item => item.version === version);
          if (!variant || !descriptor || marketplacePlatformDescriptorDigest(descriptor) !== acquired.release.descriptorDigest) {
            return notFound('marketplace receipt', '');
          }
          return { ...send('readMarketplaceReceiptArtifacts', 200, { ...acquired.receipt,
            variant, release: summarize(descriptor, true) }), headers: { 'cache-control': 'no-store' } };
        } catch { return unavailable(); }
      }),
      registryRoute('/pulls', 'issueMarketplacePullGrant', async ({ store }, request, installationId, registryDigest) => {
      const input = MarketplacePlatformAcquisitionInputSchema.safeParse(request.body);
      if (request.bodyError || !input.success) return badRequest('Supply the acquired release pin.');
      if (!artifacts) return unavailable();
      try {
        if (!await store.hasMarketplaceAcquisition(installationId, registryDigest, input.data)) return notFound('acquisition', '');
        const { platformId, version, descriptorDigest } = input.data;
        const descriptor = (await store.listMarketplacePublishedPlatformReleases()).find(({ descriptor: item }) =>
          item.platformId === platformId && item.version === version)?.descriptor;
        if (!descriptor?.bundle || descriptor.installer === publicPublicationInstaller || marketplacePlatformDescriptorDigest(descriptor) !== descriptorDigest) return notFound('acquisition', '');
        const retained = descriptor.installer === retainedPublicationInstaller
          ? descriptor.images.map(approvedArtifactCoordinates).filter((image) => image !== undefined) : undefined;
        const namespace = retained ? retained[0]?.namespace : artifactNamespace(platformId, version);
        if (!namespace || retained?.some((entry) => entry.host !== new URL(artifacts.origin).host || entry.namespace !== namespace)) {
          return notFound('acquisition', '');
        }
        const images = retained?.map(({ image }) => image) ?? artifactImages(artifacts, namespace, descriptor.images);
        return { ...send('issueMarketplacePullGrant', 200, issueArtifactGrant(artifacts, namespace, images)),
          headers: { 'cache-control': 'no-store' } };
      } catch { return unavailable(); }
    })],
  };
}
