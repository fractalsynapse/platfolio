import { createHash, randomUUID } from 'node:crypto';
import type { Store } from '@platfolio/contracts';
import type { components } from '@platfolio/api-contract/product-types';
import type { AppDomainTarget } from '../../contracts/src/customer-hosting-commands.ts';
import { AppDomainCommandSchema, type ObservedAppDomains } from '../../contracts/src/app-domain.ts';
import type { StoredWorkspaceReview } from '../../contracts/src/workspace-review.ts';
import { checkpointSubject } from './checkpoint-subject.ts';
import type { DeploymentAddress, ReadConnection } from './deployment-reviews.ts';

type Types = components['schemas'];
type HealthStore = Parameters<typeof checkpointSubject>[0] & Pick<Store, 'getTeamMember' | 'listAppEnvironments' | 'hasAppRemovalFence' |
  'withAppDeploymentExecution' | 'findWorkspaceReviewByRequest' | 'reserveWorkspaceReview' | 'readWorkspaceReview' | 'recordAppHealthExecution'>;
export type AppHealthReview = { kind: 'app-health'; appId: string; environment: string; deploymentId: string; before: Types['Pin']; createdAt: string };
const checksum = (parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const scopeChanged = { status: 409, reason: 'The health check belongs to a different request. Open the current environment and check again.' } as const;

export function appHealth(store: HealthStore, installationId: string, siteOrigin: string, localTeam: string,
  hosting: ReadConnection, check: (input: AppDomainTarget) => Promise<ObservedAppDomains | undefined>, now = Date.now) {
  function present(entry: StoredWorkspaceReview) {
    const review = entry.document as AppHealthReview;
    if (review.kind !== 'app-health' || entry.teamId !== localTeam) return;
    const saved = entry.appHealthExecution;
    const state = !saved ? 'verifying' : saved.result === 'verified' ? 'succeeded' : saved.result === 'failed' ? 'failed' : 'uncertain';
    const link = { rel: 'operation', href: new URL('/dashboard/operations/' + entry.id, siteOrigin).href };
    const blocker = saved?.result === 'failed' ? 'The endpoint failed its health check. Review the running service and check again.'
      : saved?.result === 'changed' ? 'The applied deployment changed. Open the current environment and check again.'
        : saved?.result === 'unconfirmed' ? 'The endpoint could not be confirmed. Check the hosting connection and try again.' : undefined;
    const body: Types['Operation'] = { id: entry.id, scope: { installationId, teamId: entry.teamId,
      appId: review.appId, environment: review.environment }, action: 'check_app_health', state, createdAt: review.createdAt,
      before: review.before, link, blockers: blocker ? [{ code: 'precondition_failed', message: blocker }] : [], evidence: saved ? [{
        source: saved.result === 'verified' || saved.result === 'failed' ? 'application' : 'provider',
        freshness: saved.result === 'verified' || saved.result === 'failed' ? 'current' : 'unknown',
        result: saved.result === 'verified' || saved.result === 'failed' ? saved.result : 'unknown',
        observedAt: saved.observedAt, reference: 'Configured HTTPS readiness endpoints',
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
      if (kind !== 'health') return { status: 422, reason: kind === 'worker_processing'
        ? 'No worker processing report is available for this check.' : 'Verify connectivity from the app’s dependency settings.' } as const;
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
        const scope = { teamId, appId, environment } as const;
        const selected = await checkpointSubject(store, hosting, scope, actorId, current.id);
        if ('reason' in selected) return { status: 422, reason: 'Verify the current deployment and its Railway connection before checking health.' } as const;
        const { workspaceId } = selected.target;
        if (!workspaceId) return { status: 422, reason: 'Reconnect the Railway workspace used by the applied deployment.' } as const;
        const target = { ...selected.target, workspaceId };
        const recipe = selected.plan.environments[0]!;
        const targets = (current.observed ?? []).flatMap((service): AppDomainTarget[] => {
          const port = recipe.domains.find(({ service: name }) => name === service.service)?.port;
          const path = recipe.services.find(({ name }) => name === service.service)?.healthPath;
          const command = AppDomainCommandSchema.safeParse({ action: 'health', path });
          return port && command.success ? [{ target, projectId: selected.pin.projectId, environment,
            service: { ...service, port }, command: command.data }] : [];
        });
        if (!targets.length) return { status: 422, reason: 'Configure a readiness path on a deployed HTTPS service before checking its endpoint.' } as const;
        const createdAt = new Date(now()).toISOString();
        const document: AppHealthReview = { kind: 'app-health', appId, environment, deploymentId: current.id, before: selected.matched.pin, createdAt };
        const entry = prior ?? await store.reserveWorkspaceReview({ id: randomUUID(), teamId, actorId, requestKey, intentDigest,
          digest: checksum([intentDigest, current.id]), expiresAt: new Date(now() + 30 * 60_000).toISOString(), document });
        if (!entry) return scopeChanged;
        if ((entry.document as AppHealthReview).deploymentId !== current.id || Date.parse(entry.expiresAt) <= now()) return scopeChanged;
        let result: 'changed' | 'unconfirmed' | 'verified' | 'failed' = 'verified';
        // Probe one reviewed service at a time. A missing response cannot erase a confirmed failure.
        for (const target of targets) {
          const response = await check(target).catch(() => undefined);
          if (response?.outcome === 'changed') { result = 'changed'; break; }
          if (response?.outcome === 'observed' && response.endpoint === 'failed') result = 'failed';
          else if (result === 'verified' && (response?.outcome !== 'observed' || !response.endpoint)) result = 'unconfirmed';
        }
        const [after, removalQueued] = await Promise.all([store.latestAppDeployment(address), store.hasAppRemovalFence(appId, environment)]);
        if (after?.id !== current.id || after.revision !== current.revision || removalQueued) result = 'changed';
        const recorded = await store.recordAppHealthExecution(entry.id, actorId, { result, observedAt: new Date(now()).toISOString() });
        return recorded ? present(recorded) ?? scopeChanged : { status: 404 } as const;
      }) ?? { status: 409, reason: 'The app is changing. Try again after the current operation completes.' } as const;
    },
  };
}
