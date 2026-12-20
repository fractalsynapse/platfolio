import { randomUUID, type KeyObject } from 'node:crypto';
import { paginateById, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import { bootstrapDisclosureExpiry } from '@platfolio/workspaces/bootstrap';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import type { MarketplaceExtensionRequest } from '@platfolio/workspaces/marketplace-enrollment';
import { acceptFleetDelegation, projectFleetDelegationOffer, recordFleetDecision, verifyFleetDecision,
  type FleetDelegationJournal, type queueFleetDecision } from '../../../integrations/server/src/fleet/delegation.ts';
import type { applyFleetReview, reviewFleetChange, reviewInboundFleetOffer } from '../../../integrations/server/src/fleet/review.ts';
import { serverRunnerState, stamp } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import { fleetDelegationSigner, runnerDocumentDigest, verifyFleetDelegationDecision, type RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { fleetSupportsWorkspace } from '../../../integrations/server/src/fleet/workspace-ingress.ts';
import type { Operator } from './operator.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { bindRecordTool } from './record-tool.ts';
import { runnerIntegrationScope } from './server-native-release.ts';

type Scope = Model['ServerRunnerIssuerScope'];
type Review = Model['SharedServerFleetPlan'];
type Intent = Model['SharedServerFleetChange'];
type Proposal = Model['Plan'] & { integrationContribution: Model['RuntimeProductPlan'] };
export type SharedFleetReview = { kind: 'shared-server-fleet'; details: Review; plan: Proposal; createdAt: string; activationRevision: number; linkRevision?: string };
type Handlers = { reviewFleetChange: typeof reviewFleetChange; applyFleetReview: typeof applyFleetReview;
  queueFleetDecision?: typeof queueFleetDecision; reviewInboundFleetOffer?: typeof reviewInboundFleetOffer };

const absent = { status: 404 } as const;
const expired = { status: 412 } as const;
const needsApproval = { status: 403, code: 'verification_required', reason: 'Confirm your sign-in to approve this fleet change.' } as const;

const actions: Record<Intent['action'], string> = {
  offer_delegation: 'Offer scoped access to this fleet.', accept_delegation: 'Accept a reviewed fleet delegation.',
  revoke_delegation: 'Revoke future fleet placements for this delegation.', adopt_ssh_placement: 'Adopt an existing private deployment.',
  place: 'Place the approved workload against current fleet capacity.', retry_rollout: 'Retry servers with failed updates.',
  recover_runner: 'Recover the selected runner with its verified release.',
  configure_ingress: 'Configure the private fleet workspace address.',
};

export function bindSharedFleetReviews(contract: ProductContract, context: KernelContext, runtime: ReturnType<typeof runtimeIntegrations>,
  installation: Omit<Scope, 'teamId'>, api: string, site: string, authority?: { relay?: string; key: KeyObject; exchange?: (input: MarketplaceExtensionRequest) => Promise<{ status: number; body?: unknown }> }, clock = Date.now) {
  const { store } = context;
  const state = serverRunnerState(store.serverRunners, installation.installationId, api, clock);
  async function scopedOwner(teamId: string, person: string) {
    const membership = await store.getTeamMember(teamId, person);
    return !membership.ok ? 404 as const : membership.value.role !== 'owner' ? 403 as const : 200 as const;
  }
  async function use<T>(teamId: string, operationId: string, invoke: (handlers: Handlers, scope: Scope, releaseId: string, revision: number) => Promise<T>) {
    const scope = { ...installation, teamId };
    return runtime.use(runnerIntegrationScope(scope), '@platfolio/server', 'api', 'installation', async (binding, pin) => {
      const release = await store.runtimeIntegrations.release(pin.releaseId);
      if (!release?.evidence.manifest.platfolioIntegration.productContribution?.operationIds.includes(operationId)) return;
      const handlers = (binding as { fleet?: Handlers }).fleet;
      if (!handlers) return;
      return invoke(handlers, scope, pin.releaseId, pin.revision);
    });
  }
  const previewName = 'planSharedServerFleetChange';
  const readName = 'getSharedServerFleetPlan';

  const relayPath = '/api/v2/bridge/extensions/server/delegation-decisions';

  async function reconcileDelegations(teamId: string) {
    if (!authority?.exchange) return;
    const { managed } = await state.read(teamId);
    const scope: Scope = { ...installation, teamId };
    const records: Model['SharedServerFleetDelegationDecision'][] = [];
    let relay: string | undefined;
    let cursor: string | undefined;
    let pages = 0;
    do {
      const response = await authority.exchange({ path: relayPath, method: 'GET', cursor });
      if (response.status !== 200 || !response.body || typeof response.body !== 'object') return;
      const envelope = response.body as { relay?: string; result?: unknown };
      if (!envelope.relay || !URL.parse(envelope.relay) || (relay && relay !== envelope.relay) ||
          !validateResponse(contract.api, 'listSharedServerFleetDelegationDecisions', 200, envelope.result).ok) return;
      relay = envelope.relay;
      const batch = envelope.result as { items: Model['SharedServerFleetDelegationDecision'][]; nextCursor?: string };
      records.push(...batch.items);
      cursor = batch.nextCursor;
    } while (cursor && ++pages < 100);
    if (!relay || cursor) return;

    for (const [operationId, decision] of Object.entries(managed.fleetDelegationOutbox ?? {})) {
      if (managed.fleetRelayedOperations?.[operationId]) continue;
      const sent = await authority.exchange({ path: relayPath, method: 'POST', requestKey: operationId, body: JSON.stringify(decision) });
      const delivered = sent.body as { relay?: string; result?: Model['SharedServerFleetDelegationDecision'] } | undefined;
      if (sent.status === 200 && delivered?.relay === relay && delivered.result?.signedDecision === decision.signedDecision) {
        await state.change(teamId, undefined, ledger => { (ledger.managed.fleetRelayedOperations ??= {})[operationId] = true; });
      }
    }

    const inbox: FleetDelegationJournal = {};
    const scopeDigest = runnerDocumentDigest(scope);
    for (const decision of records) {
      const publicKey = fleetDelegationSigner(decision.signedDecision);
      const claims = publicKey && verifyFleetDelegationDecision(decision.signedDecision, publicKey) as
        Model['SharedServerFleetDelegationDecisionClaims'] | undefined;
      if (!claims || !publicKey || !claims.owner || !claims.consumer ||
          ![claims.owner, claims.consumer].some(participant => runnerDocumentDigest(participant) === scopeDigest)) continue;
      const owner = { scope: claims.owner, revision: relay, publicKey };
      const consumer = { scope: claims.consumer, revision: relay, publicKey };
      const evidence = verifyFleetDecision(contract.api, decision, claims.action === 'accept' ? consumer : owner, relay);
      if (evidence) recordFleetDecision(inbox, evidence, owner, consumer);
    }
    await state.change(teamId, undefined, ({ managed: current }) => {
      current.fleetDelegationInbox = inbox;
      current.fleetRelayOrigin = relay;
      const fleet = current.sharedFleet;
      if (!fleet) return;
      for (const row of Object.values(inbox)) {
        const { offer, acceptance } = row;
        if (!acceptance || offer.claims.fleetId !== fleet.id) continue;
        acceptFleetDelegation(fleet, row, { scope: offer.claims.owner, revision: relay!, publicKey: offer.signerKey },
          { scope: offer.claims.consumer, revision: relay!, publicKey: acceptance.signerKey });
      }
    });
  }

  // Retry only receipts retained by an interactive apply. One synchronization runs at a time per installation.
  function sync(teamId: string) {
    let pending: Promise<void> | undefined;
    const tick = () => {
      pending ??= use(teamId, 'listSharedServerFleetDelegationOffers', () => reconcileDelegations(teamId))
        .then(() => undefined, () => undefined).finally(() => { pending = undefined; });
    };
    tick();
    const timer = setInterval(tick, 10_000);
    timer.unref();
    return async () => { clearInterval(timer); await pending; };
  }

  const currentDetails = (handlers: Handlers, managed: Awaited<ReturnType<typeof state.read>>['managed'],
    scope: Scope, id: string, intent: Intent, revision: number) => {
    if (intent.action === 'accept_delegation') return handlers.reviewInboundFleetOffer?.(managed, scope, id, intent);
    const fleet = managed.sharedFleet;
    if (fleet?.activationRevision === revision && (intent.action !== 'configure_ingress' || fleetSupportsWorkspace(fleet))) {
      return handlers.reviewFleetChange(fleet, scope, id, intent, managed, clock());
    }
  };

  async function preview(teamId: string, person: string, input: Intent, requestKey: string) {
    const owner = await scopedOwner(teamId, person);
    if (owner !== 200) return { status: owner };
    return await use(teamId, previewName, async (handlers, scope, releaseId, revision) => {
      const key = runnerDocumentDigest([previewName, requestKey]);
      const intentDigest = runnerDocumentDigest([scope, input]);
      const existing = await store.findWorkspaceReviewByRequest(teamId, person, key);
      if (existing) return existing.intentDigest === intentDigest && (existing.document as SharedFleetReview).kind === 'shared-server-fleet'
        ? { status: 201, body: (existing.document as SharedFleetReview).plan } as const : { status: 409 } as const;
      const { managed } = await state.read(teamId);
      if (input.action === 'configure_ingress' && managed.sharedFleet && !fleetSupportsWorkspace(managed.sharedFleet)) {
        return { status: 422, reason: 'Enable a signed Server release that supports private workspace ingress.' } as const;
      }
      const id = randomUUID();
      const details = currentDetails(handlers, managed, scope, id, input, revision);
      if (!details) return { status: 422, reason: 'Review the current fleet revision and exact change.' } as const;
      const consumer = input.consumer;
      const localOffer = scope.installationRole === 'hub' && input.action === 'offer_delegation';
      const linkRevision = localOffer && consumer?.installationRole === 'spoke'
        ? await store.readMarketplaceLinkRevision(teamId, consumer.installationId) : undefined;
      if (localOffer && !linkRevision) return { status: 422, reason: 'Connect the recipient installation to this team’s Marketplace first.' } as const;
      const team = await store.getTeam(teamId);
      if (!team.ok) return absent;
      const review = new URL('/dashboard/teams/' + encodeURIComponent(team.value.name) + '/connections/server-runners/reviews/' + id, site);
      const data: Omit<Proposal, 'digest'> = { id, scope: { teamId, installationId: scope.installationId }, action: 'change_shared_server_fleet',
        expiresAt: stamp(clock() + 900_000), approval: 'human_step_up', blockers: details.blockers, changes: [actions[input.action]],
        review: { rel: 'review', href: review.href }, integrationContribution: { namespace: 'server', integrationReleaseId: releaseId,
          detailsDigest: details.detailsDigest, details: { rel: 'fleet-review', href: review.href } } };
      const plan = { ...data, digest: runnerDocumentDigest([data, revision, linkRevision ?? null]) };
      const document: SharedFleetReview = { kind: 'shared-server-fleet', details, plan, createdAt: stamp(clock()),
        activationRevision: revision, ...(linkRevision ? { linkRevision } : {}) };
      const saved = await store.reserveWorkspaceReview({ id, teamId, actorId: person, requestKey: key, intentDigest,
        digest: plan.digest, expiresAt: plan.expiresAt, document });
      if (!saved) return { status: 409 } as const;
      return { status: 201, body: (saved.document as SharedFleetReview).plan } as const;
    }) ?? absent;
  }

  async function readable(review: SharedFleetReview, team: string, person: string) {
    return review.plan.scope.installationId === installation.installationId && review.plan.scope.teamId === team &&
      await scopedOwner(team, person) === 200;
  }

  async function approve(review: SharedFleetReview, operator: Operator) {
    const team = review.plan.scope.teamId;
    if (!team || !await readable(review, team, operator.person.id)) return absent;
    if (operator.claims.clientId !== 'platfolio-web' || !bootstrapDisclosureExpiry(operator.claims.authenticatedAt, clock())) return needsApproval;
    if (review.plan.blockers.length) return { status: 422, reason: review.plan.blockers[0]!.message } as const;
    if (review.linkRevision && review.linkRevision !== await store.readMarketplaceLinkRevision(team, review.details.intent.consumer!.installationId)) {
      return expired;
    }
    const current = await use(team, previewName, async (handlers, scope, release, revision) => {
      const { managed } = await state.read(team);
      return Boolean(revision === review.activationRevision && review.plan.integrationContribution.integrationReleaseId === release &&
        currentDetails(handlers, managed, scope, review.plan.id, review.details.intent, revision)?.detailsDigest === review.details.detailsDigest);
    });
    if (!current) return expired;
  }

  const read = bindOperatorReader(contract, context, readName, async (person, { path }, operator) => {
    if (operator && operator.claims.clientId !== 'platfolio-web' && !operator.claims.scope.includes('server-runners:read')) return { status: 403 };
    const team = String(path.teamId);
    const stored = await store.readWorkspaceReview(String(path.planId), person);
    const review = stored?.document as SharedFleetReview | undefined;
    return review?.kind === 'shared-server-fleet' && await readable(review, team, person)
      ? { status: 200, body: review.details } : absent;
  });
  const offersName = 'listSharedServerFleetDelegationOffers';
  const offers = bindOperatorReader(contract, context, offersName, async (person, { path, query }, operator) => {
    if (operator?.claims.clientId !== 'platfolio-web') return absent;
    const team = String(path.teamId);
    const owner = await scopedOwner(team, person);
    if (owner !== 200) return { status: owner };
    return await use(team, offersName, async (_, scope) => {
      const { managed } = await state.read(team);
      const inbox = Object.values(managed.fleetDelegationInbox ?? {}).filter(row =>
        runnerDocumentDigest(row.offer.claims.consumer) === runnerDocumentDigest(scope));
      const projections = inbox.map(projectFleetDelegationOffer).map(item => ({ id: item.delegation.id, item }))
        .sort((left, right) => left.id.localeCompare(right.id));
      const { items, nextCursor } = paginateById(projections, 100, typeof query.cursor === 'string' ? query.cursor : undefined, [offersName, person, scope]);
      return { status: 200, body: { items: items.map(row => row.item), ...(nextCursor ? { nextCursor } : {}) } } as const;
    }) ?? absent;
  });

  const route = bindProtectedOperation(contract, context, previewName, ({ operator, path, body, headers }) => {
    if (operator.claims.clientId !== 'platfolio-web' && !operator.claims.scope.includes('server-runners:plan')) return Promise.resolve({ status: 403 } as const);
    return preview(String(path.teamId), operator.person.id, body as Intent, headers.get('Idempotency-Key')!);
  });
  const tool = bindRecordTool(contract, previewName, (args, person) =>
    preview(String(args.teamId), person, args.input as Intent, String(args.requestKey)), 'preview');

  function result(review: SharedFleetReview) {
    const { plan, createdAt } = review;
    const body: Model['Operation'] = { id: plan.id, planId: plan.id, scope: plan.scope, action: plan.action, createdAt,
      state: review.details.intent.action === 'accept_delegation' ? 'queued' : 'succeeded', blockers: [], evidence: [], integrationContribution: plan.integrationContribution,
      link: { rel: 'operation', href: new URL('/dashboard/operations/' + plan.id, site).href } };
    return { status: 202 as const, body, location: body.link.href };
  }

  async function observe(review: SharedFleetReview, person: string) {
    const team = review.plan.scope.teamId;
    if (!team || !await readable(review, team, person)) return;
    const { requests } = await state.read(team);
    if (requests['fleet-review:' + review.plan.id]?.digest === review.plan.digest) return result(review);
  }

  return { read, offers, route, tool, approve, readable, observe, sync,
    async apply(review: SharedFleetReview, operator: Operator) {
      if (operator.claims.clientId !== 'platfolio-web') return needsApproval;
      const previous = await observe(review, operator.person.id);
      if (previous) return previous;
      const blocker = await approve(review, operator);
      if (blocker) return blocker;
      const team = review.plan.scope.teamId!;
      if (Date.parse(review.plan.expiresAt) <= clock()) return expired;
      return await use(team, previewName, (handlers, scope, release, revision) => state.change(team, operator.person.id, (ledger, now) => {
        if (revision !== review.activationRevision || release !== review.plan.integrationContribution.integrationReleaseId ||
            Date.parse(review.plan.expiresAt) <= now) return expired;
        const key = 'fleet-review:' + review.plan.id;
        if (ledger.requests[key]?.digest === review.plan.digest) return result(review);
        if (currentDetails(handlers, ledger.managed, scope, review.plan.id, review.details.intent, revision)?.detailsDigest !== review.details.detailsDigest) {
          return expired;
        }
        const approved = { planId: review.plan.id, planDigest: review.plan.digest, operationId: review.plan.id };
        const relay = authority?.relay ?? ledger.managed.fleetRelayOrigin;
        if (review.details.intent.action === 'accept_delegation') {
          if (!authority || !relay || !handlers.queueFleetDecision?.(ledger.managed, review.details, scope, approved, relay, authority.key)) {
            return { status: 503, reason: 'The linked marketplace decision channel is unavailable.' } as const;
          }
        } else {
          const applied = handlers.applyFleetReview(ledger.managed, scope, review.details, authority?.key, now);
          if (!('body' in applied)) return applied;
          if (authority && relay && 'consumer' in applied.body) {
            handlers.queueFleetDecision?.(ledger.managed, review.details, scope, approved, relay, authority.key, applied.body);
            if (review.linkRevision) (ledger.managed.fleetOfferLinkRevisions ??= {})[applied.body.id] = review.linkRevision;
          }
        }
        ledger.requests[key] = { digest: review.plan.digest, expiresAt: Number.MAX_SAFE_INTEGER };
        return result(review);
      })) ?? absent;
    },
  };
}
