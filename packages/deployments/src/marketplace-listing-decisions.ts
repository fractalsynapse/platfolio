import { randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import type { CustomerHostingCommand } from '../../contracts/src/customer-hosting-commands.ts';
import { marketplacePublicationDigest as digest } from '../../contracts/src/marketplace-publication.ts';
import type { StoredWorkspaceReview } from '../../contracts/src/workspace-review.ts';
import type { AppDraftScope } from './app-drafts.ts';

type Model = components['schemas'];
type StoreAccess = Pick<Store, 'getTeamMember' | 'readTeamDirectory' | 'findWorkspaceReviewByRequest' | 'reserveWorkspaceReview' | 'completeWorkspaceReview'>;
export type ListingCommand = Extract<CustomerHostingCommand, { action: 'marketplace-listing-decision' }>['body'];
type ListingIntent = Model['ListingVisibility'] | Model['CoverageGrant'];
type ListingChange = Extract<ListingCommand, { decision: unknown }>;

export type ListingDecisionReview = { kind: 'marketplace-listing-decision'; plan: Model['Plan'];
  localListingId: string; change: ListingChange };
type Remote = (teamId: string, command: ListingCommand) => Promise<{
  status: number; body?: Model['MarketplaceListingVisibilityState'] | Model['MarketplacePublisherCoverageState'] | Model['Coverage'];
}>;
type Lookup = (scope: AppDraftScope, listingId: string) => Promise<{ title: string; id: string } | undefined>;

const unavailable = { status: 503, reason: 'Platfolio could not verify this decision on the hub. Retry the same review.' } as const;
const stale = { status: 409, reason: 'Listing or coverage changed. Prepare a fresh review.' } as const;
const hidden = { status: 404 } as const;
const forbidden = { status: 403 } as const;

export function marketplaceListingDecisions(store: StoreAccess, installationId: string, siteOrigin: string, lookup: Lookup, remote: Remote,
  now = Date.now) {
  async function owner(scope: AppDraftScope) {
    const membership = await store.getTeamMember(scope.teamId, scope.personId);
    return !membership.ok ? hidden : membership.value.role !== 'owner' ? forbidden : undefined;
  }
  const preview = (plan: Model['Plan']) => ({ status: 201, body: plan, location: plan.review!.href } as const);

  async function plan(scope: AppDraftScope, input: ListingIntent, key: string) {
    const denied = await owner(scope);
    if (denied) return denied;
    const target = await lookup(scope, input.listingId);
    if (!target) return hidden;
    const requestKey = digest(key).slice(7);
    const intentDigest = digest([installationId, target.id, input]);
    const prior = await store.findWorkspaceReviewByRequest(scope.teamId, scope.personId, requestKey);
    if (prior) {
      const review = prior.document as ListingDecisionReview;
      return review.kind === 'marketplace-listing-decision' && prior.intentDigest === intentDigest ? preview(review.plan) : stale;
    }
    const hasCoverage = 'buyerTeamId' in input;
    if (hasCoverage && (input.action === 'grant' ? !(Date.parse(input.endsAt ?? '') > now()) : input.endsAt !== undefined)) {
      return { status: 422, reason: 'A grant requires a future end date. A revocation applies immediately.' } as const;
    }
    const { status, body } = await remote(scope.teamId, hasCoverage ? { kind: 'coverage-read', listingId: target.id, buyerTeamId: input.buyerTeamId }
      : { kind: 'visibility-read', listingId: target.id });
    if (status === 404) return hidden;
    if (status !== 200 || !body || !('revision' in body)) return unavailable;
    const id = randomUUID();
    const expiresAt = new Date(now() + 30 * 60_000).toISOString();
    const approved = digest([intentDigest, id, body.revision, expiresAt]);
    const fields = { planId: id, digest: approved, expectedRevision: body.revision };
    const base = { requestKey: id, listingId: target.id };
    const change: ListingChange = hasCoverage ? { ...base, kind: 'coverage-write', buyerTeamId: input.buyerTeamId,
      decision: { ...fields, action: input.action, ...(input.endsAt ? { endsAt: input.endsAt } : {}) } }
      : { ...base, kind: 'visibility-write', decision: { ...fields, state: input.state } };
    let changes: string[];
    if (hasCoverage && 'coverage' in body) {
      changes = [target.title, 'Buyer team ' + input.buyerTeamId, 'Current publisher grant: ' + body.coverage.state,
        input.endsAt ? 'Grant release coverage through ' + input.endsAt : 'Revoke the publisher grant for new acquisitions.',
        'Existing receipts, private images, and separately paid coverage remain available.'];
    } else if (!hasCoverage && 'state' in body) {
      changes = [target.title, 'Marketplace visibility: ' + body.state + ' → ' + input.state,
        input.state === 'retired' ? 'Close new claims and purchases. Orders already placed can still settle.'
          : input.state === 'unlisted' ? 'Keep the direct listing link available. Remove it from marketplace search.'
          : 'Make the listing visible in marketplace search.', 'Existing receipts, private images, and deployments keep their release pins.'];
    } else return unavailable;
    const plan: Model['Plan'] = { id, digest: approved, scope: { installationId, teamId: scope.teamId }, expiresAt,
      action: hasCoverage ? 'marketplace_buyer_coverage' : 'marketplace_listing_visibility', approval: 'human',
      blockers: [], changes, review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href } };
    const directory = (await store.readTeamDirectory(scope.personId)).find(({ team }) => team.id === scope.teamId);
    if (directory) {
      const href = '/dashboard/teams/' + encodeURIComponent(directory.team.name) + '/publishing/' + encodeURIComponent(input.listingId);
      plan.evidence = [{ source: 'platfolio', freshness: 'current', link: { rel: 'publishing', href: new URL(href, siteOrigin).href } }];
    }
    const document: ListingDecisionReview = { kind: 'marketplace-listing-decision', plan, localListingId: input.listingId, change };
    const saved = await store.reserveWorkspaceReview({ id, actorId: scope.personId, teamId: scope.teamId, requestKey,
      intentDigest, digest: approved, expiresAt, document });
    return saved ? preview((saved.document as ListingDecisionReview).plan) : stale;
  }

  async function observe(review: ListingDecisionReview, saved: StoredWorkspaceReview) {
    const scope = { personId: saved.actorId, teamId: saved.teamId };
    if (review.plan.scope.installationId !== installationId || !saved.completedAt || await owner(scope)) return;
    const team = (await store.readTeamDirectory(saved.actorId)).find(({ team }) => team.id === saved.teamId);
    if (!team) return;
    const back = '/dashboard/teams/' + encodeURIComponent(team.team.name) + '/publishing/' + encodeURIComponent(review.localListingId);
    const result: Model['Operation'] = { id: saved.id, planId: saved.id, scope: review.plan.scope, action: review.plan.action,
      state: 'succeeded', createdAt: saved.completedAt, updatedAt: saved.completedAt, blockers: [],
      link: { rel: 'operation', href: new URL('/dashboard/operations/' + saved.id, siteOrigin).href },
      evidence: [{ source: 'platfolio', freshness: 'current', reference: 'Marketplace decision', result: 'verified', observedAt: saved.completedAt,
        link: { rel: 'publishing', href: new URL(back, siteOrigin).href } }] };
    return { status: 202, body: result, location: result.link.href } as const;
  }

  async function apply(review: ListingDecisionReview, saved: StoredWorkspaceReview, approvalId: string) {
    if (review.plan.scope.installationId !== installationId || review.plan.scope.teamId !== saved.teamId) return hidden;
    const scope = { personId: saved.actorId, teamId: saved.teamId };
    const denied = await owner(scope);
    if (denied) return denied;
    if (saved.completedAt) return (await observe(review, saved)) ?? hidden;
    if (!saved.approvalId || approvalId !== saved.approvalId || Date.parse(saved.expiresAt) <= now()) return stale;
    const target = await lookup(scope, review.localListingId);
    if (target?.id !== review.change.listingId) return stale;
    const { status, body } = await remote(saved.teamId, review.change);
    if (status === 404) return hidden;
    if (status === 409 || status === 422) return stale;
    if (status !== 200 || !body || !matchesDecision(review.change, body)) return unavailable;
    const finished = await store.completeWorkspaceReview(saved.id, saved.actorId, approvalId, new Date(now()).toISOString());
    return finished ? (await observe(review, finished)) ?? hidden : unavailable;
  }

  async function buyerCoverage(scope: AppDraftScope, listingId: string) {
    if (!(await store.getTeamMember(scope.teamId, scope.personId)).ok) return hidden;
    const { status, body } = await remote(scope.teamId, { kind: 'buyer-coverage-read', listingId });
    if (status === 404) return hidden;
    if (status !== 200 || !body || 'revision' in body || !('teamId' in body) || body.listingId !== listingId) return unavailable;
    return { status: 200, body: { ...body, teamId: scope.teamId } } as const;
  }

  return { plan, apply, observe, buyerCoverage };
}

function matchesDecision(change: ListingChange, result: NonNullable<Awaited<ReturnType<Remote>>['body']>) {
  if (change.kind === 'visibility-write') return 'revision' in result && 'state' in result &&
    result.listingId === change.listingId && result.state === change.decision.state;
  if (!('coverage' in result) || result.coverage.listingId !== change.listingId || result.coverage.teamId !== change.buyerTeamId) return false;
  return change.decision.action === 'revoke' ? result.coverage.state === 'revoked' : Boolean(result.coverage.endsAt && change.decision.endsAt &&
    Date.parse(result.coverage.endsAt) === Date.parse(change.decision.endsAt));
}
