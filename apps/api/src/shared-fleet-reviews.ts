import { randomUUID } from 'node:crypto';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import { bootstrapDisclosureExpiry } from '@platfolio/workspaces/bootstrap';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import type { applyFleetReview, reviewFleetChange } from '../../../integrations/server/src/fleet/review.ts';
import { serverRunnerState, stamp } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import { runnerDocumentDigest, type RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import type { Operator } from './operator.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { bindRecordTool } from './record-tool.ts';
import { runnerIntegrationScope } from './server-native-release.ts';

type Scope = Model['ServerRunnerIssuerScope'];
type Review = Model['SharedServerFleetPlan'];
type Intent = Model['SharedServerFleetChange'];
type Proposal = Model['Plan'] & { integrationContribution: Model['RuntimeProductPlan'] };
export type SharedFleetReview = { kind: 'shared-server-fleet'; details: Review; plan: Proposal; createdAt: string; activationRevision: number };
type Handlers = { reviewFleetChange: typeof reviewFleetChange; applyFleetReview: typeof applyFleetReview };

const absent = { status: 404 } as const;
const expired = { status: 412 } as const;
const needsApproval = { status: 403, code: 'verification_required', reason: 'Confirm your sign-in to approve this fleet change.' } as const;

const actions: Record<Intent['action'], string> = {
  offer_delegation: 'Offer scoped access to this fleet.', accept_delegation: 'Accept a reviewed fleet delegation.',
  revoke_delegation: 'Revoke future fleet placements for this delegation.', adopt_ssh_placement: 'Adopt an existing private deployment.',
  place: 'Place the approved workload against current fleet capacity.', retry_rollout: 'Retry servers with failed updates.',
  recover_runner: 'Recover the selected runner with its verified release.',
};

export function bindSharedFleetReviews(contract: ProductContract, context: KernelContext, runtime: ReturnType<typeof runtimeIntegrations>,
  installation: Omit<Scope, 'teamId'>, api: string, site: string, clock = Date.now) {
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

  async function preview(teamId: string, person: string, input: Intent, requestKey: string) {
    const owner = await scopedOwner(teamId, person);
    if (owner !== 200) return { status: owner };
    return await use(teamId, previewName, async (handlers, scope, releaseId, revision) => {
      const key = runnerDocumentDigest([previewName, requestKey]);
      const intentDigest = runnerDocumentDigest([scope, input]);
      const existing = await store.findWorkspaceReviewByRequest(teamId, person, key);
      if (existing) return existing.intentDigest === intentDigest && (existing.document as SharedFleetReview).kind === 'shared-server-fleet'
        ? { status: 201, body: (existing.document as SharedFleetReview).plan } as const : { status: 409 } as const;
      const fleet = (await state.read(teamId)).managed.sharedFleet;
      if (!fleet || fleet.activationRevision !== revision) return expired;
      const id = randomUUID();
      const details = handlers.reviewFleetChange(fleet, scope, id, input);
      if (!details) return { status: 422, reason: 'Review the current fleet revision and exact change.' } as const;
      const team = await store.getTeam(teamId);
      if (!team.ok) return absent;
      const review = new URL('/dashboard/teams/' + encodeURIComponent(team.value.name) + '/connections/server-runners/reviews/' + id, site);
      const data: Omit<Proposal, 'digest'> = { id, scope: { teamId, installationId: scope.installationId }, action: 'change_shared_server_fleet',
        expiresAt: stamp(clock() + 900_000), approval: 'human_step_up', blockers: details.blockers, changes: [actions[input.action]],
        review: { rel: 'review', href: review.href }, integrationContribution: { namespace: 'server', integrationReleaseId: releaseId,
          detailsDigest: details.detailsDigest, details: { rel: 'fleet-review', href: review.href } } };
      const plan = { ...data, digest: runnerDocumentDigest([data, revision]) };
      const document: SharedFleetReview = { kind: 'shared-server-fleet', details, plan, createdAt: stamp(clock()), activationRevision: revision };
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
    const current = await use(team, previewName, async (handlers, scope, release, revision) => {
      const fleet = (await state.read(team)).managed.sharedFleet;
      return Boolean(fleet && fleet.activationRevision === revision && revision === review.activationRevision &&
        review.plan.integrationContribution.integrationReleaseId === release &&
        handlers.reviewFleetChange(fleet, scope, review.plan.id, review.details.intent)?.detailsDigest === review.details.detailsDigest);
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
  const route = bindProtectedOperation(contract, context, previewName, ({ operator, path, body, headers }) => {
    if (operator.claims.clientId !== 'platfolio-web' && !operator.claims.scope.includes('server-runners:plan')) return Promise.resolve({ status: 403 } as const);
    return preview(String(path.teamId), operator.person.id, body as Intent, headers.get('Idempotency-Key')!);
  });
  const tool = bindRecordTool(contract, previewName, (args, person) =>
    preview(String(args.teamId), person, args.input as Intent, String(args.requestKey)), 'preview');

  function result(review: SharedFleetReview) {
    const { plan, createdAt } = review;
    const body: Model['Operation'] = { id: plan.id, planId: plan.id, scope: plan.scope, action: plan.action, createdAt,
      state: 'succeeded', blockers: [], evidence: [], integrationContribution: plan.integrationContribution,
      link: { rel: 'operation', href: new URL('/dashboard/operations/' + plan.id, site).href } };
    return { status: 202 as const, body, location: body.link.href };
  }

  async function observe(review: SharedFleetReview, person: string) {
    const team = review.plan.scope.teamId;
    if (!team || !await readable(review, team, person)) return;
    const { requests } = await state.read(team);
    if (requests['fleet-review:' + review.plan.id]?.digest === review.plan.digest) return result(review);
  }

  return { read, route, tool, approve, readable, observe,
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
        const applied = handlers.applyFleetReview(ledger.managed, scope, review.details);
        if (!('body' in applied)) return applied;
        ledger.requests[key] = { digest: review.plan.digest, expiresAt: Number.MAX_SAFE_INTEGER };
        return result(review);
      })) ?? absent;
    },
  };
}
