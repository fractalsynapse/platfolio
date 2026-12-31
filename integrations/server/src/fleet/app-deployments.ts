import type { HostingTarget } from '../../../../packages/contracts/src/customer-hosting-commands.ts';
import type { InfraPlan, StateSnapshot } from '../../../../packages/contracts/src/infra.ts';
import { runnerDocumentDigest, type RunnerSchemas as Model } from './server-runner-wire.ts';
import { fleetAppHostname, fleetAppRecipe } from './app-recipe.ts';
import { projectFabricPlacement } from './server-fabric-placement.ts';
import { projectFleetServer, submitFleetOffer, type SharedServerFleetJournal } from './shared-server-fleet.ts';
import type { ManagedServerRunners } from './managed-server-runners.ts';

type Placement = Model['ServerFabricPlacementPlan'];
type AppPlan = Pick<Model['Plan'], 'id' | 'digest' | 'proposed' | 'serverFabricPlacement'>;
type Recipe = Model['SharedServerFleetAppRecipe'];
type Scope = Model['ServerRunnerIssuerScope'];

export const fleetAppWorkloadId = (recipe: Recipe) =>
  'app-' + runnerDocumentDigest([recipe.scope, recipe.appId, recipe.environment]).slice(7, 39);
export const fleetRecipeFor = (scope: Scope, plan: InfraPlan) => fleetAppRecipe(scope, 'release-' + runnerDocumentDigest(plan.planHash).slice(7, 39), plan);

function desired(fleet: SharedServerFleetJournal) {
  return fleet.desiredRolloutId ? fleet.rollouts[fleet.desiredRolloutId]?.desired.release : undefined;
}

function servingPlacement(fleet: SharedServerFleetJournal, recipe: Recipe) {
  const workload = fleet.workloads[fleetAppWorkloadId(recipe)];
  const latest = workload && fleet.placements[workload.operationId];
  return latest?.verified ? latest : latest?.predecessor && fleet.placements[latest.predecessor.operationId];
}

export function reviewFleetApp(fleet: SharedServerFleetJournal, managed: ManagedServerRunners, target: HostingTarget,
  plan: InfraPlan, bundleDigest: string, revision: number, now: number) {
  const recipe = fleetRecipeFor(fleet.owner, plan);
  const release = desired(fleet);
  if (!recipe || !release || target.workspaceId !== fleet.id || target.id !== recipe.appId ||
      target.teamId !== fleet.owner.teamId || release.bundleDigest !== bundleDigest) return;
  const fleetRelease = fleet.desiredRolloutId && fleet.rollouts[fleet.desiredRolloutId]?.desired;
  if (recipe.managedPostgres && !(fleetRelease && fleetRelease.managedPostgres)) {
    return { blocker: { code: 'unsupported_capability',
      message: 'Update the Server fleet to a release that supports managed PostgreSQL.' } } as const;
  }
  const serving = servingPlacement(fleet, recipe);
  const holder = serving?.attempt?.assignment;
  const servers = Object.keys(managed.runners).flatMap(id => projectFleetServer(fleet, managed, id, now) ?? []);
  const eligible = servers.filter(row => row.state === 'ready' && (!holder || row.id === holder.runnerId && row.bindingRevision === holder.bindingRevision));
  const domains = new Set(eligible.map(row => managed.runners[row.id]?.target.workspaceDomain));
  const exposed = recipe.services.find(service => service.privatePort);
  const domain = domains.size === 1 ? [...domains][0] : undefined;
  if (exposed && (!domain || !exposed.privatePort || exposed.privatePort < 1024)) return;
  return reviewFleetAppCandidates(recipe, { fleetId: fleet.id, fleetRevision: fleet.revision, desiredRelease: release,
    candidates: eligible.slice(0, 100).map(row => ({ runnerId: row.id, bindingRevision: row.bindingRevision, state: 'eligible' })),
  }, revision, domain);
}

export function reviewFleetAppCandidates(recipe: Recipe, capacity: Pick<Model['DelegatedServerFleetCapacity'],
  'fleetId' | 'fleetRevision' | 'candidates' | 'desiredRelease'>, revision: number, domain?: string,
  consumer?: { bundleDigest: string; profile: Model['ServerFleetAppExecutionProfile'] }) {
  const { fleetId, fleetRevision, desiredRelease, candidates } = capacity;
  if (!candidates.some(row => row.state === 'eligible')) return;
  const servicePlanDigest = runnerDocumentDigest(recipe);
  const exposed = recipe.services.find(service => service.privatePort);
  const resources = {
    cpuMillis: recipe.services.reduce((total, service) => total + service.cpuMillis, 0),
    memoryBytes: recipe.services.reduce((total, service) => total + service.memoryBytes, 0),
    storageBytes: (recipe.managedPostgres ? 4 : 2) * 1024 ** 3,
  };
  const placement: Placement = { fabricId: fleetId, fabricRevision: fleetRevision, subject: {
    kind: 'app_environment', appId: recipe.appId, environment: recipe.environment, releaseId: recipe.releaseId,
  }, policy: 'first_eligible', resources, servicePlanDigest, integrationDigest: desiredRelease.bundleDigest,
  candidates, serviceNames: recipe.services.map(service => service.name),
  ...(consumer ? { consumerIntegrationDigest: consumer.bundleDigest, appExecutionProfile: consumer.profile } : {}) };
  return { placement, evidence: { server: { targetId: fleetId, project: fleetAppWorkloadId(recipe), vaultRevision: revision + ':0',
    planDigest: servicePlanDigest, bundleDigest: desiredRelease.bundleDigest,
    ...(exposed && domain && exposed.privatePort ? { ingress: { service: exposed.name, port: exposed.privatePort,
      hostname: fleetAppHostname(recipe.scope, recipe.appId, recipe.environment, domain) } } : {}) } } };
}

export function reviewFleetRemovalPlacement(previous: Placement, capacity: Pick<Model['DelegatedServerFleetCapacity'],
  'fleetId' | 'fleetRevision' | 'candidates' | 'desiredRelease' | 'appRemoval'>,
  runner: { runnerId?: string; bindingRevision?: number }, bundleDigest: string): Placement | undefined {
  if (!capacity.appRemoval || capacity.fleetId !== previous.fabricId || previous.subject.kind !== 'app_environment') return;
  const revision = runner.bindingRevision ?? previous.candidates.find(row => row.runnerId === runner.runnerId)?.bindingRevision;
  const candidate = capacity.candidates.find(row => row.runnerId === runner.runnerId &&
    row.state === 'eligible' && row.bindingRevision === revision);
  if (!candidate) return;
  const { appExecutionProfile: _profile, ...exact } = previous;
  return { ...exact, fabricRevision: capacity.fleetRevision, candidates: [candidate],
    integrationDigest: capacity.desiredRelease.bundleDigest, consumerIntegrationDigest: bundleDigest };
}

export function reviewLocalFleetRemoval(fleet: SharedServerFleetJournal, managed: ManagedServerRunners,
  previousId: string, previous: Placement, bundleDigest: string, now: number) {
  const recorded = fleet.placements[previousId];
  const assignment = recorded?.attempt?.assignment;
  const desired = fleet.desiredRolloutId && fleet.rollouts[fleet.desiredRolloutId]?.desired;
  if (!recorded?.verified || recorded.released || !assignment || !desired || fleet.observations[assignment.runnerId]?.appRemoval !== true ||
      runnerDocumentDigest(recorded.review) !== runnerDocumentDigest(previous) ||
      !Object.values(fleet.workloads).some(workload => workload.operationId === previousId)) return;
  const runner = projectFleetServer(fleet, managed, assignment.runnerId, now);
  return reviewFleetRemovalPlacement(previous, { fleetId: fleet.id, fleetRevision: fleet.revision,
    desiredRelease: desired.release, appRemoval: true, candidates: runner?.state === 'ready'
      ? [{ runnerId: runner.id, bindingRevision: runner.bindingRevision, state: 'eligible' }] : [],
  }, assignment, bundleDigest);
}

export function canRollbackFleetApp(fleet: SharedServerFleetJournal, plan: AppPlan) {
  const details = plan.serverFabricPlacement;
  return Boolean(details && plan.proposed && Object.values(fleet.placements).some(row =>
    row.verified && row.review.servicePlanDigest === details.servicePlanDigest &&
    runnerDocumentDigest(row.pin) === runnerDocumentDigest(plan.proposed)));
}

export function queueFleetApp(fleet: SharedServerFleetJournal, target: HostingTarget, infra: InfraPlan, plan: AppPlan,
  api: string, rollback: boolean, now: number, removing = false) {
  const recipe = fleetRecipeFor(fleet.owner, infra);
  const placement = plan.serverFabricPlacement;
  const evidence = target.appIntegrations?.server;
  if (!recipe || !placement || !plan.proposed || !evidence || target.serverOperation?.id !== plan.id ||
      placement.fabricId !== target.workspaceId || evidence.targetId !== fleet.id || evidence.planDigest !== placement.servicePlanDigest) return;
  if (fleet.placements[plan.id]) return;
  const serving = servingPlacement(fleet, recipe);
  const prior = serving?.attempt?.assignment;
  if (prior && target.serverOperation.previous !== serving?.review.servicePlanDigest ||
      !prior && (target.serverOperation.previous || removing)) return;
  const result = submitFleetOffer(fleet, fleet.owner, { delegationId: fleet.id, workloadId: fleetAppWorkloadId(recipe),
    operationId: plan.id, desiredPin: plan.proposed, planDigest: plan.digest, requirements: placement.resources,
    servicePlanDigest: placement.servicePlanDigest, ...(prior ? { successor: { placementId: prior.placementId,
      predecessorPlanDigest: serving!.planDigest, action: removing ? 'remove' : rollback ? 'rollback' : 'update' } } : {}),
  }, placement, now, removing ? undefined : { recipe, plan: { href: api, rel: 'execution-recipe' },
    scopedInputRefs: recipe.inputs.map(input => input.ref) });
  return 'body' in result;
}

export async function observeFleetApp(fleet: SharedServerFleetJournal, managed: ManagedServerRunners, target: HostingTarget,
  infra: InfraPlan, operationId: string | undefined, now: number, probe: (origin: string, healthPath: string) => Promise<boolean>) {
  const recipe = fleetRecipeFor(fleet.owner, infra);
  if (!recipe || target.workspaceId !== fleet.id) return;
  const row = operationId ? fleet.placements[operationId] : servingPlacement(fleet, recipe);
  if (!row || row.review.subject.kind !== 'app_environment' || row.review.subject.appId !== target.id ||
      row.review.servicePlanDigest !== runnerDocumentDigest(recipe)) return;
  if (row.verified && row.released && row.predecessor?.remove) return 'removed' as const;
  if (row.cancelled && row.released) return 'released' as const;
  const progress = projectFabricPlacement(row, now);
  if (progress.state !== 'verified') return progress.state === 'blocked' ? undefined : 'pending' as const;
  const assignment = row.attempt?.assignment;
  const observer = assignment && projectFleetServer(fleet, managed, assignment.runnerId, now);
  if (!assignment || observer?.bindingRevision !== assignment.bindingRevision ||
      !observer.observedAt || now - Date.parse(observer.observedAt) >= 90_000 || observer.proxy?.state !== 'verified') return 'pending' as const;
  const ingress = target.appIntegrations?.server?.ingress;
  const publicService = recipe.services.find(service => service.privatePort);
  const domain = managed.runners[assignment.runnerId]?.target.workspaceDomain;
  const hostname = domain && fleetAppHostname(recipe.scope, recipe.appId, recipe.environment, domain);
  if (publicService && (!hostname || ingress && hostname !== ingress.hostname ||
      !await probe('https://' + hostname, publicService.healthPath ?? '/'))) return 'pending' as const;
  return fleetAppSnapshot(recipe, assignment.placementId, assignment.id, observer.observedAt, hostname);
}

export function fleetAppSnapshot(recipe: Recipe, placementId: string, executionId: string, capturedAt: string, hostname?: string) {
  const publicService = recipe.services.find(service => service.privatePort);
  const services = recipe.services.map(service => ({
    name: service.name, environment: recipe.environment, externalId: placementId + '/' + service.name,
    status: 'live' as const, deploymentId: executionId + '/' + service.name, image: service.image,
    deployedDigest: service.image.slice(service.image.lastIndexOf('@') + 1), numReplicas: 1,
  }));
  return { instanceId: recipe.appId, projectExternalId: placementId, capturedAt, services,
    domains: hostname && publicService ? [{ host: hostname, targetService: publicService.name,
      environment: recipe.environment, dnsStatus: 'verified', certificateStatus: 'issued' }] : [], ceilings: [] } satisfies StateSnapshot;
}
