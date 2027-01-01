import { createHash, randomUUID } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { marketplacePlatformDescriptorDigest, MarketplaceOfferRevisionSchema, type MarketplaceOfferRevision } from '@platfolio/contracts';
import { ReleaseCheckoutPilotSchema } from '@platfolio/deployments/hosting/hub-billing-config';
import type { KernelContext } from '@platfolio/kernel';
import type { StoredWorkspaceReview } from '../../../packages/contracts/src/workspace-review.ts';
import type { StripeConnect } from '../../control-plane/src/stripe-connect.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';

type Model = components['schemas'];
type Command =
  | { kind: 'disconnect' }
  | { kind: 'refund'; orderId: string; reason: Model['RefundPlan']['reason']; amountMinor: number; refundedMinor: number }
  | { kind: 'offer'; terms: MarketplaceOfferRevision };
export type CommerceSellerReview = {
  kind: 'commerce-seller'; plan: Model['Plan']; providerScope: string; command: Command;
};

const hash = (input: unknown) => createHash('sha256').update(JSON.stringify(input)).digest('hex');
const missing = { status: 404 } as const;
const stale = { status: 409, reason: 'The offer, refund, or seller scope changed. Review the current terms.' } as const;
const unavailable = { status: 503, reason: 'Platfolio couldn’t verify Stripe. Retry this approved change.' } as const;
const releasePilotTerms = { status: 422, reason: 'Choose one-time access to an exact paid release for $0.50 to $1.00 USD.' } as const;
const pilotAmount = ReleaseCheckoutPilotSchema.shape.amountMinor;

function wording(amountMinor: number) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amountMinor / 100);
}

function offerView(quote: MarketplaceOfferRevision, sellerHandle: string, releaseId?: string): Model['Offer'] | undefined {
  const offer = quote.offer;
  if (offer.kind === 'service') return;
  return {
    listingId: offer.kind === 'release' ? offer.release.platformId : offer.projectId,
    kind: offer.kind === 'release' ? 'release' : 'service',
    // The fulfillment URL and Stripe account ID are separate from the public terms.
    terms: offer.description ?? offer.title, interval: offer.kind === 'release' ? offer.coverageInterval ?? 'once' : 'once', id: quote.id, revision: quote.revision,
    state: offer.available ? 'active' : offer.sellerRevisionState ?? 'inactive',
    seller: { handle: sellerHandle, displayName: offer.connectedSeller?.name ?? sellerHandle, public: true },
    price: { amountMinor: offer.price.amountMinor, currency: offer.price.currency.toLowerCase() },
    benefit: offer.kind === 'service-delivery' ? 'service_delivery' : offer.releaseAccessOnly ? 'release_access' : 'maintenance_coverage',
    ...(offer.kind === 'release' && !offer.releaseAccessOnly && !offer.coverageInterval ? { coverageDays: offer.maintenanceDays } : {}),
    ...(releaseId ? { releaseId } : {}),
  };
}

export function bindCommerceSellerReviews(contract: ProductContract, context: KernelContext, installationId: string, siteOrigin: string,
  connect?: StripeConnect, firstParty?: { teamId: string; coverageScope?: string;
    syncCatalog?: (offer: MarketplaceOfferRevision) => Promise<string> }) {
  const { store } = context;

  const connected = (teamId: string) => connect?.teamId === teamId ? connect : undefined;
  const paymentScope = (teamId: string) => firstParty?.teamId === teamId
    ? firstParty.coverageScope ?? 'marketplace:first-party-release'
    : connected(teamId)?.provider.scope;
  const releasePilot = (teamId: string) => firstParty?.teamId === teamId && !firstParty.coverageScope && !firstParty.syncCatalog;

  function canActivate(terms: MarketplaceOfferRevision) {
    if (!releasePilot(terms.sellerTeamId)) return true;
    const offer = terms.offer;
    return offer.kind === 'release' && offer.releaseAccessOnly && !offer.coverageInterval &&
      !offer.connectedSeller && offer.price.currency === 'USD' && pilotAmount.safeParse(offer.price.amountMinor).success;
  }

  async function owner(teamId: string, actor: string) {
    if (!paymentScope(teamId)) return false;
    const member = await store.getTeamMember(teamId, actor);
    return member.ok && member.value.role === 'owner';
  }

  async function readable(review: CommerceSellerReview, actor: string, teamId: string) {
    return review.plan.scope.installationId === installationId && review.plan.scope.teamId === teamId &&
      review.providerScope === paymentScope(teamId) && await owner(teamId, actor);
  }

  async function publication(quote: MarketplaceOfferRevision) {
    const { offer } = quote;
    if (offer.kind === 'service') return;
    const listingId = offer.kind === 'release' ? offer.release.platformId : offer.projectId;
    return (await store.readMarketplaceCatalogPublications()).find(row => row.platform.id === listingId &&
      row.platform.publisherTeamId === quote.sellerTeamId && row.visibility === 'published' &&
      (offer.kind !== 'release' || row.descriptor.version === offer.release.version &&
        marketplacePlatformDescriptorDigest(row.descriptor) === offer.release.descriptorDigest));
  }

  const offers = bindOperatorReader(contract, context, 'listSellerOffers', async (actor, { path, query }) => {
    const teamId = String(path.teamId);
    if (!await owner(teamId, actor)) return missing;
    const team = await store.getTeam(teamId);
    if (!team.ok) return missing;
    const records = await store.listSellerMarketplaceOffers(teamId);
    const views = await Promise.all(records.map(async row => offerView(row, team.value.name, (await publication(row))?.releaseId)));
    const items = views.filter((row): row is Model['Offer'] => !!row);
    const page = paginateById(items, Number(query.limit ?? 30),
      typeof query.cursor === 'string' ? query.cursor : undefined, ['seller-offers', teamId]);
    return { status: 200, body: firstParty?.teamId === teamId ? {
      ...page, firstPartyOfferAuthoring: releasePilot(teamId) ? 'release_access_only' : 'release_and_maintenance',
    } : page };
  });

  const draft = bindProtectedOperation(contract, context, 'draftOffer', async ({ operator, path, headers, body }) => {
    const teamId = String(path.teamId);
    const actor = operator.person.id;
    if (!await owner(teamId, actor)) return missing;
    const team = await store.getTeam(teamId);
    if (!team.ok) return missing;
    const input = body as Model['OfferWrite'];
    const processor = connected(teamId);
    const platform = firstParty?.teamId === teamId;
    if (releasePilot(teamId) && (input.kind !== 'release' || input.benefit !== 'release_access' ||
        !pilotAmount.safeParse(input.price.amountMinor).success)) return releasePilotTerms;
    if ((input.interval === 'month' && (!platform || input.benefit !== 'maintenance_coverage')) ||
        (input.kind === 'service' && (!processor || input.benefit !== 'service_delivery')) || input.price.currency !== 'usd' ||
        input.price.amountMinor < 50 || input.price.amountMinor > 99_999_999 || !input.terms.trim())
      return { status: 422, reason: 'Choose supported release, coverage, or service terms in USD.' };
    const marketplaceSeller = processor && (input.kind === 'service' || !platform) ? processor : undefined;
    const binding = marketplaceSeller && await store.getMarketplaceSellerScope(teamId);
    const seller = marketplaceSeller && await marketplaceSeller.status();
    if (marketplaceSeller && (!binding?.enabled || binding.scope !== marketplaceSeller.provider.scope || seller?.state !== 'ready' || !seller.merchant)) return stale;
    const key = hash(['seller-offer', teamId, headers.get('Idempotency-Key')]);
    const id = input.replacesOfferId ?? [key.slice(0, 8), key.slice(8, 12), '4' + key.slice(13, 16), '8' + key.slice(17, 20), key.slice(20, 32)].join('-');
    const prior = input.replacesOfferId ? await store.getMarketplaceOffer(id) : undefined;
    if (input.replacesOfferId && (!prior || prior.sellerTeamId !== teamId)) return missing;
    // The previously approved offer must be withdrawn by its own reviewed change before replacement.
    if (prior && (prior.offer.available || prior.revision < (input.expectedRevision ?? 0) || prior.revision > (input.expectedRevision ?? 0) + 1)) return stale;

    const catalog = (await store.readMarketplaceCatalogPublications()).filter(row => row.platform.id === input.listingId &&
      row.platform.publisherTeamId === teamId && row.visibility === 'published');
    const exact = input.releaseId ? catalog.find(row => row.releaseId === input.releaseId) : prior?.offer.kind === 'release'
      ? catalog.find(row => row.descriptor.version === (prior.offer.kind === 'release' && prior.offer.release.version))
      : [...catalog].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.releaseId.localeCompare(b.releaseId))[0];
    if (!catalog.length || (input.kind === 'release' && !exact)) return missing;
    if (input.kind === 'release' && exact?.descriptor.bundle?.offer !== 'maintenance') {
      return { status: 422, reason: 'Choose a published release that requires paid access or maintenance.' };
    }
    const terms = { title: catalog[0]!.platform.title, price: { amountMinor: input.price.amountMinor, currency: 'USD' },
      available: false, sellerRevisionState: 'draft' as const, description: input.terms.trim(), ...(seller?.merchant ? { connectedSeller: seller.merchant } : {}) };
    const offer = input.kind === 'service' ? { ...terms, kind: 'service-delivery', projectId: input.listingId, deliveryUrl: input.serviceDelivery?.href }
      : { ...terms, kind: 'release', release: { platformId: input.listingId, version: exact!.descriptor.version,
        descriptorDigest: marketplacePlatformDescriptorDigest(exact!.descriptor) },
      maintenanceDays: input.coverageDays ?? 1, ...(input.interval === 'month' ? { coverageInterval: 'month' } : {}), ...(input.benefit === 'release_access' ? { releaseAccessOnly: true } : {}) };
    const revision = MarketplaceOfferRevisionSchema.safeParse({ id, sellerTeamId: teamId, revision: (input.expectedRevision ?? 0) + 1, offer });
    if (!revision.success) return { status: 422, reason: 'Check the price, coverage length, and HTTPS delivery link.' };
    const saved = await store.saveMarketplaceOfferRevision(revision.data, actor);
    const view = saved.ok && offerView(saved.value, team.value.name, input.kind === 'release' ? exact?.releaseId : undefined);
    return view ? { status: 201, body: view, location: '/dashboard/teams/' + encodeURIComponent(team.value.name) + '/seller#offer-' + view.id } : stale;
  });

  const reviews = (['planOfferChange', 'planRefund', 'planSellerDisconnect'] as const).map(name =>
    bindProtectedOperation(contract, context, name, async ({ operator, path, headers, body }) => {
      const teamId = String(path.teamId);
      const actor = operator.person.id;
      if (!await owner(teamId, actor)) return missing;
      const requestKey = hash(headers.get('Idempotency-Key'));
      const intentDigest = hash([name, installationId, teamId, body]);
      const prior = await store.findWorkspaceReviewByRequest(teamId, actor, requestKey);
      if (prior) {
        const review = prior.document as CommerceSellerReview;
        return review.kind === 'commerce-seller' && prior.intentDigest === intentDigest && await readable(review, actor, teamId)
          ? { status: 201, body: review.plan, location: review.plan.review!.href } : stale;
      }

      const providerScope = paymentScope(teamId)!;
      const processor = connected(teamId);
      const binding = processor && await store.getMarketplaceSellerScope(teamId);
      const sellerBound = processor && binding?.scope === processor.provider.scope;
      const team = await store.getTeam(teamId);
      if (!team.ok) return missing;
      let command: Command;
      let changes: string[];
      let sellerOfferReview: Model['Plan']['sellerOfferReview'];
      if (name === 'planOfferChange') {
        const input = body as Model['OfferPlan'];
        const record = await store.getMarketplaceOffer(input.offerId);
        if (!record || record.sellerTeamId !== teamId || record.offer.kind === 'service') return missing;
        const available = input.action === 'activate';
        if (record.revision !== input.revision || available === record.offer.available) return stale;
        if (available && !canActivate(record)) return releasePilotTerms;
        if (available && (record.offer.connectedSeller && (!sellerBound || !binding?.enabled) || !await publication(record))) return stale;
        const { sellerRevisionState: _state, ...offer } = record.offer;
        command = { kind: 'offer', terms: { ...record, revision: record.revision + 1,
          offer: { ...offer, available, ...(!available ? { sellerRevisionState: 'inactive' as const } : {}) } } };
        const published = await publication(record);
        const viewed = offerView(record, team.value.name, offer.kind === 'release' ? published?.releaseId : undefined);
        if (!viewed) return missing;
        sellerOfferReview = { offer: viewed, ...(offer.kind === 'service-delivery' ? { serviceDelivery: { rel: 'service', href: offer.deliveryUrl } } : {}) };
        changes = [available ? 'Activate this offer' : 'Withdraw this offer from checkout', wording(offer.price.amountMinor)];
      } else if (name === 'planSellerDisconnect') {
        if (!sellerBound || !binding?.enabled) return stale;
        command = { kind: 'disconnect' };
        changes = ['Disable new connected sales', 'Retain existing payments, refunds, and settlements'];
      } else {
        const input = body as Model['RefundPlan'];
        const record = await store.getMarketplaceSellerOrder(teamId, input.orderId);
        if (!processor || !sellerBound || record?.providerScope !== processor.provider.scope || !record.paymentRef || !record.sessionRef) return missing;
        const observed = await processor.settlement(record.order, record.paymentRef).catch(() => undefined);
        if (!observed) return unavailable;
        const refundedMinor = observed.refundedMinor ?? 0;
        const available = record.order.quote.offer.price.amountMinor - refundedMinor;
        const amountMinor = input.amountMinor ?? available;
        if (observed.disputed || amountMinor < 1 || amountMinor > available) return stale;
        command = { kind: 'refund', orderId: record.order.id, reason: input.reason, amountMinor, refundedMinor };
        changes = ['Refund ' + wording(amountMinor) + ' to the original payment method', 'Order ' + record.order.id];
      }

      const id = randomUUID();
      const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
      const digest = 'sha256:' + hash([intentDigest, id, providerScope, command, expiresAt]);
      const plan: Model['Plan'] = { id, digest, scope: { installationId, teamId }, approval: 'human', expiresAt,
        action: 'review_seller_' + command.kind, blockers: [], changes, ...(sellerOfferReview ? { sellerOfferReview } : {}),
        review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href },
        evidence: [{ source: 'platfolio', freshness: 'current', link: { rel: 'seller',
          href: new URL('/dashboard/teams/' + encodeURIComponent(team.value.name) + '/seller', siteOrigin).href } }],
      };
      const document: CommerceSellerReview = { kind: 'commerce-seller', plan, providerScope, command };
      const saved = await store.reserveWorkspaceReview({ id, actorId: actor, teamId, requestKey, intentDigest, digest, expiresAt, document });
      if (!saved) return stale;
      const view = (saved.document as CommerceSellerReview).plan;
      return { status: 201, body: view, location: view.review!.href };
    }));

  async function observe(review: CommerceSellerReview, saved: StoredWorkspaceReview) {
    if (!saved.completedAt || !await readable(review, saved.actorId, saved.teamId)) return;
    const operation: Model['Operation'] = {
      id: saved.id, planId: saved.id, scope: review.plan.scope, action: review.plan.action, state: 'succeeded',
      createdAt: saved.completedAt, updatedAt: saved.completedAt, blockers: [], evidence: review.plan.evidence!,
      link: { rel: 'operation', href: new URL('/dashboard/operations/' + saved.id, siteOrigin).href },
    };
    return { status: 202 as const, body: operation, location: operation.link.href };
  }

  async function apply(review: CommerceSellerReview, saved: StoredWorkspaceReview, approvalId: string) {
    if (!await readable(review, saved.actorId, saved.teamId)) return missing;
    if (saved.completedAt) return await observe(review, saved) ?? missing;
    if (approvalId !== saved.approvalId || Date.parse(saved.expiresAt) <= Date.now()) return stale;
    const processor = connected(saved.teamId);
    const binding = processor && await store.getMarketplaceSellerScope(saved.teamId);
    const sellerBound = processor && binding?.scope === processor.provider.scope;
    const { command } = review;
    if (command.kind === 'disconnect') {
      if (!sellerBound || !await store.setMarketplaceSellerScope(saved.teamId, processor.provider.scope, false)) return stale;
    } else if (command.kind === 'offer') {
      const applied = await store.withMarketplacePaymentExecution('catalog-offer/' + command.terms.id, async () => {
        const current = await store.getMarketplaceOffer(command.terms.id);
        if (!current || current.sellerTeamId !== saved.teamId) return stale;
        if (current.revision === command.terms.revision) {
          return (await store.saveMarketplaceOfferRevision(command.terms, saved.actorId)).ok ? { status: 200 as const } : stale;
        }
        if (current.revision + 1 !== command.terms.revision) return stale;
        if (command.terms.offer.available) {
          if (!canActivate(command.terms) || !await publication(command.terms)) return stale;
          const offer = command.terms.offer;
          if (offer.kind === 'service') return stale;
          if (offer.connectedSeller) {
            if (!sellerBound || !binding?.enabled) return stale;
            const seller = await processor.status().catch(() => undefined);
            if (!seller) return unavailable;
            if (seller.state !== 'ready' || seller.merchant?.name !== offer.connectedSeller.name ||
                seller.merchant.supportUrl !== offer.connectedSeller.supportUrl) return stale;
          } else if (firstParty?.teamId === saved.teamId && firstParty.syncCatalog) {
            try {
              await firstParty.syncCatalog(command.terms);
            } catch {
              return unavailable;
            }
          }
        }
        const result = await store.saveMarketplaceOfferRevision(command.terms, saved.actorId);
        return result.ok ? { status: 200 as const } : stale;
      });
      if (applied?.status !== 200) return applied ?? unavailable;
    } else {
      if (!sellerBound) return missing;
      const refund = await store.withMarketplacePaymentExecution(command.orderId, async () => {
        const record = await store.getMarketplaceSellerOrder(saved.teamId, command.orderId);
        if (record?.providerScope !== processor.provider.scope || !record.paymentRef || !record.sessionRef) return missing;
        return await processor.refund(record.order, record.paymentRef, record.sessionRef, saved.id,
          command.amountMinor, command.refundedMinor, command.reason) ? { status: 200 as const } : stale;
      }).catch(() => undefined);
      if (refund?.status !== 200) return refund ?? unavailable;
    }
    const complete = await store.completeWorkspaceReview(saved.id, saved.actorId, approvalId, new Date().toISOString());
    return complete && await observe(review, complete) || unavailable;
  }

  return { reads: [offers], writes: [draft, ...reviews], readable, apply, observe };
}
