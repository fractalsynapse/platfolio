import type { HostingTarget } from '../../contracts/src/customer-hosting-commands.ts';
import type { InfraPlan, StateSnapshot } from '../../contracts/src/infra.ts';
import { createHash, randomUUID } from 'node:crypto';
import type { Store } from '@platfolio/contracts';
import type { components } from '@platfolio/api-contract/product-types';
import type { AppDomainTarget } from '../../contracts/src/customer-hosting-commands.ts';
import { AppDomainCommandSchema, type ObservedAppDomains } from '../../contracts/src/app-domain.ts';
import type { AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import type { AppHealthExecution } from '../../contracts/src/app-health.ts';
import { reportableWorkerServices } from '../../contracts/src/worker-report-grant.ts';
import type { StoredWorkspaceReview } from '../../contracts/src/workspace-review.ts';
import { checkpointSubject } from './checkpoint-subject.ts';
import type { DeploymentAddress, ReadConnection } from './deployment-reviews.ts';
import { rollbackDeployment } from './image-rollback.ts';
import { workerProcessingEvidence } from './worker-processing.ts';

type Types = components['schemas'];
type HealthStore = Parameters<typeof checkpointSubject>[0] & Pick<Store, 'getTeamMember' | 'listAppEnvironments' | 'hasAppRemovalFence' |
  'withAppDeploymentExecution' | 'findWorkspaceReviewByRequest' | 'reserveWorkspaceReview' | 'readWorkspaceReview' | 'recordAppHealthExecution' |
  'workerProcessingReports'>;
export type AppHealthReview = { kind: 'app-health'; probe?: 'worker_processing'; appId: string; environment: string;
  deploymentId: string; before: Types['Pin']; createdAt: string };
export type CheckServerHealth = (target: HostingTarget, plan: InfraPlan) => Promise<StateSnapshot | undefined>;
type Assessment = Pick<AppHealthExecution, 'result' | 'sampledAt'>;
type Probe = { pin: Types['Pin']; observe(): Promise<Assessment> } | { reason: string };
const checksum = (parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const scopeChanged = { status: 409, reason: 'The health check belongs to a different request. Open the current environment and check again.' } as const;

export function appHealth(store: HealthStore, installationId: string, siteOrigin: string, localTeam: string,
  hosting: ReadConnection, check: (input: AppDomainTarget) => Promise<ObservedAppDomains | undefined>, now = Date.now, checkServer?: CheckServerHealth) {
  async function workerProbe(address: DeploymentAddress, current: AppDeploymentRecord): Promise<Probe> {
    const applied = await rollbackDeployment(store, address, current.id);
    const plan = applied?.review.providerPlan.environments[0];
    const services = new Set(plan && reportableWorkerServices(plan));
    if (!applied || !services.size) return { reason: 'Deploy a private worker in this environment before checking its processing.' };
    return { pin: applied.pin, async observe() {
      const reports = (await workerProcessingEvidence(store, current, now())).filter(({ service }) => services.has(service));
      const fresh = reports.filter(({ freshness }) => freshness === 'current');
      const failed = fresh.find(({ report }) => !report.ready);
      if (failed) return { result: 'failed', sampledAt: failed.report.observedAt };
      if (fresh.length === services.size) {
        return { result: 'verified', sampledAt: fresh.map(({ report }) => report.observedAt).sort()[0]! };
      }
      const sampledAt = reports.map(({ report }) => report.observedAt).sort().at(-1);
      return { result: 'unconfirmed', ...(sampledAt ? { sampledAt } : {}) };
    } };
  }

  async function endpointProbe(address: DeploymentAddress & { environment: 'staging' | 'production' }, current: AppDeploymentRecord): Promise<Probe> {
    const { teamId, appId, environment, personId } = address;
    const applied = checkServer && await rollbackDeployment(store, address, current.id);
    const server = applied?.review.providerPlan.provider === 'server' && applied.review.appIntegrations?.server;
    if (server) {
      const { providerPlan, appIntegrations } = applied.review;
      const app = await store.findAppDraft(teamId, { id: appId });
      if (!app || !checkServer || !providerPlan.environments[0]?.domains.length) {
        return { reason: 'Deploy a public HTTPS service on Server before checking its endpoint.' };
      }
      const target = { id: appId, name: app.slug, teamId, provider: 'server', workspaceId: server.targetId, appIntegrations };
      return { pin: applied.pin, async observe() {
        const snapshot = await checkServer(target, providerPlan).catch(() => undefined);
        if (!snapshot?.domains.some(({ host, dnsStatus, certificateStatus }) =>
          host === server.ingress?.hostname && dnsStatus === 'verified' && certificateStatus === 'issued')) return { result: 'unconfirmed' };
        if (snapshot.projectExternalId !== current.projectId || !current.observed?.every(before =>
          snapshot.services.some(after => after.name === before.service && after.deployedDigest === before.digest &&
            after.deploymentId === before.deploymentId))) return { result: 'changed' };
        return { result: 'verified', sampledAt: snapshot.capturedAt };
      } };
    }
    const selected = await checkpointSubject(store, hosting, { teamId, appId, environment }, personId, current.id);
    if ('reason' in selected) return { reason: 'Verify the current deployment and its Railway connection before checking health.' };
    const { workspaceId } = selected.target;
    if (!workspaceId) return { reason: 'Reconnect the Railway workspace used by the applied deployment.' };
    const target = { ...selected.target, workspaceId };
    const recipe = selected.plan.environments[0]!;
    const targets = (current.observed ?? []).flatMap((service): AppDomainTarget[] => {
      const port = recipe.domains.find(({ service: name }) => name === service.service)?.port;
      const path = recipe.services.find(({ name }) => name === service.service)?.healthPath;
      const command = AppDomainCommandSchema.safeParse({ action: 'health', path });
      return port && command.success ? [{ target, projectId: selected.pin.projectId, environment,
        service: { ...service, port }, command: command.data }] : [];
    });
    if (!targets.length) return { reason: 'Configure a readiness path on a deployed HTTPS service before checking its endpoint.' };
    return { pin: selected.matched.pin, async observe() {
      let result: Assessment['result'] = 'verified';
      // A missing response cannot erase a confirmed endpoint failure.
      for (const target of targets) {
        const response = await check(target).catch(() => undefined);
        if (response?.outcome === 'changed') return { result: 'changed' };
        if (response?.outcome === 'observed' && response.endpoint === 'failed') result = 'failed';
        else if (result === 'verified' && (response?.outcome !== 'observed' || !response.endpoint)) result = 'unconfirmed';
      }
      return { result };
    } };
  }

  function present(entry: StoredWorkspaceReview) {
    const review = entry.document as AppHealthReview;
    if (review.kind !== 'app-health' || entry.teamId !== localTeam) return;
    const saved = entry.appHealthExecution;
    const worker = review.probe === 'worker_processing';
    const state = !saved ? 'verifying' : saved.result === 'verified' ? 'succeeded' : saved.result === 'failed' ? 'failed' : 'uncertain';
    const link = { rel: 'operation', href: new URL('/dashboard/operations/' + entry.id, siteOrigin).href };
    const blocker = saved?.result === 'failed' ? worker ? 'A worker reported that it is unavailable. Review the running service and check again.'
      : 'The endpoint failed its health check. Review the running service and check again.'
      : saved?.result === 'changed' ? 'The applied deployment changed. Open the current environment and check again.'
        : saved?.result === 'unconfirmed' ? worker ? 'A current report is missing. Check that the worker is running and reporting to this workspace.'
          : 'The endpoint could not be confirmed. Check the hosting connection and try again.' : undefined;
    const available = saved?.result === 'verified' || saved?.result === 'failed';
    const evidenceTime = worker ? saved?.sampledAt : saved?.observedAt;
    const body: Types['Operation'] = { id: entry.id, scope: { installationId, teamId: entry.teamId,
      appId: review.appId, environment: review.environment }, action: worker ? 'check_worker_processing' : 'check_app_health', state, createdAt: review.createdAt,
      before: review.before, link, blockers: blocker ? [{ code: 'precondition_failed', message: blocker }] : [], evidence: saved ? [{
        source: worker || available ? 'application' : 'provider',
        freshness: available ? 'current' : 'unknown',
        result: saved.result === 'verified' || saved.result === 'failed' ? saved.result : 'unknown',
        ...(evidenceTime ? { observedAt: evidenceTime } : {}),
        reference: worker ? 'Private worker processing report' : 'Configured HTTPS readiness endpoints',
      }] : [] };
    if (saved) body.updatedAt = saved.observedAt;
    return { status: 202, body, location: link.href } as const;
  }

  return {
    async read(personId: string, id: string) {
      const entry = await store.readWorkspaceReview(id, personId);
      return entry && present(entry);
    },
    async request(address: DeploymentAddress, kind: Types['AppProbe']['kind'], key: string) {
      const { teamId, personId: actorId, appId, environment } = address;
      if (teamId !== localTeam || environment !== 'staging' && environment !== 'production') return { status: 404 } as const;
      const member = await store.getTeamMember(teamId, actorId);
      if (!member.ok) return { status: 404 } as const;
      if (member.value.role !== 'owner') return { status: 403 } as const;
      if (!(await store.listAppEnvironments(teamId, appId)).some(({ name }) => name === environment)) return { status: 404 } as const;
      if (kind === 'binding_connectivity') return { status: 422, reason: 'Verify connectivity from the app’s dependency settings.' } as const;
      return await store.withAppDeploymentExecution(appId, async () => {
        const requestKey = checksum(['app-health', key]);
        const intentDigest = checksum([teamId, appId, environment, kind]);
        const prior = await store.findWorkspaceReviewByRequest(teamId, actorId, requestKey);
        if (prior && (prior.intentDigest !== intentDigest || (prior.document as AppHealthReview).kind !== 'app-health')) return scopeChanged;
        if (prior?.appHealthExecution) return present(prior) ?? scopeChanged;
        const [current, fenced] = await Promise.all([store.latestAppDeployment(address), store.hasAppRemovalFence(appId, environment)]);
        if (!current || fenced || current.action === 'stop_keep_data') {
          return { status: 422, reason: 'Verify a running deployment in this environment before checking its health.' } as const;
        }
        const worker = kind === 'worker_processing';
        const probe = await (worker ? workerProbe(address, current) : endpointProbe({ ...address, environment }, current));
        if ('reason' in probe) return { status: 422, reason: probe.reason } as const;
        const createdAt = new Date(now()).toISOString();
        const document: AppHealthReview = { kind: 'app-health', appId, environment, deploymentId: current.id,
          before: probe.pin, createdAt, ...(worker ? { probe: 'worker_processing' } : {}) };
        const entry = prior ?? await store.reserveWorkspaceReview({ id: randomUUID(), teamId, actorId, requestKey, intentDigest,
          digest: checksum([intentDigest, current.id]), expiresAt: new Date(now() + 30 * 60_000).toISOString(), document });
        if (!entry) return scopeChanged;
        if ((entry.document as AppHealthReview).deploymentId !== current.id || Date.parse(entry.expiresAt) <= now()) return scopeChanged;
        const assessment = await probe.observe();
        const [after, removalQueued] = await Promise.all([store.latestAppDeployment(address), store.hasAppRemovalFence(appId, environment)]);
        const stable = after?.id === current.id && after.revision === current.revision && !removalQueued;
        const recorded = await store.recordAppHealthExecution(entry.id, actorId, {
          ...(stable ? assessment : { result: 'changed' }), observedAt: new Date(now()).toISOString(),
        });
        return recorded ? present(recorded) ?? scopeChanged : { status: 404 } as const;
      }) ?? { status: 409, reason: 'The app is changing. Try again after the current operation completes.' } as const;
    },
  };
}
