import type { KeyObject } from 'node:crypto';
import { validateAgainst, type SpecDocument } from '../../../../packages/api-contract/src/index.ts';
import { changeFleetDelegation, type SharedServerFleetJournal } from './shared-server-fleet.ts';
import type { ManagedServerRunners } from './managed-server-runners.ts';
import { runnerDigest, runnerDocumentDigest, signFleetDelegationDecision, verifyFleetDelegationDecision, type RunnerSchemas as Model } from './server-runner-wire.ts';

type Claims = Model['SharedServerFleetDelegationDecisionClaims'];
type Decision = Model['SharedServerFleetDelegationDecision'];
type Scope = Model['ServerRunnerIssuerScope'];
export type FleetInstallationLink = { scope: Scope; revision: string; publicKey: string };
type Link = FleetInstallationLink;
type Verified = { decision: Decision; claims: Claims; signerKey: string };
type DelegationRecord = {
  ownerLink: string;
  consumerLink: string;
  offer: Verified;
  acceptance?: Verified;
  revocation?: Verified;
};

export type FleetDelegationJournal = Record<string, DelegationRecord>;

const equal = (left: unknown, right: unknown) => runnerDocumentDigest(left) === runnerDocumentDigest(right);
const forbidden = { status: 403 } as const;
const stale = { status: 412 } as const;
const conflict = { status: 409 } as const;

const linkEvidence = (link: Link) => runnerDocumentDigest([link.scope, link.revision]);

function activeLinks(record: DelegationRecord, owner: Link, consumer: Link) {
  return record.ownerLink === linkEvidence(owner) && record.consumerLink === linkEvidence(consumer) &&
    equal(record.offer.claims.owner, owner.scope) && equal(record.offer.claims.consumer, consumer.scope);
}

export function verifyFleetDecision(spec: SpecDocument, decision: Decision, signer: Link, relay: string) {
  const payload = verifyFleetDelegationDecision(decision.signedDecision, signer.publicKey);
  if (!validateAgainst(spec, { $ref: '#/components/schemas/SharedServerFleetDelegationDecisionClaims' }, payload).ok) return;
  const claims = payload as Claims;
  if (claims.relay !== relay || claims.owner.installationId === claims.consumer.installationId ||
      !equal(signer.scope, claims.action === 'accept' ? claims.consumer : claims.owner)) return;
  return { decision, claims, signerKey: signer.publicKey } satisfies Verified;
}

/** Apply under the relay team's journal transaction after resolving both current verified links. */
export function recordFleetDecision(journal: FleetDelegationJournal, decision: Verified, owner: Link, consumer: Link) {
  const { claims } = decision;
  if (!equal(owner.scope, claims.owner) || !equal(consumer.scope, claims.consumer) ||
      decision.signerKey !== (claims.action === 'accept' ? consumer.publicKey : owner.publicKey)) return forbidden;
  const key = runnerDocumentDigest([claims.fleetId, claims.delegationId]);
  const current = journal[key];
  if (claims.action === 'offer') {
    if (current) return activeLinks(current, owner, consumer) && equal(current.offer, decision)
      ? { status: 200, body: current.offer.decision } as const : conflict;
    if (claims.delegationRevision !== 1 || claims.offerDigest) return stale;
    journal[key] = { ownerLink: linkEvidence(owner), consumerLink: linkEvidence(consumer), offer: decision };
    return { status: 200, body: decision.decision } as const;
  }
  if (!current || !activeLinks(current, owner, consumer) || claims.offerDigest !== runnerDigest(current.offer.decision.signedDecision)) return stale;
  if (claims.action !== 'accept' && current.offer.signerKey !== owner.publicKey) return forbidden;
  const previous = claims.action === 'accept' ? current.acceptance : current.revocation;
  if (previous) return equal(previous, decision) ? { status: 200, body: previous.decision } as const : conflict;
  const next = current.offer.claims.delegationRevision + 1;
  const concurrentRevocation = claims.action === 'revoke' && current.acceptance && claims.delegationRevision === next + 1;
  if (current.revocation || claims.fleetRevision < current.offer.claims.fleetRevision ||
      claims.delegationRevision !== next && !concurrentRevocation) return stale;

  if (claims.action === 'accept') current.acceptance = decision;
  else current.revocation = decision;
  return { status: 200, body: decision.decision } as const;
}

export function projectFleetDelegationOffer(record: DelegationRecord): Model['SharedServerFleetDelegationOffer'] {
  const { offer, acceptance, revocation } = record;
  const { fleetId, owner, consumer, delegationId } = offer.claims;
  return { fleetId, owner, fleetRevision: (revocation ?? offer).claims.fleetRevision,
    offerDigest: runnerDigest(offer.decision.signedDecision), delegation: {
      id: delegationId, consumer, state: revocation ? 'revoked' : acceptance ? 'active' : 'awaiting_acceptance',
      revision: (revocation ?? acceptance ?? offer).claims.delegationRevision,
    } };
}

export function acceptFleetDelegation(fleet: SharedServerFleetJournal, record: DelegationRecord, owner: Link, consumer: Link) {
  const { offer, acceptance, revocation } = record;
  const binding = fleet.delegations[offer.claims.delegationId];
  if (!acceptance || revocation || !activeLinks(record, owner, consumer) || fleet.id !== offer.claims.fleetId ||
      !equal(fleet.owner, owner.scope) || offer.signerKey !== owner.publicKey || acceptance.signerKey !== consumer.publicKey || !binding || !equal(binding.consumer, consumer.scope)) return forbidden;
  if (binding.state === 'active' && binding.revision === acceptance.claims.delegationRevision) {
    return { status: 200, body: binding } as const;
  }
  if (binding.state !== 'awaiting_acceptance' || binding.revision !== offer.claims.delegationRevision ||
      acceptance.claims.delegationRevision !== binding.revision + 1) return stale;
  return changeFleetDelegation(fleet, consumer.scope, { action: 'accept_delegation', expectedRevision: fleet.revision, delegationId: binding.id });
}

export function queueFleetDecision(managed: ManagedServerRunners, review: Model['SharedServerFleetPlan'],
  actor: Scope, approved: { planId: string; planDigest: string; operationId: string }, relay: string, key: KeyObject,
  applied?: Model['SharedServerFleetDelegation']) {
  const action = review.intent.action;
  const outbox = managed.fleetDelegationOutbox ??= {};
  if (outbox[approved.operationId]) return outbox[approved.operationId];
  if (action === 'accept_delegation' && review.delegationOffer) {
    const { owner, fleetId, offerDigest, fleetRevision, delegation } = review.delegationOffer;
    const decision = signFleetDelegationDecision({ ...approved, action: 'accept', relay, owner, consumer: actor, fleetId, offerDigest,
      fleetRevision, delegationId: delegation.id, delegationRevision: delegation.revision + 1 }, key);
    outbox[approved.operationId] = decision;
    return decision;
  }
  const fleet = managed.sharedFleet;
  if (!fleet || !applied || (action !== 'offer_delegation' && action !== 'revoke_delegation')) return;
  const offers = managed.fleetOfferById ??= {};
  const offer = offers[applied.id];
  if (action === 'revoke_delegation' && !offer) return;
  const decision = signFleetDelegationDecision({ ...approved, action: action === 'offer_delegation' ? 'offer' : 'revoke', relay,
    owner: actor, consumer: applied.consumer, fleetId: fleet.id, fleetRevision: fleet.revision, delegationId: applied.id,
    delegationRevision: applied.revision, ...(offer ? { offerDigest: offer.digest } : {}) }, key);
  if (!offer) offers[applied.id] = { digest: runnerDigest(decision.signedDecision), revision: applied.revision };
  outbox[approved.operationId] = decision;
  return decision;
}

/** Resolve the accepted consumer from the current marketplace link and both signed decisions. */
export function activeFleetConsumer(managed: ManagedServerRunners, fleet: SharedServerFleetJournal,
  delegationId: string, spokeId: string, linkRevision: string) {
  const delegation = fleet.delegations[delegationId];
  const relay = managed.fleetDelegationRelay?.[runnerDocumentDigest([fleet.id, delegationId])];
  const consumer = delegation?.consumer;
  if (!consumer || consumer.installationRole !== 'spoke' || consumer.installationId !== spokeId || delegation.state !== 'active' ||
      !relay?.acceptance || relay.revocation || relay.acceptance.claims.delegationRevision !== delegation.revision ||
      !equal(relay.acceptance.claims.consumer, consumer) || !equal(relay.offer.claims.owner, fleet.owner) ||
      relay.consumerLink !== linkEvidence({ scope: consumer, revision: linkRevision, publicKey: '' })) return;
  return { delegation, consumer, consumerKey: relay.acceptance.signerKey };
}
