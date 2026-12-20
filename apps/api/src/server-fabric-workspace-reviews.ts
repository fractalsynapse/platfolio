import { fleetSupportsWorkspace, projectWorkspaceIngress } from '../../../integrations/server/src/fleet/workspace-ingress.ts';
import { digestOnlySpokePin } from '@platfolio/workspaces/spoke-pin';
import { runnerFabric } from '../../../integrations/server/src/fleet/server-runner-discovery.ts';
import { randomUUID } from 'node:crypto';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { bootstrapDisclosureExpiry } from '@platfolio/workspaces/bootstrap';
import { workspacePackages } from '@platfolio/workspaces/spoke-packages';
import { openFabricPlacement, placementCapacityIsCurrent, projectFabricPlacement } from '../../../integrations/server/src/fleet/server-fabric-placement.ts';
import { projectFleetServer, submitFleetOffer } from '../../../integrations/server/src/fleet/shared-server-fleet.ts';
import { liveFabricBinding } from '../../../integrations/server/src/fleet/server-fabric-workspace.ts';
import { missing, stale, stamp, type serverRunnerState } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import { runnerDocumentDigest, type RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { bindRecordTool } from './record-tool.ts';
import type { activeServerAdapter, runnerInstallers } from './server-spoke-reviews.ts';
import type { Operator } from './operator.ts';

type Plan = Model['Plan'] & { serverFabricPlacement: Model['ServerFabricPlacementPlan']; proposed: Model['Pin'] };
type Installer = Model['ServerSpokeInstaller'];
export type WorkspaceFabricReview = {
  kind: 'server-fabric-workspace';
  plan: Plan;
  createdAt: string;
  revision: string;
  installer: Installer;
  origins: Record<string, Model['ServerSpokeOrigins']>;
};

// This is the pinned Server runner workspace Compose profile. It has no GPU workload.
const serviceNames = ['api', 'database', 'identity', 'registry-storage', 'site', 'vault', 'worker'];
const unavailable = { status: 409, reason: 'Enable Server and select a workspace release with an admitted Server installer.' } as const;

export function workspaceFabricReviews(contract: ProductContract, context: KernelContext, config: BootConfig,
  ledger: ReturnType<typeof serverRunnerState>, hubId: string, site: string, adapter: ReturnType<typeof activeServerAdapter>,
  installers: ReturnType<typeof runnerInstallers>, clock = Date.now) {
  const packages = workspacePackages(context.store, config.installation?.configuration, config.build);
  const owner = async (teamId: string, actor: string) => {
    const member = await context.store.getTeamMember(teamId, actor);
    return !member.ok ? 404 : member.value.role !== 'owner' ? 403 : 200;
  };

  async function selectInstaller(teamId: string, personId: string, subject: Model['ServerFabricPlacementSubject']) {
    if (subject.kind !== 'workspace') return;
    const admitted = installers.get(subject.packageReleaseId);
    const selected = await packages.get({ teamId, personId }, subject.packageReleaseId);
    if (!admitted || !selected || selected.release.buildEvidence?.digest !== subject.packageEvidenceDigest ||
        selected.release.buildEvidence && selected.release.buildEvidence.profileDigest !== admitted.profileDigest) return;
    return { ...admitted, pin: digestOnlySpokePin(selected.release.pin) };
  }

  async function preview(teamId: string, personId: string, fabricId: string, input: Model['ServerFabricPlacementInput'], key: string) {
    const access = await owner(teamId, personId);
    if (access !== 200) return { status: access } as const;
    if (input.subject.kind !== 'workspace') return { status: 422, reason: 'Plan a private workspace launch from the hub.' } as const;
    if (!input.resources || input.resources.gpu) return { status: 422, reason: 'Set the CPU, memory and disk reservation for this workspace.' } as const;
    const requestKey = runnerDocumentDigest(['server-fabric-workspace', key]);
    const intentDigest = runnerDocumentDigest([teamId, fabricId, input]);
    const saved = await context.store.findWorkspaceReviewByRequest(teamId, personId, requestKey);
    if (saved) return saved.intentDigest === intentDigest && (saved.document as WorkspaceFabricReview).kind === 'server-fabric-workspace'
      ? { status: 201, body: (saved.document as WorkspaceFabricReview).plan } as const : { status: 409 } as const;
    const { managed, jobs } = await ledger.read(teamId);
    const fabric = runnerFabric(managed, fabricId);
    if (!fabric) return missing;
    if (fabric.revision !== input.expectedFabricRevision) return stale;
    const [active, installer] = await Promise.all([adapter(teamId), selectInstaller(teamId, personId, input.subject)]);
    if (!active || !installer) return unavailable;
    const sharedFleet = managed.sharedFleet?.id === fabricId ? managed.sharedFleet : undefined;
    const ingress = sharedFleet && projectWorkspaceIngress(sharedFleet, managed, clock(), false);
    if (installer.provenance && (!sharedFleet || ingress?.state !== 'ready')) {
      return { status: 409, reason: 'Verify the shared fleet ingress and a compatible signed Server runner release.' } as const;
    }
    const origins: WorkspaceFabricReview['origins'] = {};
    const candidates: Plan['serverFabricPlacement']['candidates'] = [];
    const now = clock();
    for (const row of Object.values(managed.runners)) {
      if (row.target.fabricId !== fabricId || !row.receipt.bindingRevision) continue;
      const { runnerId, bindingRevision } = row.receipt;
      const shared = managed.sharedFleet?.id === fabricId ? projectFleetServer(managed.sharedFleet, managed, runnerId, now) : undefined;
      const binding = liveFabricBinding(row, now);
      const capacity = shared?.capacity ?? binding?.capacity;
      const candidate = { runnerId, bindingRevision, ...(capacity ? { capacity } : {}) };
      let endpoints: Model['ServerSpokeOrigins'] | undefined;
      try { endpoints = active.origins(input.subject.name, installer.provenance ? ingress!.workspaceDomain : row.target.workspaceDomain); } catch { /* DNS name cannot be placed here. */ }
      if (!endpoints || Object.values(jobs).some(job => job.state !== 'cancelled' && job.intent.reviewed.origins.site === endpoints!.site)) {
        candidates.push({ ...candidate, state: 'excluded', blocker: { code: 'provider_state_uncertain', message: 'This runner cannot use the reviewed workspace address.' } });
      } else if (installer.provenance && (!sharedFleet || !fleetSupportsWorkspace(sharedFleet, runnerId) ||
          !sharedFleet.observations[runnerId]?.peer)) {
        candidates.push({ ...candidate, state: 'excluded', blocker: { code: 'verification_required', message: 'Update this runner and verify its private peer listener.' } });
      } else if (!(managed.sharedFleet?.id === fabricId ? shared?.state === 'ready' : binding?.ready) || !capacity || !placementCapacityIsCurrent(capacity, now)) {
        candidates.push({ ...candidate, state: 'excluded', blocker: { code: 'service_unreachable', message: 'Wait for a fresh runner heartbeat and verified TLS.' } });
      } else if (input.resources.cpuMillis > capacity.cpuCores * 1000 || input.resources.memoryBytes > capacity.memoryBytes ||
          input.resources.storageBytes > capacity.storageBytes) {
        candidates.push({ ...candidate, state: 'excluded', blocker: { code: 'provider_unavailable', message: 'The required reservation exceeds this server’s capacity.' } });
      } else {
        candidates.push({ ...candidate, state: 'eligible' });
        origins[runnerId] = endpoints;
      }
    }
    if (candidates.length > 100) return { status: 422, reason: 'Choose a fabric with at most 100 approved runners.' } as const;
    const id = randomUUID();
    const details: Plan['serverFabricPlacement'] = { fabricId, fabricRevision: fabric.revision, subject: input.subject,
      policy: 'first_eligible', resources: input.resources, integrationDigest: active.digest, serviceNames, candidates,
      servicePlanDigest: runnerDocumentDigest([installer, input.subject, serviceNames, origins, input.resources]) };
    const data: Omit<Plan, 'digest'> = { id, scope: { installationId: hubId, teamId, spokeId: randomUUID(), environment: 'production' },
      action: 'place_new_server_workload', approval: 'human_step_up', expiresAt: stamp(now + 900_000),
      blockers: candidates.some(row => row.state === 'eligible') ? [] : [{ code: 'service_unreachable', message: 'Approve a runner in this fabric and wait for its verified heartbeat.' }],
      changes: ['Launch ' + input.subject.name + ' on the first eligible runner in ' + fabric.settings.name + '.'],
      proposed: installer.pin, serverFabricPlacement: details, review: { rel: 'review', href: site + '/dashboard/changes/' + id } };
    const plan: Plan = { ...data, digest: runnerDocumentDigest([data, installer, origins, active.revision]) };
    const document: WorkspaceFabricReview = { kind: 'server-fabric-workspace', plan, createdAt: stamp(now), revision: active.revision, installer, origins };
    const stored = await context.store.reserveWorkspaceReview({ id, teamId, actorId: personId, requestKey,
      digest: plan.digest, expiresAt: plan.expiresAt, intentDigest, document });
    return stored ? { status: 201, body: (stored.document as WorkspaceFabricReview).plan } as const : { status: 409 } as const;
  }

  function operation(review: WorkspaceFabricReview, row: Parameters<typeof projectFabricPlacement>[0],
    details?: Model['ServerSpokePlanDetails']): Model['Operation'] {
    const { plan } = review;
    const progress = projectFabricPlacement(row, clock());
    const state = { offering: 'queued', reserved: 'queued', started: 'applying', reconciling: 'uncertain', verified: 'succeeded', blocked: 'waiting' } as const;
    return { id: plan.id, planId: plan.id, scope: plan.scope, action: plan.action, state: state[progress.state], createdAt: review.createdAt,
      serverFabricPlacement: progress, blockers: progress.state === 'blocked' ? [{ code: 'service_unreachable', message: 'No reviewed candidate can take this placement.' }] : [],
      ...(details ? { serverSpoke: details } : {}),
      ...(progress.state === 'verified' ? { observed: plan.proposed } : {}),
      evidence: progress.state === 'verified' ? [{ source: 'provider', freshness: 'current', result: 'verified', reference: 'Site, API, identity and registry' }] : [],
      link: { rel: 'operation', href: site + '/dashboard/operations/' + plan.id } };
  }

  function reply(body: Model['Operation']) {
    return { status: 202, body, location: body.link.href } as const;
  }

  async function canApprove(review: WorkspaceFabricReview, operator: Operator) {
    if (review.plan.scope.installationId !== hubId || await owner(review.plan.scope.teamId!, operator.person.id) !== 200) return missing;
    if (operator.claims.clientId !== 'platfolio-web' || !bootstrapDisclosureExpiry(operator.claims.authenticatedAt, clock())) {
      return { status: 403, code: 'verification_required', reason: 'Confirm your sign-in before approving Server placement.' } as const;
    }
    const plan = review.plan.serverFabricPlacement;
    const teamId = review.plan.scope.teamId!;
    const [active, current, latest] = await Promise.all([adapter(teamId), selectInstaller(teamId, operator.person.id, plan.subject), ledger.read(teamId)]);
    const fleet = latest.managed.sharedFleet;
    const ingress = fleet && projectWorkspaceIngress(fleet, latest.managed, clock(), false);
    if (current?.provenance && (ingress?.state !== 'ready' || Object.values(review.origins).some(origin =>
      !new URL(origin.site).hostname.endsWith('.' + ingress.workspaceDomain)))) return stale;
    if (!current || runnerDocumentDigest(current) !== runnerDocumentDigest(review.installer) || active?.digest !== plan.integrationDigest ||
        active.revision !== review.revision || runnerFabric(latest.managed, plan.fabricId)?.revision !== plan.fabricRevision ||
        review.plan.blockers.length || Date.parse(review.plan.expiresAt) <= clock()) return stale;
  }

  return {
    route: bindProtectedOperation(contract, context, 'planServerFabricPlacement', ({ operator, path, body, headers }) => {
      if (operator.claims.clientId !== 'platfolio-web' && !operator.claims.scope.includes('server-runners:plan')) return Promise.resolve({ status: 403 });
      return preview(String(path.teamId), operator.person.id, String(path.fabricId), body as Model['ServerFabricPlacementInput'], headers.get('Idempotency-Key')!);
    }),
    tool: bindRecordTool(contract, 'planServerFabricPlacement', (args, actor) =>
      preview(String(args.teamId), actor, String(args.fabricId), args.input as Model['ServerFabricPlacementInput'], String(args.requestKey)), 'preview'),
    canApprove,
    async apply(review: WorkspaceFabricReview, approvalId: string, operator: Operator) {
      const { plan } = review;
      const teamId = plan.scope.teamId!;
      if (operator.claims.clientId !== 'platfolio-web' || await owner(teamId, operator.person.id) !== 200) return missing;
      const saved = await ledger.read(teamId);
      const existing = saved.managed.sharedFleet?.placements[plan.id] ?? saved.managed.placements[plan.id];
      if (existing) return reply(operation(review, existing, saved.jobs[existing.attempt?.assignment.placementId ?? '']?.intent.reviewed));
      const blocked = await canApprove(review, operator);
      if (blocked) return blocked;
      const body = await ledger.change(teamId, operator.person.id, ({ managed, jobs }, now) => {
        const details = plan.serverFabricPlacement;
        if (runnerFabric(managed, details.fabricId)?.revision !== details.fabricRevision) return;
        const fleet = managed.sharedFleet?.id === details.fabricId ? managed.sharedFleet : undefined;
        const placements = fleet?.placements ?? managed.placements;
        if (Object.values(placements).some(row => !row.cancelled && row.operationId !== plan.id &&
            row.review.fabricId === details.fabricId && row.review.subject.kind === 'workspace' && details.subject.kind === 'workspace' &&
            row.review.subject.name === details.subject.name)) return;
        const reserved = new Set(Object.values(jobs).filter(job => job.state !== 'cancelled').map(job => job.intent.reviewed.origins.site));
        if (Object.values(review.origins).some(origins => reserved.has(origins.site))) return;
        const scope = { installationId: hubId, installationRole: 'hub', teamId } as const;
        const workspace = { spokeId: plan.scope.spokeId!, approvalId,
          adapterRevision: review.revision, installer: review.installer, origins: review.origins };
        if (fleet) {
          const queued = submitFleetOffer(fleet, scope, { delegationId: fleet.id, operationId: plan.id, workloadId: workspace.spokeId,
            planDigest: plan.digest, servicePlanDigest: details.servicePlanDigest, requirements: details.resources,
            desiredPin: plan.proposed }, details, now, undefined, workspace);
          if (!('body' in queued)) return;
        } else if (!openFabricPlacement(placements, plan.id, { scope, planDigest: plan.digest, pin: plan.proposed, review: details, workspace }, now)) return;
        return operation(review, placements[plan.id]!);
      });
      return body ? reply(body) : stale;
    },
    async observe(review: WorkspaceFabricReview, actor: string) {
      const team = review.plan.scope.teamId!;
      if (review.plan.scope.installationId !== hubId || await owner(team, actor) !== 200) return;
      const saved = await ledger.read(team);
      const row = saved.managed.sharedFleet?.placements[review.plan.id] ?? saved.managed.placements[review.plan.id];
      if (row) return reply(operation(review, row, saved.jobs[row.attempt?.assignment.placementId ?? '']?.intent.reviewed));
    },
  };
}
