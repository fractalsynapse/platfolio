import { digestOnlySpokePin } from '@platfolio/workspaces/spoke-pin';
import { randomUUID } from 'node:crypto';
import { validateAgainst } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import type { BootConfig } from '@platfolio/control-plane';
import { workspacePackages } from '@platfolio/workspaces/spoke-packages';
import { cancelRunnerJob, queueRunnerJob, runnerJobState, runnerWorkspace, type RunnerWork } from '../../../integrations/server/src/fleet/server-runner-jobs.ts';
import { queueFleetWorkspaceSuccessor, workspaceFabricRunner } from '../../../integrations/server/src/fleet/server-fabric-workspace.ts';
import { missing, presentRunner, stamp, type serverRunnerState } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import { runnerDocumentDigest, type RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { projectWorkspaceIngress } from '../../../integrations/server/src/fleet/workspace-ingress.ts';
import type { StagingDeliveryTarget } from '../../../packages/integration-marketplace/src/staging-candidate.ts';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { bindRecordTool } from './record-tool.ts';
import { parseInstallerInventory } from '../../../packages/workspaces/src/spoke-installer-inventory.ts';
import type { Operator } from './operator.ts';

export function activeServerAdapter(runtime: ReturnType<typeof runtimeIntegrations>) {
  return (teamId: string) => runtime.use({ kind: 'team', teamId }, '@platfolio/server', 'api', 'installation', async (binding, pin) => {
    const selected = binding as { workspaceOrigins?: (name: string, suffix: string) => Model['ServerSpokeOrigins'] };
    if (typeof selected.workspaceOrigins !== 'function') return;
    return { digest: pin.bundleDigest, revision: pin.changeId, origins: selected.workspaceOrigins };
  }).catch(() => undefined);
}

type Installer = Omit<Model['ServerSpokeInstaller'], 'pin'>;
export type ServerSpokeReview = { kind: 'server-spoke'; plan: Model['ServerSpokePlan']; actorId: string; adapterRevision: string };

export function runnerInstallers(contract: ProductContract, text: string | undefined) {
  const result = new Map<string, Installer>();
  for (const entry of parseInstallerInventory(text)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('Server installer inventory contains an invalid release');
    const { packageReleaseId, artifact, installerDigest, profileDigest, provenance } = entry as Installer;
    const pin = { kind: 'release', digest: installerDigest, releaseId: packageReleaseId, recipeDigest: installerDigest };
    if (result.has(packageReleaseId) || !validateAgainst(contract.api, { $ref: '#/components/schemas/ServerSpokeInstaller' }, { ...entry, pin }).ok) {
      throw new Error('Server installer inventory contains an invalid or duplicate release');
    }
    result.set(packageReleaseId, { packageReleaseId, artifact, installerDigest, profileDigest, ...(provenance ? { provenance } : {}) });
  }
  return result;
}

export function bindServerSpokeReviews(contract: ProductContract, context: KernelContext, config: BootConfig,
  state: ReturnType<typeof serverRunnerState>, hubId: string, site: string, adapter: ReturnType<typeof activeServerAdapter>,
  installers: ReadonlyMap<string, Installer>, clock = Date.now) {
  const packages = workspacePackages(context.store, config.installation?.configuration, config.build);
  const owner = async (team: string, person: string) => {
    const membership = await context.store.getTeamMember(team, person);
    return !membership.ok ? 404 : membership.value.role === 'owner' ? 200 : 403;
  };
  const unavailable = { status: 409, reason: 'Choose an approved online Server runner and an admitted installer.' } as const;
  const interactive = (operator: Operator) => operator.claims.clientId === 'platfolio-web';

  async function preview(personId: string, teamId: string, input: Model['ServerSpokePlanInput'], key: string) {
    const access = await owner(teamId, personId);
    if (access !== 200) return { status: access } as const;
    const requestKey = runnerDocumentDigest(['server-spoke', key]);
    const intent = runnerDocumentDigest([teamId, input]);
    const existing = await context.store.findWorkspaceReviewByRequest(teamId, personId, requestKey);
    if (existing) {
      const saved = existing.document as ServerSpokeReview;
      return existing.teamId === teamId && existing.intentDigest === intent && saved.kind === 'server-spoke'
        ? { status: 201 as const, body: saved.plan, location: saved.plan.review!.href } : { status: 409 as const };
    }
    const options = await adapter(teamId);
    if (!options) return { status: 409, reason: 'Enable a reviewed Server release with hub installation support.' } as const;
    const configured = installers.get(input.packageReleaseId);
    const ledger = await state.read(teamId);
    const retained = input.action === 'rollback' && !input.packageReleaseId.startsWith('spoke-custom-')
      ? Object.values(ledger.jobs).find(work => work.state === 'succeeded' && work.intent.spokeId === input.spokeId &&
        work.intent.reviewed.installer.packageReleaseId === input.packageReleaseId)?.intent.reviewed.installer.pin : undefined;
    const selected = await packages.get({ teamId, personId }, input.packageReleaseId) ??
      (retained ? { release: { id: input.packageReleaseId, version: retained.sourceTag ?? 'Retained release', pin: retained } } : undefined);
    if (!configured || !selected || selected.release.buildEvidence?.digest !== input.packageEvidenceDigest ||
        selected.release.buildEvidence && selected.release.buildEvidence.profileDigest !== configured.profileDigest) {
      return { status: 409, reason: 'Select a Server installer admitted for this team and release.' } as const;
    }
    if (input.action === 'launch' && configured.provenance) {
      return { status: 422, reason: 'Review automatic fleet placement for this attested workspace release.' } as const;
    }
    const prior = input.action === 'launch' ? undefined : runnerWorkspace(ledger, input.spokeId);
    const runnerId = input.action === 'launch' ? input.runnerId : prior?.intent.runnerId;
    const managed = runnerId && input.action !== 'launch' && ledger.managed.runners[runnerId];
    const runner = runnerId && (ledger.runners[runnerId]?.runner ?? (managed ? workspaceFabricRunner(managed, clock()) : undefined));
    if (!runner) return missing;
    if (presentRunner(runner, clock()).state !== 'ready') return unavailable;
    if (input.action === 'launch' ? runner.bindingRevision !== input.expectedBindingRevision :
        !prior || runner.bindingRevision !== prior.intent.reviewed.bindingRevision ||
        prior.intent.reviewed.installer.packageReleaseId !== input.expectedReleaseId || input.packageReleaseId === input.expectedReleaseId) return unavailable;
    const recovery = input.action === 'rollback' && prior?.report?.recoveryPoint;
    if (input.action === 'rollback' && (!recovery || recovery.id !== input.recoveryPointId || recovery.sourceReleaseId !== input.packageReleaseId)) {
      return { status: 422, reason: 'This placement has no verified recovery point for the selected release.' } as const;
    }
    let origins = prior?.intent.reviewed.origins;
    if (input.action === 'launch') {
      try { origins = options.origins(input.name, runner.host.workspaceDomain); } catch {
        return { status: 422, reason: 'Use a shorter DNS-compatible workspace name.' } as const;
      }
    }
    if (!origins) return unavailable;
    if (input.action === 'launch' && Object.values(ledger.jobs).some(job => job.state !== 'cancelled' && job.intent.reviewed.origins.site === origins.site)) {
      return { status: 409, reason: 'This address is already reserved for a Server workspace.' } as const;
    }
    const id = randomUUID();
    const details: Model['ServerSpokePlanDetails'] = {
      action: input.action, bindingRevision: runner.bindingRevision, origins, integrationDigest: options.digest,
      placement: prior?.intent.reviewed.placement ?? { provider: 'server', runnerId: runner.id, placementId: randomUUID(), firstSignIn: 'local_owner_setup' },
      installer: { ...configured, pin: digestOnlySpokePin(selected.release.pin) }, ...(recovery ? { recoveryPoint: recovery } : {}),
    };
    const link = { rel: 'review', href: site + '/dashboard/changes/' + id };
    const data = { id, scope: { installationId: hubId, teamId, spokeId: prior?.intent.spokeId ?? randomUUID(), environment: 'production' },
      approval: 'human' as const, action: input.action + '_private_workspace',
      expiresAt: stamp(clock() + 15 * 60_000), blockers: [],
      changes: [input.action === 'launch' ? 'Create private workspace services and volumes on ' + runner.host.hostname :
        'Apply the reviewed release on ' + runner.host.hostname + ' using the original workspace placement.'],
      proposed: details.installer.pin, ...(prior ? { expected: prior.intent.reviewed.installer.pin } : {}),
      ...(selected.release.buildEvidence ? { spokePackage: selected.release.buildEvidence } : {}), review: link, serverSpoke: details };
    const plan: Model['ServerSpokePlan'] = { ...data, digest: runnerDocumentDigest([data, options.revision]) };
    const document: ServerSpokeReview = { kind: 'server-spoke', plan, actorId: personId, adapterRevision: options.revision };
    const saved = await context.store.reserveWorkspaceReview({ id, teamId, actorId: personId, digest: plan.digest,
      expiresAt: plan.expiresAt, requestKey, intentDigest: intent, document });
    if (!saved) return { status: 409 } as const;
    const recorded = (saved.document as ServerSpokeReview).plan;
    return { status: 201 as const, body: recorded, location: recorded.review!.href };
  }

  async function canApprove(review: ServerSpokeReview, operator: Operator) {
    const { plan } = review;
    const team = plan.scope.teamId!;
    if (plan.scope.installationId !== hubId || await owner(team, operator.person.id) !== 200) return missing;
    if (!interactive(operator)) return { status: 403 as const, reason: 'Open this action in the Platfolio workspace.' };
    const rows = await state.read(team);
    const runnerId = plan.serverSpoke.placement.runnerId;
    const managed = plan.serverSpoke.action !== 'launch' && rows.managed.runners[runnerId];
    const selected = rows.runners[runnerId]?.runner ?? (managed ? workspaceFabricRunner(managed, clock()) : undefined);
    const active = await adapter(team);
    const installer = installers.get(plan.serverSpoke.installer.packageReleaseId);
    const pkg = await packages.get({ teamId: team, personId: operator.person.id }, plan.serverSpoke.installer.packageReleaseId);
    const retained = plan.serverSpoke.action === 'rollback' && !plan.serverSpoke.installer.packageReleaseId.startsWith('spoke-custom-')
      ? Object.values(rows.jobs).find(work => work.state === 'succeeded' && work.intent.spokeId === plan.scope.spokeId &&
        work.intent.reviewed.installer.packageReleaseId === plan.serverSpoke.installer.packageReleaseId)?.intent.reviewed.installer.pin : undefined;
    if (!selected || presentRunner(selected, clock()).state !== 'ready' || selected.bindingRevision !== plan.serverSpoke.bindingRevision ||
        active?.digest !== plan.serverSpoke.integrationDigest || active.revision !== review.adapterRevision || installer?.installerDigest !== plan.serverSpoke.installer.installerDigest ||
        installer.profileDigest !== plan.serverSpoke.installer.profileDigest || installer.artifact !== plan.serverSpoke.installer.artifact ||
        (pkg?.release.pin ?? retained)?.digest !== plan.serverSpoke.installer.pin.digest) return unavailable;
    if (plan.expected) {
      const prior = runnerWorkspace(rows, plan.scope.spokeId!);
      if (prior?.intent.reviewed.installer.pin.digest !== plan.expected.digest ||
          plan.serverSpoke.recoveryPoint && plan.serverSpoke.recoveryPoint.evidenceDigest !== prior.report?.recoveryPoint?.evidenceDigest) {
        return unavailable;
      }
    }
  }

  function operation(work: RunnerWork): Model['Operation'] {
    const current = runnerJobState(work, clock());
    return { id: work.intent.id, action: work.intent.reviewed.action + '_private_workspace', planId: work.intent.id,
      scope: { installationId: hubId, teamId: work.intent.scope.teamId, spokeId: work.intent.spokeId, environment: 'production' },
      state: current, createdAt: stamp(work.createdAt), updatedAt: stamp(work.updatedAt),
      serverSpoke: work.intent.reviewed, cancellable: !work.everStarted && current === 'queued', retryable: current === 'uncertain',
      ...(work.intent.expected ? { before: work.intent.expected } : {}),
      ...(current === 'succeeded' ? { observed: work.intent.reviewed.installer.pin } : {}),
      evidence: current === 'succeeded' ? [{ source: 'provider', freshness: 'current', reference: 'Site, API, identity and registry', result: 'verified' }] : [],
      blockers: current === 'uncertain' ? [{ code: 'provider_state_uncertain', message: 'Wait for the original Server runner to reconnect and verify the local placement.' }] : [],
      link: { rel: 'operation', href: site + '/dashboard/operations/' + work.intent.id } };
  }

  const operationReply = (work: RunnerWork) => {
    const body = operation(work);
    return { status: 202 as const, body, location: body.link.href };
  };

  function rehearsalPlacement(rows: Awaited<ReturnType<typeof state.read>>, target: StagingDeliveryTarget, now: number) {
    const fleet = rows.managed.sharedFleet;
    const prior = runnerWorkspace(rows, target.spokeId);
    const workload = fleet?.workloads[target.spokeId];
    const reservation = workload && fleet?.placements[workload.operationId];
    if (!fleet || fleet.id !== target.fleetId || fleet.owner.installationRole !== 'hub' ||
        fleet.owner.installationId !== hubId || fleet.owner.teamId !== target.teamId ||
        !prior?.intent.reviewed.installer.provenance || prior.intent.reviewed.origins.site !== target.workspaceSite ||
        !reservation?.verified || reservation.attempt?.assignment.placementId !== prior.intent.reviewed.placement.placementId ||
        projectWorkspaceIngress(fleet, rows.managed, now, true)?.state !== 'ready') return;
    const { runnerId, reviewed } = prior.intent;
    const managed = rows.managed.runners[runnerId];
    const runner = managed && workspaceFabricRunner(managed, now);
    if (!runner || runner.bindingRevision !== reviewed.bindingRevision) return;
    return { prior, runner, digest: runnerDocumentDigest([prior.intent.id, reviewed.placement, runner.bindingRevision,
      reviewed.installer.pin, reviewed.origins]) };
  }

  return {
    stagingWorkspace: {
      async ready(target: StagingDeliveryTarget) {
        return Boolean(rehearsalPlacement(await state.read(target.teamId), target, clock()));
      },
      async select(target: StagingDeliveryTarget, commit: string) {
        const placement = rehearsalPlacement(await state.read(target.teamId), target, clock());
        const standard = packages.standard;
        const installer = standard && installers.get(standard.id);
        if (!placement || !standard || config.build.commit !== commit || standard.pin.sourceCommit !== commit ||
            !installer?.provenance || !standard.pin.images?.length) return;
        const selected = { ...installer, pin: digestOnlySpokePin(standard.pin) };
        const { prior } = placement;
        const verified = runnerDocumentDigest(prior.intent.reviewed.installer) === runnerDocumentDigest(selected);
        return { predecessor: placement.digest, installer: selected, placementId: prior.intent.reviewed.placement.placementId,
          ...(verified ? { verifiedOperationId: prior.intent.id } : {}) };
      },
      async enqueue(target: StagingDeliveryTarget, operationId: string, activationId: string,
        selected: { predecessor: string; installer: Model['ServerSpokeInstaller'] }, fence: () => Promise<boolean>) {
        const active = await adapter(target.teamId);
        if (active?.revision !== activationId || !await fence()) return;
        return state.change(target.teamId, undefined, (rows, now) => {
          const existing = rows.jobs[operationId];
          if (existing) return operationReply(existing);
          const placement = rehearsalPlacement(rows, target, now);
          if (!placement || placement.digest !== selected.predecessor) return;
          const { prior, runner } = placement;
          const { recoveryPoint: _previousRecovery, ...details } = prior.intent.reviewed;
          const reviewed = { ...details, action: 'update' as const, integrationDigest: active.digest,
            installer: selected.installer };
          const work = queueFleetWorkspaceSuccessor(rows, { id: operationId, operationId,
            scope: { hubId, teamId: target.teamId }, spokeId: target.spokeId, runnerId: runner.id,
            planDigest: runnerDocumentDigest([operationId, target, selected, activationId]), approvalId: operationId,
            reviewed, expected: prior.intent.reviewed.installer.pin }, active.revision, now, runner);
          return work && operationReply(work);
        });
      },
      async observe(target: StagingDeliveryTarget, operationId: string) {
        const rows = await state.read(target.teamId);
        const work = rows.jobs[operationId];
        if (work?.intent.spokeId === target.spokeId && work.intent.reviewed.origins.site === target.workspaceSite) {
          return operationReply(work);
        }
      },
    },
    route: bindProtectedOperation(contract, context, 'planServerSpokeChange', ({ operator, path, headers, body }) => {
      if (operator.claims.clientId !== 'platfolio-web' && !operator.claims.scope.includes('spokes:plan')) {
        return Promise.resolve({ status: 403 });
      }
      return preview(operator.person.id, String(path.teamId), body as Model['ServerSpokePlanInput'], headers.get('Idempotency-Key')!);
    }),
    tool: bindRecordTool(contract, 'planServerSpokeChange', (args, person) =>
      preview(person, String(args.teamId), args.input as Model['ServerSpokePlanInput'], String(args.requestKey)), 'preview'),
    canApprove,
    async apply(review: ServerSpokeReview, approval: string, operator: Operator) {
      const { plan } = review;
      const teamId = plan.scope.teamId!;
      if (operator.claims.clientId !== 'platfolio-web' || await owner(teamId, operator.person.id) !== 200) return missing;
      const existing = (await state.read(teamId)).jobs[plan.id];
      if (existing) return operationReply(existing);
      const blocker = await canApprove(review, operator);
      if (blocker) return blocker;
      if (Date.parse(plan.expiresAt) <= clock()) return { status: 409 as const, reason: 'Review the expired Server plan again.' };
      const work = await state.change(teamId, operator.person.id, (rows, now) => {
        const current = runnerWorkspace(rows, plan.scope.spokeId!);
        if (plan.expected && current?.intent.reviewed.installer.pin.digest !== plan.expected.digest) return;
        const runnerId = plan.serverSpoke.placement.runnerId;
        const managed = plan.serverSpoke.action !== 'launch' && rows.managed.runners[runnerId];
        const target = rows.runners[runnerId]?.runner ?? (managed ? workspaceFabricRunner(managed, now) : undefined);
        const intent = { id: plan.id, operationId: plan.id, scope: { hubId, teamId }, spokeId: plan.scope.spokeId!, runnerId,
          planDigest: plan.digest, approvalId: approval, reviewed: plan.serverSpoke, ...(plan.expected ? { expected: plan.expected } : {}) };
        return rows.managed.sharedFleet?.workloads[intent.spokeId]
          ? queueFleetWorkspaceSuccessor(rows, intent, review.adapterRevision, now, target)
          : queueRunnerJob(rows, intent, review.adapterRevision, now, target);
      });
      return work ? operationReply(work) : unavailable;
    },
    async observe(review: ServerSpokeReview, person: string) {
      if (review.plan.scope.installationId !== hubId || await owner(review.plan.scope.teamId!, person) !== 200) return;
      const work = (await state.read(review.plan.scope.teamId!)).jobs[review.plan.id];
      if (work) return operationReply(work);
    },
    async cancel(review: ServerSpokeReview, operator: Operator) {
      if (operator.claims.clientId !== 'platfolio-web' || review.plan.scope.installationId !== hubId) return { status: 403 as const };
      return await state.change(review.plan.scope.teamId!, operator.person.id, (rows, now) => {
        const work = rows.jobs[review.plan.id];
        return !work ? missing : cancelRunnerJob(work, now) ? operationReply(work) : { status: 409 as const };
      }) ?? missing;
    },
    async retry(review: ServerSpokeReview, operator: Operator) {
      if (operator.claims.clientId !== 'platfolio-web' || review.plan.scope.installationId !== hubId) return { status: 403 as const };
      const work = await this.observe(review, operator.person.id);
      if (!work) return missing;
      return work.body.state === 'uncertain' ? work : { status: 409 as const, reason: 'The Server job is not awaiting reconciliation.' };
    },
  };
}
