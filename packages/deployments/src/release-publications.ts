import { randomUUID } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import { portableInstallRecipe } from '@platfolio/manifest';
import { composeRuntimeSource } from '../../contracts/src/app-draft.ts';
import { approvedArtifactNamespace, marketplacePublicationDigest as publicationDigest, type MarketplacePublicationIntent } from '../../contracts/src/marketplace-publication.ts';
import type { StoredWorkspaceReview } from '../../contracts/src/workspace-review.ts';
import type { PublicationDraftRecord } from '../../contracts/src/spoke-publication-draft.ts';
import type { GithubComposeSource } from '../../contracts/src/github-connection.ts';
import { appSourcePin, type AppDraftScope } from './app-drafts.ts';
import type { DeploymentReview } from './deployment-reviews.ts';
import { verifiedBuildPin } from './verified-build.ts';

type Model = components['schemas'];
type ListingData = { listing: Model['ListingWrite']; request: string };
type DraftData = { release: Model['Release']; projection: Model['ReleasePublicationProjection']; deploymentId?: string;
  appId?: string; environment?: string; listingRevision: string; request: string;
  submission?: { operationId: string; startedAt: string; release?: Model['Release']; conflict?: boolean } };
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
  checkPublicImage?: (reference: string) => Promise<boolean>;
  readVisibility?: (teamId: string, listingId: string) => Promise<Model['Listing']['status'] | undefined>;
  submit?: (input: MarketplacePublicationIntent) => Promise<{ status: number; release?: Model['Release'] }>;
  checkPublicSource?: (source: GithubComposeSource) => Promise<string | undefined>;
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

  async function listingRecord(scope: AppDraftScope, id: string) {
    const found = await store.readPublicationDraft(scope.teamId, id);
    return found?.kind === 'listing' ? found : undefined;
  }
  async function writeListing(scope: AppDraftScope, listing: Model['ListingWrite'], key: string,
    update?: { id: string; previousRevision: string }) {
    const denied = await hasRole(scope, true);
    if (denied) return { status: denied };
    const id = identity('listing', [scope.teamId, listing.slug]);
    if (update && update.id !== id) return invalid('Keep the saved listing URL when editing its details.');
    const previous = await listingRecord(scope, id);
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
    if (!('deploymentId' in input)) {
      const app = await store.findAppDraft(scope.teamId, { slug: listingValue.slug });
      const source = app?.compose?.repositorySource;
      const pin = appSourcePin(app?.compose);
      if (listingValue.kind !== 'starter_template' || !app || app.kind !== 'starter_template' || !source?.tag ||
          source.tag !== input.version || source.tag.length > 80 || !pin || pin.digest !== input.pin.digest || input.pin.sourceCommit !== source.commit ||
          input.sourceConnectionId && input.sourceConnectionId !== 'github') {
        return invalid('Choose the exact tagged source of this starter.');
      }
      const sourceUrl = await options.checkPublicSource?.(source);
      if (!sourceUrl) return invalid('The tagged source must be available from the selected public repository.');
      const projection: Model['ReleasePublicationProjection'] = { listing: listingValue, version: source.tag,
        delivery: 'source', visibility: listingData(listing).listing.status === 'unlisted' ? 'unlisted' : 'published',
        sourceUrl, ...(input.changes ? { changes: input.changes } : {}) };
      return saveDraft(scope, listing, pin, projection, key, { appId: app.id });
    }
    const saved = await store.readWorkspaceReview(input.deploymentId, scope.personId);
    const review = saved?.document as DeploymentReview | undefined;
    const appId = review?.plan.scope.appId;
    const environment = review?.plan.scope.environment;
    if (!appId || !environment || review?.kind !== 'deployment' || saved?.teamId !== scope.teamId) return { status: 404 as const };
    const evidence = await store.readAppDeploymentEvidence({ id: input.deploymentId, teamId: scope.teamId, appId, environment, personId: scope.personId });
    const record = evidence?.record;
    const plan = review.providerPlan?.environments[0];
    const build = review.buildId ? await store.readAppBuild(review.buildId) : undefined;
    const pin = verifiedBuildPin(build);
    if (!record || record.state !== 'succeeded' || !plan || !pin?.sourceTag || pin.sourceTag.length > 80 ||
      !build || build.teamId !== scope.teamId || build.appId !== appId || pin.digest !== review.plan.proposed?.digest ||
      !pin.images.every(({ service, digest }) => record.observed?.some((item) => item.service === service && item.digest === digest))) {
      return invalid('Verify the selected deployment and its tagged images before drafting a release.');
    }
    const definition = await store.findAppDefinition(scope.teamId, appId, build.composeDigest);
    if (!definition?.compose?.repositorySource?.tag || definition.slug !== listingValue.slug ||
      listingValue.kind === 'starter_template') return invalid('Choose the verified deployment for this hosted app’s listing.');
    if (listingValue.kind === 'shared_service' && environment !== 'production') {
      return invalid('Verify the production deployment before drafting a shared service release.');
    }
    if (input.delivery === 'private_proxy') return invalid('Connect and verify a buyer-accessible proxy route before using private upstream delivery.');
    const check = new Map<string, Promise<boolean>>();
    const images: Model['ReleaseImage'][] = [];
    for (const image of pin.images) {
      const upstream = build.upstream?.[image.service];
      const publicReference = upstream && publicUpstream.test(upstream) && upstream.endsWith('@' + image.digest) ? upstream : undefined;
      let eligible = publicReference && check.get(publicReference);
      if (publicReference && !eligible && input.delivery !== 'hub_registry') {
        eligible = options.checkPublicImage?.(publicReference) ?? Promise.resolve(false);
        check.set(publicReference, eligible);
      }
      if (publicReference && eligible && await eligible) {
        images.push({ service: image.service, digest: image.digest, repository: publicReference.split('@')[0]!,
          mediaType: image.mediaType, delivery: 'public_upstream' });
      } else {
        if (input.delivery === 'public_upstream') return invalid('The exact image for ' + image.service + ' is not verified for public delivery.');
        if (!options.hubRegistry) return invalid('Connect a hub registry before choosing retained delivery.');
        images.push({ service: image.service, digest: image.digest, repository: '',
          mediaType: image.mediaType, delivery: 'hub_registry' });
      }
    }
    const retained = images.filter((image) => image.delivery === 'hub_registry');
    if (retained.length) {
      const namespace = approvedArtifactNamespace(listingValue.slug, pin.sourceTag, retained);
      for (const image of retained) image.repository = options.hubRegistry + '/' + namespace + '/' + image.service;
    }
    let recipe: Model['InstallRecipe'];
    try {
      recipe = portableInstallRecipe(composeRuntimeSource(definition.compose), plan, images,
        { name: listingValue.slug, version: pin.sourceTag, title: listingValue.title, summary: listingValue.summary });
    } catch (error) { return invalid(error instanceof Error ? error.message : 'Check the portable release recipe.'); }
    const delivery = new Set(images.map((image) => image.delivery)).size > 1 ? 'mixed' : images[0]!.delivery;
    const projection: Model['ReleasePublicationProjection'] = { listing: listingValue, version: pin.sourceTag, visibility: input.visibility,
      delivery, recipe, images, ...(input.changes ? { changes: input.changes } : {}) };
    return saveDraft(scope, listing, pin, projection, key, { deploymentId: input.deploymentId, appId, environment });
  }

  async function saveDraft(scope: AppDraftScope, listing: PublicationDraftRecord, pin: Model['Pin'],
    projection: Model['ReleasePublicationProjection'], key: string, target: Pick<DraftData, 'deploymentId' | 'appId' | 'environment'>) {
    const id = identity('release', [listing.id, projection.version]);
    const release: Model['Release'] = { id, listingId: listing.id, version: projection.version, kind: projection.listing.kind,
      pin, status: 'draft', delivery: projection.delivery, ...(projection.changes ? { changes: projection.changes } : {}) };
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
    const canSubmit = options.submit && (projection.delivery === 'public_upstream' || (retainedDelivery && options.hubRegistry));
    const review: Model['Plan'] = { id, digest, scope: { installationId, teamId: scope.teamId, ...(appId ? { appId } : {}),
      ...(environment ? { environment } : {}) }, action: 'publish_release', approval: 'human', expiresAt, blockers: canSubmit ? [] : [{
        code: 'unsupported_capability', message: retainedDelivery ? 'Connect to a marketplace with a hub registry to publish these images.'
          : 'This workspace cannot submit a release with this delivery mode.' }],
      changes: ['Publish ' + projection.listing.title + ' ' + projection.version + ' with its reviewed images and install recipe.'],
      proposed: release.pin, publication: projection, review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href } };
    const record = await store.reserveWorkspaceReview({ id, teamId: scope.teamId, actorId: scope.personId, requestKey,
      intentDigest: digest, digest, expiresAt, document: { kind: 'release-publication', plan: review, draftId: draft.id,
        listingRevision } satisfies ReleasePublicationReview });
    if (!record) return conflict;
    const result = (record.document as ReleasePublicationReview).plan;
    return { status: 201 as const, body: result, location: result.review!.href };
  }

  const running = new Map<string, Promise<void>>();

  function presentSubmission(review: ReleasePublicationReview, submission: NonNullable<DraftData['submission']>, publisher?: { slug: string; listingId: string }) {
    const { operationId: id, startedAt, release, conflict: conflicted } = submission;
    const href = new URL('/dashboard/operations/' + id, siteOrigin).href;
    const back = publisher && new URL('/dashboard/teams/' + encodeURIComponent(publisher.slug) + '/publishing/' +
      encodeURIComponent(publisher.listingId), siteOrigin).href;
    const working = running.has(id);
    const body: Model['Operation'] = {
      id, action: 'publish_release', scope: review.plan.scope, createdAt: startedAt, planId: id,
      state: release ? 'succeeded' : conflicted ? 'failed' : working ? 'applying' : 'uncertain', retryable: !release && !conflicted && !working,
      link: { href, rel: 'operation' },
      blockers: release || working ? [] : [{ code: conflicted ? 'precondition_failed' : 'integration_unverified',
        message: conflicted ? 'The hub rejected this listing, version or approval. Review the publication again.'
          : 'The hub has not confirmed this release. Check the marketplace connection and retry the approved submission.' }],
      evidence: release ? [{ source: 'worker', freshness: 'current', result: 'verified', reference: release.id,
        ...(release.publishedAt ? { observedAt: release.publishedAt } : {}), ...(back ? { link: { href: back, rel: 'publishing' } } : {}) }] : [],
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
    const team = (await store.readTeamDirectory(saved.actorId)).find((item) => item.team.id === saved.teamId);
    return presentSubmission(review, entry, team && { slug: team.team.name, listingId: draftData(draft).release.listingId });
  }

  async function apply(review: ReleasePublicationReview, saved: StoredWorkspaceReview, approvalId: string, retry = false) {
    if (approvalId !== saved.approvalId || !options.submit || review.plan.blockers.length) return conflict;
    let draft = await publicationRecord(review, saved);
    if (!draft) return { status: 404 } as const;
    const data = draftData(draft);
    const prior = data.submission;
    if (prior?.operationId === saved.id && (prior.release || prior.conflict)) return (await readSubmission(review, saved))!;
    if (prior && prior.operationId !== saved.id || retry && !prior ||
        !prior && Date.parse(saved.expiresAt) <= Date.now()) return conflict;
    const scope = { teamId: saved.teamId, personId: saved.actorId };
    const listing = await listingRecord(scope, data.release.listingId);
    if (!listing || listing.revision !== review.listingRevision || data.listingRevision !== review.listingRevision ||
        publicationDigest([installationId, draft.id, data.projection]) !== saved.digest) return conflict;
    if (!prior) {
      const start = { operationId: saved.id, startedAt: new Date().toISOString() };
      draft = await store.writePublicationDraft({ ...draft, revision: revision(),
        document: { ...data, submission: start } satisfies DraftData }, draft.revision);
      if (!draft) return await readSubmission(review, saved) ?? conflict;
    }
    if (!running.has(saved.id)) {
      running.set(saved.id, submit(draft, saved).catch(() => undefined).finally(() => running.delete(saved.id)));
    }
    return await readSubmission(review, saved) ?? conflict;
  }

  async function submit(draft: PublicationDraftRecord, saved: StoredWorkspaceReview) {
    const active = draftData(draft);
    const response = await options.submit!({ draftReleaseId: draft.id, planId: saved.id, digest: saved.digest, projection: active.projection });
    const result = response.release;
    const release = result?.pin.kind === 'release' && result.status === 'published' && result.delivery === active.projection.delivery &&
      result.kind === active.projection.listing.kind && result.version === active.projection.version &&
      result.pin.recipeDigest === active.projection.recipe?.digest &&
      publicationDigest(result.pin.images?.map(({ service, digest }) => [service, digest]).sort()) ===
        publicationDigest(active.projection.images?.map(({ service, digest }) => [service, digest]).sort()) ? result : undefined;
    if (release || [409, 422].includes(response.status)) {
      await store.writePublicationDraft({ ...draft, revision: revision(), document: {
        ...active, release: release ? { ...active.release, status: 'published' } : active.release,
        submission: { ...active.submission!, ...(release ? { release } : { conflict: true }) },
      } satisfies DraftData }, draft.revision);
    }
  }

  return { writeListing, createDraft, plan, apply, readSubmission, publishedTarget,
    async getListing(scope: AppDraftScope, id: string) {
      const denied = await hasRole(scope);
      if (denied) return { status: denied };
      const record = await listingRecord(scope, id);
      if (!record) return { status: 404 as const };
      return { status: 200 as const, body: await presentListing(scope, record), etag: record.revision };
    },
    async listings(scope: AppDraftScope, limit: number, cursor?: string) {
      const denied = await hasRole(scope);
      if (denied) return { status: denied };
      const items = await store.listPublicationDrafts(scope.teamId, 'listing');
      const page = paginateById(items, limit, cursor, [scope.teamId, scope.personId]);
      return { status: 200 as const, body: { ...page, items: await Promise.all(page.items.map((item) => presentListing(scope, item))) } };
    },
    async releases(scope: AppDraftScope, listingId: string, limit: number, cursor?: string) {
      const denied = await hasRole(scope);
      if (denied) return { status: denied };
      if (!await listingRecord(scope, listingId)) return { status: 404 as const };
      const items = (await store.listPublicationDrafts(scope.teamId, 'release')).map(draftData)
        .filter(({ release }) => release.listingId === listingId).map(publisherRelease);
      return { status: 200 as const, body: paginateById(items, limit, cursor, [scope.teamId, scope.personId, listingId]) };
    },
  };
}
