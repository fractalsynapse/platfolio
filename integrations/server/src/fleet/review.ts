import type { KeyObject } from 'node:crypto';
import { applyWorkspaceIngress, ingressCandidate } from './workspace-ingress.ts';
import { projectFleetDelegationOffer } from './delegation.ts';
import type { ManagedServerRunners } from './managed-server-runners.ts';
import { changeFleetDelegation, type SharedServerFleetJournal } from './shared-server-fleet.ts';
import { runnerDocumentDigest, type RunnerSchemas as Model } from './server-runner-wire.ts';

type Change = Model['SharedServerFleetChange'];
type Scope = Model['ServerRunnerIssuerScope'];
type Review = Model['SharedServerFleetPlan'];
const same = (left: unknown, right: unknown) => runnerDocumentDigest(left) === runnerDocumentDigest(right);

const fields: Record<Change['action'], string[]> = {
  offer_delegation: ['consumer'], accept_delegation: ['delegationId'], revoke_delegation: ['delegationId'],
  adopt_ssh_placement: ['workloadId', 'predecessorDigest'], place: ['workload', 'resources'],
  retry_rollout: ['rolloutId'], recover_runner: ['rolloutId', 'runnerId'], configure_ingress: ['workspaceIngress'],
};

export function reviewFleetChange(fleet: SharedServerFleetJournal, actor: Scope, planId: string, intent: Change, managed?: ManagedServerRunners, now = Date.now()): Review | undefined {
  if (!same(actor, fleet.owner) || fleet.revision !== intent.expectedRevision ||
      Object.keys(intent).some(key => key !== 'action' && key !== 'expectedRevision' && !fields[intent.action].includes(key))) return;
  const rollout = fleet.desiredRolloutId && fleet.rollouts[fleet.desiredRolloutId];
  const release = rollout ? rollout.desired.release : undefined;
  const blockers: Review['blockers'] = [];
  const affectedWorkloads = intent.delegationId ? Object.values(fleet.workloads)
    .filter(row => row.delegationId === intent.delegationId).map(({ id }) => id).slice(0, 100) : [];
  let ingress: ReturnType<typeof ingressCandidate>;
  if (intent.action === 'configure_ingress') {
    ingress = managed && intent.workspaceIngress && ingressCandidate(fleet, managed, intent.workspaceIngress.workspaceDomain, now,
      intent.workspaceIngress.floatingAddress);
    if (!ingress) blockers.push({ code: 'verification_required', message: intent.workspaceIngress?.floatingAddress ?
      'Verify three approved runners on the same private subnet and enter a reserved address in that subnet and a suffix within the reviewed TLS zone.' :
      'Update an approved runner and select a private suffix within the reviewed TLS zone.' });
  } else if (intent.action === 'offer_delegation') {
    if (!intent.consumer || same(intent.consumer, actor) || Object.values(fleet.delegations).some(row =>
      row.state !== 'revoked' && same(row.consumer, intent.consumer))) return;
  } else if (intent.action === 'revoke_delegation') {
    if (!intent.delegationId || fleet.delegations[intent.delegationId]?.state === 'revoked' || !fleet.delegations[intent.delegationId]) return;
  } else if (intent.action === 'retry_rollout' || intent.action === 'recover_runner') {
    if (!rollout || rollout.id !== intent.rolloutId || intent.action === 'recover_runner' && (!intent.runnerId || !rollout.results[intent.runnerId])) return;
  } else {
    blockers.push({ code: 'verification_required',
      message: intent.action === 'place' ? 'Prepare an approved workload execution plan at the owning installation.' :
        intent.action === 'accept_delegation' ? 'Verify the offer and both installation owners through the installation connection.' :
          'Verify the existing deployment, retained volumes and HTTPS placement before approving migration.' });
  }
  const result = { planId, fleetId: fleet.id, revision: fleet.revision, intent, affectedWorkloads, blockers,
    ...(release ? { release } : {}), ...(ingress ? { workspaceIngress: ingress.view } : {}) };
  return { ...result, detailsDigest: runnerDocumentDigest(ingress ? [result, ingress.gatewayId,
    ingress.runner.receipt.bindingRevision, ingress.policy, managed?.tls?.revision, ...(ingress.floating ? [ingress.floating] : [])] : result) };
}

export function applyFleetReview(managed: ManagedServerRunners, actor: Scope, review: Review, issuerKey?: KeyObject, now = Date.now()) {
  const fleet = managed.sharedFleet;
  const current = fleet && reviewFleetChange(fleet, actor, review.planId, review.intent, managed, now);
  if (!fleet || !current || review.blockers.length || !same(review, current)) return { status: 412 } as const;
  const { intent } = review;
  if (intent.action === 'configure_ingress') {
    const applied = issuerKey && applyWorkspaceIngress(fleet, managed, review, issuerKey, now);
    return applied ? { status: 200, body: applied } as const : { status: 412 } as const;
  }
  if (intent.action === 'offer_delegation' || intent.action === 'revoke_delegation') return changeFleetDelegation(fleet, actor, intent);
  if (intent.action !== 'retry_rollout' && intent.action !== 'recover_runner') return { status: 422 } as const;
  const rollout = fleet.rollouts[intent.rolloutId!];
  if (!rollout || rollout.id !== fleet.desiredRolloutId) return { status: 412 } as const;
  const servers = intent.runnerId ? [intent.runnerId] : Object.keys(rollout.results);
  const generation = ++fleet.revision;
  for (const server of servers) {
    const result = rollout.results[server];
    if (result?.state === 'blocked' || result?.state === 'rolled_back') {
      delete rollout.results[server];
      delete rollout.assignments[server];
      (rollout.retryGeneration ??= {})[server] = generation;
    }
  }
  return { status: 200, body: { rolloutId: rollout.id } } as const;
}

export function reviewInboundFleetOffer(managed: ManagedServerRunners, actor: Scope, planId: string, intent: Change): Review | undefined {
  if (intent.action !== 'accept_delegation' || !intent.delegationId || Object.keys(intent).some(key =>
    key !== 'action' && key !== 'expectedRevision' && key !== 'delegationId')) return;
  const record = Object.values(managed.fleetDelegationInbox ?? {}).find(candidate =>
    candidate.offer.claims.delegationId === intent.delegationId && same(candidate.offer.claims.consumer, actor));
  if (!record || record.revocation || record.acceptance || record.offer.claims.fleetRevision !== intent.expectedRevision) return;
  const delegationOffer = projectFleetDelegationOffer(record);
  const details = { planId, fleetId: delegationOffer.fleetId, revision: delegationOffer.fleetRevision,
    intent, delegationOffer, affectedWorkloads: [], blockers: [] };
  return { ...details, detailsDigest: runnerDocumentDigest(details) };
}
