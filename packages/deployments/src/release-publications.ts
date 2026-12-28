import { createHash, randomUUID } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import { portableInstallRecipe } from '@platfolio/manifest';
import { composeRuntimeSource } from '../../contracts/src/app-draft.ts';
import { approvedArtifactNamespace, marketplacePublicationDigest as publicationDigest, type MarketplacePublicationIntent } from '../../contracts/src/marketplace-publication.ts';
import type { StoredWorkspaceReview } from '../../contracts/src/workspace-review.ts';
import type { PublicationDraftRecord } from '../../contracts/src/spoke-publication-draft.ts';
import type { GithubBuildObservation, GithubBuildRequest, GithubBuildResult } from '../../contracts/src/github-build.ts';
import type { GithubPublicSourceRelease } from '../../contracts/src/github-connection.ts';
import { appSourcePin, type AppDraftScope } from './app-drafts.ts';
import type { DeploymentReview } from './deployment-reviews.ts';
import { privateFleetReleasePin } from './deployment-evidence.ts';
import { registryBuildNamespace } from '../../contracts/src/spoke-registry-key.ts';
import { operationQueue } from './operation-queue.ts';
import { verifiedBuildPin } from './verified-build.ts';
import type { prepareTaggedPlatformRelease } from './tagged-platform-release.ts';

type Model = components['schemas'];
type ListingData = { listing: Model['ListingWrite']; request: string };
type SourceRun = { status: 'pending' | 'running' | 'verified' | 'uncertain' | 'failed'; observedAt: string; runId?: number };
type DraftData = { release: Model['Release']; projection: Model['ReleasePublicationProjection']; deploymentId?: string;
  appId?: string; environment?: string; listingRevision: string; request: string;
  submission?: { operationId: string; startedAt: string; actorId?: string; release?: Model['Release']; conflict?: boolean; sourceRun?: SourceRun } };
export type ReleasePublicationReview = { kind: 'release-publication'; plan: Model['Plan']; draftId: string; listingRevision: string };
type PublicationStore = Pick<Store, 'getTeamMember' | 'readTeamDirectory' | 'listPublicationDrafts' | 'readPublicationDraft' |
  'writePublicationDraft' | 'readWorkspaceReview' | 'findWorkspaceReviewByRequest' | 'reserveWorkspaceReview' |
  'readAppDeploymentEvidence' | 'readAppBuild' | 'findAppDefinition' | 'findAppDraft'>;

const identity = (prefix: string, input: unknown) => prefix + '-' + publicationDigest(input).slice(7, 40);
const conflict = { status: 409, reason: 'The listing or release changed. Reopen Publishing before continuing.' } as const;
const invalid = (reason: string) => ({ status: 422, reason } as const);
const publicUpstream = /^(?:docker\.io|ghcr\.io)\/[a-z0-9._/-]+@sha256:[a-f0-9]{64}$/;
const revision = () => '"' + randomUUID() + '"';
const draftData = (record: PublicationDraftRecord) => record.document as DraftData;
const listingData = (record: PublicationDraftRecord) => record.document as ListingData;

function publisherRelease({ release, projection, submission }: DraftData): Model['Release'] {
  const accepted = submission?.release;
  if (!accepted) return release;
  const repositories = new Map(projection.images?.map(({ service, digest, repository }) => [service + '@' + digest, repository]));
  const images = accepted.pin.images?.map(({ service, digest }) => {
    const repository = repositories.get(service + '@' + digest);
    return { service, digest, ...(repository ? { repository } : {}) };
  });
  return { ...release, pin: { ...accepted.pin, ...(images ? { images } : {}) },
    ...(accepted.publishedAt ? { publishedAt: accepted.publishedAt } : {}) };
}

function withoutStatus({ status: _status, ...listing }: Model['ListingWrite']) {
  return listing;
}

export function releasePublications(store: PublicationStore, siteOrigin: string, installationId: string, options: {
  hubRegistry?: string;
  verifyPrivateImages?: (references: string[]) => Promise<string | undefined>;
  checkPublicImage?: (reference: string) => Promise<boolean>;
  readVisibility?: (teamId: string, listingId: string) => Promise<Model['Listing']['status'] | undefined>;
  submit?: (input: MarketplacePublicationIntent, scope: AppDraftScope) => Promise<{ status: number; release?: Model['Release'] }>;
  prepareTagged?: typeof prepareTaggedPlatformRelease;
  prepareAutomation?: (scope: AppDraftScope, source: Model['TaggedComposePin'], selection: Model['TaggedComposeAutomationSelection']) =>
    Promise<Model['TaggedComposeAutomationPin'] | undefined>;
  hubListings?: (teamId: string) => Promise<Model['Listing'][]>;
  hubReleases?: (teamId: string, slug: string) => Promise<Model['Release'][]>;
  checkPublicSource?: (source: GithubPublicSourceRelease) => Promise<Model['SourceReleaseMaterials'] | undefined>;
  sourceCi?: {
    teamId?: string;
    dispatch: (input: GithubBuildRequest) => Promise<GithubBuildResult | undefined>;
    observe: (input: GithubBuildObservation) => Promise<GithubBuildResult | undefined>;
  };
} = {}) {
  const hasRole = async (scope: AppDraftScope, owner = false) => {
    const member = await store.getTeamMember(scope.teamId, scope.personId);
    return !member.ok ? 404 as const : owner && member.value.role !== 'owner' ? 403 as const : undefined;
  };
  async function findPublished(teamId: string, listingId: string) {
    return (await store.listPublicationDrafts(teamId, 'release')).map(draftData)
      .find(({ release }) => release.listingId === listingId && release.status === 'published');
  }
  async function presentListing(scope: AppDraftScope, record: PublicationDraftRecord): Promise<Model['Listing']> {
    const { listing } = listingData(record);
    const published = await findPublished(scope.teamId, record.id);
    const remote = published?.submission?.release?.listingId;
    const visibility = remote && await options.readVisibility?.(scope.teamId, remote);
    const team = (await store.readTeamDirectory(scope.personId)).find(({ team }) => team.id === scope.teamId);
    return { id: record.id, slug: listing.slug, title: listing.title, kind: listing.kind, summary: listing.summary,
      status: visibility || published?.projection.visibility || listing.status || 'draft', publisher: { handle: team?.team.name ?? 'private-team', displayName: team?.profile.displayName ?? 'Private team', public: team?.profile.public ?? false },
      ...(listing.presentation ? { presentation: listing.presentation } : {}),
      ...(listing.requirements ? { requirements: listing.requirements } : {}),
      ...(listing.support ? { support: listing.support } : {}) };
  }
  async function publishedTarget(scope: AppDraftScope, id: string) {
    const record = await listingRecord(scope, id);
    if (!record) return;
    const entry = await findPublished(scope.teamId, id);
    const idOnHub = entry?.submission?.release?.listingId;
    if (idOnHub) return { title: listingData(record).listing.title, id: idOnHub };
  }

  function catalogRecord(teamId: string, listing: Model['Listing']): PublicationDraftRecord {
    const { slug, kind, title, summary, presentation, status } = listing;
    const id = identity('listing', [teamId, slug]);
    const document: ListingData = { request: '', listing: { slug, kind, title, summary: summary ?? "",
      ...(presentation ? { presentation } : {}), ...(status === 'unlisted' ? { status } : {}) } };
    return { id, teamId, kind: 'listing', revision: '"catalog-' + publicationDigest(document).slice(7) + '"', document };
  }

  async function listingRecord(scope: AppDraftScope, id: string) {
    const found = await store.readPublicationDraft(scope.teamId, id);
    if (found?.kind === 'listing') return found;
    const item = (await options.hubListings?.(scope.teamId))?.find(({ slug }) =>
      id === identity('listing', [scope.teamId, slug]));
    if (item && item.status !== 'retired') return catalogRecord(scope.teamId, item);
  }
  async function writeListing(scope: AppDraftScope, listing: Model['ListingWrite'], key: string,
    update?: { id: string; previousRevision: string }) {
    const denied = await hasRole(scope, true);
    if (denied) return { status: denied };
    const id = identity('listing', [scope.teamId, listing.slug]);
    if (update && update.id !== id) return invalid('Keep the saved listing URL when editing its details.');
    const previous = await listingRecord(scope, id);
    if (previous && listingData(previous).request === '') return conflict;
    const request = publicationDigest([scope.personId, key, listing]);
    if (previous && listingData(previous).request === request) return { status: update ? 200 as const : 201 as const,
      body: await presentListing(scope, previous), etag: previous.revision };
    if (update && previous?.revision !== update.previousRevision) return { status: 412 as const };
    if (update && (await store.listPublicationDrafts(scope.teamId, 'release')).map(draftData)
      .some(({ release, submission }) => release.listingId === id && (release.status === 'published' || submission))) return conflict;
    const saved = await store.writePublicationDraft({ id, teamId: scope.teamId, kind: 'listing', revision: revision(),
      document: { listing, request } satisfies ListingData }, update?.previousRevision);
    if (!saved) return conflict;
    return { status: update ? 200 as const : 201 as const, body: await presentListing(scope, saved), etag: saved.revision };
  }

  async function createDraft(scope: AppDraftScope, input: Model['ReleaseDraft'], key: string) {
    const denied = await hasRole(scope, true);
    if (denied) return { status: denied };
    const listing = await listingRecord(scope, input.listingId);
    if (!listing) return { status: 404 as const };
    const listingValue = withoutStatus(listingData(listing).listing);
    if ('taggedCompose' in input) {
      if (!options.prepareTagged) return invalid('Open Publishing on the hub to review a tagged Compose recipe.');
      let prepared;
      try {
        prepared = await options.prepareTagged(input.taggedCompose, listingValue);
        for (const reference of prepared.refs) {
          if (!await options.checkPublicImage?.(reference)) return invalid('Verify public access to every pinned release image.');
        }
      } catch {
        return invalid('Verify the exact GitHub tag, supported Compose recipe, and public image digests.');
      }
      const { taggedCompose, recipe, images } = prepared;
      const automation = input.automation && await options.prepareAutomation?.(scope, taggedCompose, input.automation);
      if (input.automation && !automation) return invalid('Enable the GitHub integration and select the release workflow from this exact tag.');
      const visibility = listingData(listing).request === '' ? (listingData(listing).listing.status === 'unlisted' ? 'unlisted' : 'published') : input.visibility;
      const projection: Model['ReleasePublicationProjection'] = { listing: listingValue, version: taggedCompose.tag, taggedCompose,
        visibility, delivery: 'public_upstream', recipe, images, ...(automation ? { automation } : {}), ...(input.changes ? { changes: input.changes } : {}) };
      return saveDraft(scope, listing, { kind: 'source', digest: publicationDigest(projection), sourceCommit: taggedCompose.commit,
        sourceTag: taggedCompose.tag, composeDigest: taggedCompose.compose.digest, recipeDigest: recipe.digest,
        images: images.map(({ service, digest, repository }) => ({ service, digest, repository })) }, projection, key, {});
    }
    if (!('deploymentId' in input)) {
      const app = await store.findAppDraft(scope.teamId, { slug: listingValue.slug });
      const definition = app?.compose;
      const source = definition?.repositorySource;
      const pin = appSourcePin(definition);
      if (listingValue.kind !== 'starter_template' || !app || !definition || !source?.tag ||
          source.tag !== input.version || source.tag.length > 80 || !pin || pin.digest !== input.pin.digest || input.pin.sourceCommit !== source.commit ||
          input.sourceConnectionId && input.sourceConnectionId !== 'github') {
        return invalid('Choose the exact tagged source of this starter.');
      }
      const overrides = definition.overrides ?? [];
      const profiles = definition.profiles ?? [];
      const materials = await options.checkPublicSource?.({ ...source, tag: source.tag, overrides: overrides.map(({ filename }) => filename),
        profiles, ...(input.publicationWorkflow ? { publicationWorkflow: input.publicationWorkflow } : {}) });
      if (!materials || materials.commit !== source.commit || materials.repository.toLowerCase() !== source.repository.toLowerCase() ||
          materials.compose.path !== source.composePath ||
          materials.compose.digest !== 'sha256:' + createHash('sha256').update(definition.text).digest('hex') ||
          publicationDigest(materials.overrides) !== publicationDigest(overrides.map(({ filename: path, digest }) => ({ path, digest }))) ||
          publicationDigest(materials.profiles) !== publicationDigest(profiles)) {
        return invalid('Verify the tagged files in a public repository and choose an eligible publication workflow.');
      }
      const projection: Model['ReleasePublicationProjection'] = { listing: listingValue, version: source.tag,
        delivery: 'source', visibility: listingData(listing).listing.status === 'unlisted' ? 'unlisted' : 'published',
        sourceMaterials: materials, ...(input.changes ? { changes: input.changes } : {}) };
      return saveDraft(scope, listing, { ...pin, composeDigest: materials.compose.digest, digest: publicationDigest([source.tag, materials]) },
        projection, key, { appId: app.id });
    }
    const saved = await store.readWorkspaceReview(input.deploymentId, scope.personId);
    const review = saved?.document as DeploymentReview | undefined;
    const appId = review?.plan.scope.appId;
    const environment = review?.plan.scope.environment;
    if (!appId || !environment || review?.kind !== 'deployment' || saved?.teamId !== scope.teamId) return { status: 404 as const };
    const evidence = await store.readAppDeploymentEvidence({ id: input.deploymentId, teamId: scope.teamId, appId, environment, personId: scope.personId });
    const record = evidence?.record;
    const plan = review.providerPlan?.environments[0];
    if (!record || record.state !== 'succeeded' || !plan) return invalid('Verify the selected deployment before drafting a release.');
    const observed = new Map(record.observed?.map(({ service, digest }) => [service, digest]));
    if (observed.size !== plan.services.length || !plan.services.every(({ name, digest }) => observed.get(name) === digest)) {
      return invalid('Confirm the exact running images before drafting a release.');
    }
    const build = review.buildId ? await store.readAppBuild(review.buildId) : undefined;
    const tagged = verifiedBuildPin(build);
    const fleet = input.version && privateFleetReleasePin(review);
    const pin = tagged ?? (fleet || undefined);
    const version = tagged?.sourceTag ?? (fleet ? input.version : undefined);
    if (!pin?.composeDigest || !version || version.length > 80 || !pin.images?.length ||
      pin.digest !== review.plan.proposed?.digest || pin.images.length !== observed.size ||
      !pin.images.every(({ service, digest }) => observed.get(service) === digest) ||
      (tagged && (!build || build.teamId !== scope.teamId || build.appId !== appId || input.version && input.version !== version))) {
      return invalid('Choose verified images and the exact tagged or approved release version.');
    }
    const definition = await store.findAppDefinition(scope.teamId, appId, pin.composeDigest);
    if (!definition?.compose || definition.slug !== listingValue.slug || listingValue.kind === 'starter_template' ||
      (tagged && definition.compose.repositorySource?.tag !== version) ||
      (fleet && (definition.compose.repositorySource || definition.acquisition || listingValue.kind !== 'hosted_application'))) {
      return invalid('Choose the verified deployment for this hosted app’s listing.');
    }
    if (listingValue.kind === 'shared_service' && environment !== 'production') {
      return invalid('Verify the production deployment before drafting a shared service release.');
    }
    if (input.delivery === 'private_proxy') return invalid('Connect and verify a buyer-accessible proxy route before using private upstream delivery.');
    if (fleet) {
      if (input.delivery !== 'hub_registry') return invalid('Retain the reviewed staging images at the hub.');
      const references = plan.services.map(({ image, digest }) => image + '@' + digest);
      const origin = await options.verifyPrivateImages?.(references);
      const host = origin && new URL(origin).host;
      const namespace = registryBuildNamespace(scope.teamId, listingValue.slug);
      if (!host || !plan.services.every(({ name, image }) => image.startsWith(host + '/' + namespace + '/' + name + ':'))) {
        return invalid('Verify the exact images in this app’s private spoke registry.');
      }
    }
    const check = new Map<string, Promise<boolean>>();
    const images: Model['ReleaseImage'][] = [];
    for (const image of pin.images) {
      const upstream = build?.upstream?.[image.service];
      const publicReference = upstream && publicUpstream.test(upstream) && upstream.endsWith('@' + image.digest) ? upstream : undefined;
      let eligible = publicReference && check.get(publicReference);
      if (publicReference && !eligible && input.delivery !== 'hub_registry') {
        eligible = options.checkPublicImage?.(publicReference) ?? Promise.resolve(false);
        check.set(publicReference, eligible);
      }
      if (publicReference && eligible && await eligible) {
        images.push({ service: image.service, digest: image.digest, repository: publicReference.split('@')[0]!,
          ...('mediaType' in image && typeof image.mediaType === 'string' ? { mediaType: image.mediaType } : {}), delivery: 'public_upstream' });
      } else {
        if (input.delivery === 'public_upstream') return invalid('The exact image for ' + image.service + ' is not verified for public delivery.');
        if (!options.hubRegistry) return invalid('Connect a hub registry before choosing retained delivery.');
        images.push({ service: image.service, digest: image.digest, repository: '',
          ...('mediaType' in image && typeof image.mediaType === 'string' ? { mediaType: image.mediaType } : {}), delivery: 'hub_registry' });
      }
    }
    const retained = images.filter((image) => image.delivery === 'hub_registry');
    if (retained.length) {
      const namespace = approvedArtifactNamespace(listingValue.slug, version, retained);
      for (const image of retained) image.repository = options.hubRegistry + '/' + namespace + '/' + image.service;
    }
    let recipe: Model['InstallRecipe'];
    try {
      recipe = portableInstallRecipe(composeRuntimeSource(definition.compose), plan, images,
        { name: listingValue.slug, version, title: listingValue.title, summary: listingValue.summary });
    } catch (error) { return invalid(error instanceof Error ? error.message : 'Check the portable release recipe.'); }
    const delivery = new Set(images.map((image) => image.delivery)).size > 1 ? 'mixed' : images[0]!.delivery;
    const projection: Model['ReleasePublicationProjection'] = { listing: listingValue, version, visibility: input.visibility,
      delivery, recipe, images, ...(input.offer === 'maintenance' ? { offer: input.offer } : {}),
      ...(input.changes ? { changes: input.changes } : {}) };
    return saveDraft(scope, listing, pin, projection, key, { deploymentId: input.deploymentId, appId, environment });
  }

  async function saveDraft(scope: AppDraftScope, listing: PublicationDraftRecord, pin: Model['Pin'],
    projection: Model['ReleasePublicationProjection'], key: string, target: Pick<DraftData, 'deploymentId' | 'appId' | 'environment'>) {
    const id = identity('release', [listing.id, projection.version]);
    const release: Model['Release'] = { id, listingId: listing.id, version: projection.version, kind: projection.listing.kind,
      pin, status: 'draft', delivery: projection.delivery,
      ...(projection.sourceMaterials ? { sourceMaterials: projection.sourceMaterials } : {}), ...(projection.changes ? { changes: projection.changes } : {}) };
    const existing = await store.readPublicationDraft(scope.teamId, id);
    const request = publicationDigest([scope.personId, key, projection, target]);
    if (existing?.kind === 'release' && draftData(existing).request === request) return { status: 201 as const, body: draftData(existing).release };
    if (existing && (existing.kind !== 'release' || draftData(existing).release.status === 'published' || draftData(existing).submission)) return conflict;
    const data: DraftData = { release, projection, ...target, listingRevision: listing.revision, request };
    const stored = await store.writePublicationDraft({ id, teamId: scope.teamId, kind: 'release', revision: revision(), document: data },
      existing?.revision);
    return stored ? { status: 201 as const, body: release } : conflict;
  }

  async function plan(scope: AppDraftScope, input: Model['PublicationPlan'], key: string) {
    const denied = await hasRole(scope, true);
    if (denied) return { status: denied };
    const draft = await store.readPublicationDraft(scope.teamId, input.draftReleaseId);
    if (draft?.kind !== 'release') return { status: 404 as const };
    const { projection, release, appId, environment, listingRevision, submission } = draftData(draft);
    const listing = await listingRecord(scope, release.listingId);
    if (!listing || listing.revision !== listingRevision || release.pin.digest !== input.expectedPinDigest) return conflict;
    if (submission) {
      const previous = await store.readWorkspaceReview(submission.operationId, scope.personId);
      const review = previous?.document as ReleasePublicationReview | undefined;
      return review?.kind === 'release-publication' ? { status: 201 as const, body: review.plan, location: review.plan.review!.href } : conflict;
    }
    const digest = publicationDigest([installationId, release.id, projection]);
    const requestKey = publicationDigest(key).slice(7);
    const prior = await store.findWorkspaceReviewByRequest(scope.teamId, scope.personId, requestKey);
    if (prior) {
      const stored = prior.document as ReleasePublicationReview;
      return stored.kind === 'release-publication' && prior.intentDigest === digest
        ? { status: 201 as const, body: stored.plan, location: stored.plan.review!.href } : conflict;
    }
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    const retainedDelivery = projection.delivery === 'hub_registry' || projection.delivery === 'mixed';
    const canSubmit = options.submit && (projection.delivery === 'public_upstream' ||
      (retainedDelivery && options.hubRegistry) || (projection.delivery === 'source' && options.sourceCi && options.checkPublicSource));
    const review: Model['Plan'] = { id, digest, scope: { installationId, teamId: scope.teamId, ...(appId ? { appId } : {}),
      ...(environment ? { environment } : {}) }, action: 'publish_release', approval: 'human', expiresAt, blockers: canSubmit ? [] : [{
        code: 'unsupported_capability', message: retainedDelivery ? 'Connect to a marketplace with a hub registry to publish these images.'
          : 'This workspace cannot submit a release with this delivery mode.' }],
      changes: ['Publish ' + projection.listing.title + ' ' + projection.version +
        (projection.delivery === 'source' ? ' after verifying its reviewed GitHub Actions run.' : ' with its reviewed images and install recipe.')],
      proposed: release.pin, publication: projection, review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href } };
    const record = await store.reserveWorkspaceReview({ id, teamId: scope.teamId, actorId: scope.personId, requestKey,
      intentDigest: digest, digest, expiresAt, document: { kind: 'release-publication', plan: review, draftId: draft.id,
        listingRevision } satisfies ReleasePublicationReview });
    if (!record) return conflict;
    const result = (record.document as ReleasePublicationReview).plan;
    return { status: 201 as const, body: result, location: result.review!.href };
  }

  const running = new Map<string, Promise<void>>();
  const waitingLimit = 60 * 60_000;
  const needsSourceCheck = (entry: NonNullable<DraftData['submission']>) =>
    !entry.release && !entry.conflict && entry.sourceRun && entry.sourceRun.status !== 'failed' &&
    entry.sourceRun.status !== 'verified' && Date.now() - Date.parse(entry.startedAt) < waitingLimit &&
    Date.now() - Date.parse(entry.sourceRun.observedAt) >= 10_000;

  function presentSubmission(review: ReleasePublicationReview, submission: NonNullable<DraftData['submission']>, publisher?: { slug: string; listingId: string }) {
    const { operationId: id, startedAt, release, conflict: conflicted } = submission;
    const href = new URL('/dashboard/operations/' + id, siteOrigin).href;
    const back = publisher && new URL('/dashboard/teams/' + encodeURIComponent(publisher.slug) + '/publishing/' +
      encodeURIComponent(publisher.listingId), siteOrigin).href;
    const source = review.plan.publication?.sourceMaterials;
    const tagged = review.plan.publication?.taggedCompose;
    const listingLink = tagged && publisher && release && new URL('/dashboard/teams/' + encodeURIComponent(publisher.slug) +
      '/marketplace?' + new URLSearchParams({ view: 'platforms', listing: release.listingId, release: release.id }), siteOrigin).href;
    const verifiedRun = submission.sourceRun?.status === 'verified';
    const runFailed = submission.sourceRun?.status === 'failed';
    const failed = conflicted || runFailed;
    const working = running.has(id) || submission.sourceRun?.status === 'running' && Date.now() - Date.parse(startedAt) < waitingLimit;
    const run = source && submission.sourceRun?.runId;
    const runLink = run ? { rel: 'workflow', href: 'https://github.com/' + source.repository + '/actions/runs/' + run } : undefined;
    const body: Model['Operation'] = {
      id, action: 'publish_release', scope: review.plan.scope, createdAt: startedAt, planId: id,
      state: release ? 'succeeded' : failed ? 'failed' : working ? 'applying' : 'uncertain', retryable: !release && !failed && !working,
      link: { href, rel: 'operation' },
      blockers: release || working ? [] : [{ code: failed ? 'precondition_failed' : 'integration_unverified',
        message: runFailed ? 'The reviewed GitHub Actions run failed or its source changed. Review the publication again.'
          : conflicted ? 'The hub rejected this listing, version or approval. Review the publication again.'
          : source && !verifiedRun ? 'Platfolio is waiting to confirm the exact GitHub Actions run. Retry its status check.'
          : 'The hub has not confirmed this release. Check artifact availability and retry the approved submission.' }],
      evidence: [
        ...(runLink ? [{ source: 'worker' as const, freshness: 'current' as const,
          result: verifiedRun ? 'verified' as const : runFailed ? 'failed' as const : 'pending' as const,
          reference: 'GitHub Actions run ' + run, link: runLink, observedAt: submission.sourceRun!.observedAt }] : []),
        ...(release ? [{ source: 'worker' as const, freshness: 'current' as const, result: 'verified' as const, reference: release.id,
          ...(release.publishedAt ? { observedAt: release.publishedAt } : {}), ...(back ? { link: { href: back, rel: 'publishing' } } : {}) },
          ...(listingLink ? [{ source: 'platfolio' as const, freshness: 'current' as const, result: 'verified' as const,
            reference: release.listingId, link: { rel: 'catalog_release', href: listingLink } }] : [])] : []),
      ],
    };
    return { status: 202, body, location: href } as const;
  }

  async function publicationRecord(review: ReleasePublicationReview, saved: StoredWorkspaceReview) {
    if (review.plan.scope.installationId !== installationId || review.plan.scope.teamId !== saved.teamId ||
        await hasRole({ teamId: saved.teamId, personId: saved.actorId }, true)) return;
    const draft = await store.readPublicationDraft(saved.teamId, review.draftId);
    if (draft?.kind === 'release') return draft;
  }

  async function readSubmission(review: ReleasePublicationReview, saved: StoredWorkspaceReview) {
    const draft = await publicationRecord(review, saved);
    const entry = draft && draftData(draft).submission;
    if (!draft || entry?.operationId !== saved.id) return;
    if (needsSourceCheck(entry)) startSubmission(draft, saved);
    const team = (await store.readTeamDirectory(saved.actorId)).find((item) => item.team.id === saved.teamId);
    return presentSubmission(review, entry, team && { slug: team.team.name, listingId: draftData(draft).release.listingId });
  }

  async function apply(review: ReleasePublicationReview, saved: StoredWorkspaceReview, approvalId: string, retry = false) {
    if (approvalId !== saved.approvalId || !options.submit || review.plan.blockers.length) return conflict;
    let draft = await publicationRecord(review, saved);
    if (!draft) return { status: 404 } as const;
    const data = draftData(draft);
    const prior = data.submission;
    if (prior?.operationId === saved.id && (prior.release || prior.conflict || prior.sourceRun?.status === 'failed')) return (await readSubmission(review, saved))!;
    if (prior && prior.operationId !== saved.id || retry && !prior ||
        !prior && Date.parse(saved.expiresAt) <= Date.now()) return conflict;
    const scope = { teamId: saved.teamId, personId: saved.actorId };
    const listing = await listingRecord(scope, data.release.listingId);
    if (!listing || listing.revision !== review.listingRevision || data.listingRevision !== review.listingRevision ||
        publicationDigest([installationId, draft.id, data.projection]) !== saved.digest) return conflict;
    if (!prior) {
      const startedAt = new Date().toISOString();
      const start = { operationId: saved.id, startedAt, ...(data.projection.sourceMaterials
        ? { actorId: saved.actorId, sourceRun: { status: 'pending' as const, observedAt: startedAt } } : {}) };
      draft = await store.writePublicationDraft({ ...draft, revision: revision(),
        document: { ...data, submission: start } satisfies DraftData }, draft.revision);
      if (!draft) return await readSubmission(review, saved) ?? conflict;
    }
    startSubmission(draft, saved, !prior);
    return await readSubmission(review, saved) ?? conflict;
  }

  function startSubmission(draft: PublicationDraftRecord, saved: StoredWorkspaceReview, dispatch = false) {
    if (!running.has(saved.id)) {
      running.set(saved.id, submit(draft, saved, dispatch).catch(() => undefined).finally(() => running.delete(saved.id)));
    }
  }

  async function checkSourceRun(draft: PublicationDraftRecord, saved: StoredWorkspaceReview, dispatch: boolean) {
    const active = draftData(draft);
    const source = active.projection.sourceMaterials;
    const current = active.submission?.sourceRun;
    if (!source || !current || !options.sourceCi) return;
    if (current.status === 'verified') return draft;
    if (current.status === 'failed') return;
    const input: GithubBuildObservation = { repository: source.repository, tag: active.projection.version,
      commit: source.commit, buildId: saved.id, workflow: source.publicationWorkflow.slice('.github/workflows/'.length), attempt: 1,
      ...(current.runId ? { runId: current.runId } : {}) };
    if (dispatch) {
      const reviewed = await options.checkPublicSource?.({ repository: source.repository, tag: active.projection.version,
        commit: source.commit, composePath: source.compose.path, overrides: source.overrides.map(({ path }) => path),
        profiles: source.profiles, ...(source.inventory ? { inventory: source.inventory.path } : {}),
        publicationWorkflow: source.publicationWorkflow });
      if (!reviewed || publicationDigest(reviewed) !== publicationDigest(source)) {
        await store.writePublicationDraft({ ...draft, revision: revision(),
          document: { ...active, submission: { ...active.submission!, sourceRun: {
            ...current, status: 'failed', observedAt: new Date().toISOString(),
          } } } satisfies DraftData }, draft.revision);
        return;
      }
    }
    const result = dispatch ? await options.sourceCi.dispatch(input) : await options.sourceCi.observe(input);
    const matchedRun = result && 'runId' in result && result.repositoryId === source.repositoryId &&
      (!current.runId || result.runId === current.runId) ? result : undefined;
    const status: SourceRun['status'] = matchedRun?.state === 'built' ? 'verified'
      : matchedRun?.state === 'failed' || result?.state === 'blocked' ? 'failed'
      : matchedRun?.state === 'running' ? 'running' : 'uncertain';
    const runId = matchedRun?.runId ?? current.runId;
    const savedRun = await store.writePublicationDraft({ ...draft, revision: revision(),
      document: { ...active, submission: { ...active.submission!, sourceRun: {
        status, observedAt: new Date().toISOString(), ...(runId ? { runId } : {}),
      } } } satisfies DraftData }, draft.revision);
    if (status === 'verified') return savedRun;
  }

  async function submit(record: PublicationDraftRecord, saved: StoredWorkspaceReview, dispatch: boolean) {
    const draft = draftData(record).projection.sourceMaterials ? await checkSourceRun(record, saved, dispatch) : record;
    if (!draft) return;
    const active = draftData(draft);
    const response = await options.submit!({ draftReleaseId: draft.id, planId: saved.id, digest: saved.digest, projection: active.projection }, { teamId: saved.teamId, personId: saved.actorId });
    const result = response.release;
    const sameSource = active.projection.sourceMaterials && result?.sourceMaterials && result.pin.kind === 'source' &&
      result.pin.sourceCommit === active.projection.sourceMaterials.commit && result.pin.composeDigest === active.projection.sourceMaterials.compose.digest &&
      publicationDigest(result.sourceMaterials) === publicationDigest(active.projection.sourceMaterials);
    const sameImages = result?.pin.kind === 'release' && result.pin.recipeDigest === active.projection.recipe?.digest &&
      publicationDigest(result.pin.images?.map(({ service, digest }) => [service, digest]).sort()) ===
        publicationDigest(active.projection.images?.map(({ service, digest }) => [service, digest]).sort());
    const release = result?.status === 'published' && result.delivery === active.projection.delivery &&
      result.kind === active.projection.listing.kind && result.version === active.projection.version &&
      (sameSource || sameImages) ? result : undefined;
    if (release || [409, 422].includes(response.status)) {
      await store.writePublicationDraft({ ...draft, revision: revision(), document: {
        ...active, release: release ? { ...active.release, status: 'published' } : active.release,
        submission: { ...active.submission!, ...(release ? { release } : { conflict: true }) },
      } satisfies DraftData }, draft.revision);
    }
  }

  const team = options.sourceCi?.teamId;
  const queue = team && operationQueue({
    intervalMs: 10_000,
    async pending() {
      const rows = await store.listPublicationDrafts(team, 'release');
      return rows.filter((row) => {
        const { submission } = draftData(row);
        return submission?.actorId && needsSourceCheck(submission);
      });
    },
    async run(draft) {
      const data = draftData(draft);
      const entry = data.submission;
      if (!entry?.actorId || running.has(entry.operationId)) return;
      const saved = await store.readWorkspaceReview(entry.operationId, entry.actorId);
      const review = saved?.document as ReleasePublicationReview | undefined;
      if (!saved?.approvalId || review?.kind !== 'release-publication' || review.draftId !== draft.id ||
          saved.digest !== publicationDigest([installationId, draft.id, data.projection])) return;
      const scoped = await publicationRecord(review, saved);
      if (!scoped || scoped.revision !== draft.revision) return;
      startSubmission(scoped, saved);
      await running.get(saved.id);
    },
    reportFailure: () => console.warn('A source publication status check did not finish'),
  });
  return { writeListing, createDraft, plan, apply, readSubmission, publishedTarget,
    async close() {
      if (queue) await queue.close();
      await Promise.all(running.values());
    },
    async getListing(scope: AppDraftScope, id: string) {
      const denied = await hasRole(scope);
      if (denied) return { status: denied };
      const record = await listingRecord(scope, id);
      if (!record) return { status: 404 as const };
      const existing = listingData(record).request === '';
      const catalog = existing && (await options.hubListings?.(scope.teamId))?.find(({ slug }) => slug === listingData(record).listing.slug);
      const body = catalog ? { ...catalog, id } : await presentListing(scope, record);
      if (options.prepareTagged) {
        const candidates = (await store.listPublicationDrafts(scope.teamId, 'release')).map(draftData)
          .filter(({ release, projection }) => release.listingId === id && release.status === 'published' && projection.taggedCompose)
          .sort((left, right) => (right.submission?.startedAt ?? '').localeCompare(left.submission?.startedAt ?? ''));
        const source = candidates[0]?.projection.taggedCompose;
        if (source) body.publishingSource = { repository: source.repository, composePath: source.compose.path };
      }
      return { status: 200 as const, body, ...(existing ? {} : { etag: record.revision }) };
    },
    async listings(scope: AppDraftScope, limit: number, cursor?: string) {
      const denied = await hasRole(scope);
      if (denied) return { status: denied };
      const items = await store.listPublicationDrafts(scope.teamId, 'listing');
      const drafts = await Promise.all(items.map((item) => presentListing(scope, item)));
      const owned = (await options.hubListings?.(scope.teamId) ?? []).filter(({ status }) => status !== 'retired')
        .map(item => ({ ...item, id: identity('listing', [scope.teamId, item.slug]) }));
      const merged = new Map([...drafts, ...owned].map(item => [item.id, item]));
      return { status: 200 as const, body: paginateById([...merged.values()], limit, cursor, [scope.teamId, scope.personId]) };
    },
    async releases(scope: AppDraftScope, listingId: string, limit: number, cursor?: string) {
      const denied = await hasRole(scope);
      if (denied) return { status: denied };
      const listing = await listingRecord(scope, listingId);
      if (!listing) return { status: 404 as const };
      const stored = (await store.listPublicationDrafts(scope.teamId, 'release')).map(draftData)
        .filter(({ release }) => release.listingId === listingId).map(publisherRelease);
      const published = await options.hubReleases?.(scope.teamId, listingData(listing).listing.slug) ?? [];
      const items = new Map([...published.map(release => ({ ...release, listingId })), ...stored]
        .map(release => [release.version, release]));
      const ordered = [...items.values()].sort((left, right) => (right.publishedAt ?? '').localeCompare(left.publishedAt ?? ''));
      return { status: 200 as const, body: paginateById(ordered, limit, cursor, [scope.teamId, scope.personId, listingId]) };
    },
  };
}
