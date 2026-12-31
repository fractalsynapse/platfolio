import type { createDelegatedFleetApps } from './delegated-fleet-apps.ts';
import type { KernelContext } from '@platfolio/kernel';
import type { HostingTarget, InfraPlan } from '@platfolio/contracts';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import type { DeploymentReview } from '../../../packages/deployments/src/deployment-reviews.ts';
import type { canRollbackFleetApp, observeFleetApp, queueFleetApp, reviewFleetApp } from '../../../integrations/server/src/fleet/app-deployments.ts';
import { reviewLocalFleetRemoval } from '../../../integrations/server/src/fleet/app-deployments.ts';
import { serverRunnerState } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import { serverConnectionInfo } from '../../../packages/contracts/src/app-provider-integrations.ts';

type AppFleet = {
  reviewFleetApp?: typeof reviewFleetApp;
  queueFleetApp?: typeof queueFleetApp;
  observeFleetApp?: typeof observeFleetApp;
  canRollbackFleetApp?: typeof canRollbackFleetApp;
};

export function bindSharedFleetApps(context: KernelContext, runtime: ReturnType<typeof runtimeIntegrations>,
  installationId: string, teamId: string, api: string, request: typeof fetch = fetch,
  delegated?: ReturnType<typeof createDelegatedFleetApps>) {
  const ledger = serverRunnerState(context.store.serverRunners, installationId, api);
  const scope = (appId?: string) => appId ? { kind: 'platform' as const, teamId, platformId: appId } : { kind: 'workspace' as const };
  async function probe(origin: string, healthPath: string) {
    try {
      const url = new URL(origin + healthPath);
      if (url.origin !== origin) return false;
      const response = await request(url, { redirect: 'error', signal: AbortSignal.timeout(4000) });
      await response.body?.cancel();
      return response.ok;
    } catch {
      return false;
    }
  }

  return {
    async connection(appId?: string) {
      return runtime.use(scope(appId), '@platfolio/server', 'api', 'installation', async (binding, pin) => {
        if (!(binding as { fleet?: AppFleet }).fleet?.reviewFleetApp) return;
        const { managed } = await ledger.read(teamId);
        const fleet = managed.sharedFleet;
        const available = await delegated?.connection(managed, pin.bundleDigest);
        if (available) return serverConnectionInfo.parse({ id: 'server', integrationId: 'server', label: 'Server fleet',
          teamId, status: 'verified', allowedResources: [available] });
        if (!fleet || fleet.activationRevision !== pin.revision) return;
        return serverConnectionInfo.parse({ id: 'server', integrationId: 'server', label: 'Server fleet', teamId,
          status: fleet.desiredRolloutId ? 'verified' : 'pending', allowedResources: [fleet.id] });
      });
    },
    async review(target: HostingTarget, plan: InfraPlan, receiptId?: string) {
      if (target.teamId !== teamId) return;
      return runtime.use(scope(target.id), '@platfolio/server', 'api', 'installation', async (binding, pin) => {
        const { managed } = await ledger.read(teamId);
        const fleet = managed.sharedFleet;
        const grant = delegated?.grants(managed).find(row => row.fleet === target.workspaceId);
        if (grant && (binding as { fleet?: AppFleet }).fleet?.reviewFleetApp) {
          return delegated?.review(grant, target, plan, pin.bundleDigest, pin.revision, receiptId);
        }
        if (!fleet || fleet.id !== target.workspaceId || fleet.activationRevision !== pin.revision) return;
        return (binding as { fleet?: AppFleet }).fleet?.reviewFleetApp?.(fleet, managed, target, plan, pin.bundleDigest, pin.revision, Date.now());
      });
    },
    async reviewRemoval(target: HostingTarget, infra: InfraPlan, previous: DeploymentReview) {
      if (target.teamId !== teamId || !previous.plan.serverFabricPlacement) return;
      const placement = previous.plan.serverFabricPlacement;
      return runtime.use(scope(target.id), '@platfolio/server', 'api', 'installation', async (binding, pin) => {
        if (!(binding as { fleet?: AppFleet }).fleet?.reviewFleetApp) return;
        const { managed } = await ledger.read(teamId);
        const grant = delegated?.grants(managed).find(row => row.fleet === target.workspaceId);
        if (grant) return delegated?.reviewRemoval(grant, infra, previous, pin.bundleDigest);
        const fleet = managed.sharedFleet;
        if (!fleet || fleet.id !== target.workspaceId || fleet.activationRevision !== pin.revision) return;
        return reviewLocalFleetRemoval(fleet, managed, previous.plan.id, placement, pin.bundleDigest, Date.now());
      });
    },
    async execute(mode: 'apply' | 'observe' | 'redeploy' | 'rollback-check' | 'rollback' | 'remove', target: HostingTarget,
      plan: InfraPlan, review?: DeploymentReview) {
      if (target.teamId !== teamId || !target.workspaceId?.startsWith('fleet-')) return;
      return runtime.use(scope(target.id), '@platfolio/server', 'api', 'installation', async (binding, pin) => {
        const adapter = (binding as { fleet?: AppFleet }).fleet;
        if (!adapter) return;
        const reviewed = review?.plan;
        const { managed } = await ledger.read(teamId);
        const fleet = managed.sharedFleet;
        const grant = delegated?.grants(managed).find(row => row.fleet === target.workspaceId);
        const healthPath = plan.environments[0]?.services.find(service =>
          service.name === target.appIntegrations?.server?.ingress?.service)?.healthPath ?? '/';
        async function confirmRouteWithdrawal() {
          const hostname = target.appIntegrations?.server?.ingress?.hostname;
          if (!hostname) return true;
          try {
            const response = await request('https://' + hostname + healthPath, { redirect: 'manual', signal: AbortSignal.timeout(4000) });
            await response.body?.cancel();
            return response.status === 404;
          } catch { return false; }
        }
        if (delegated && grant) {
          if (mode === 'observe') {
            const state = await delegated.observe(grant, plan, reviewed?.id, probe);
            return state === 'removed' && !await confirmRouteWithdrawal() ? 'pending' as const : state;
          }
          if (mode === 'remove') {
            if (!review || review.plan.action !== 'remove' || reviewed?.serverFabricPlacement?.consumerIntegrationDigest !== pin.bundleDigest) return;
            return await delegated.submitRemoval(grant, target, review, plan) ? 'pending' as const : undefined;
          }
          const placement = reviewed?.serverFabricPlacement;
          if (!review || (placement?.consumerIntegrationDigest ?? placement?.integrationDigest) !== pin.bundleDigest ||
              placement?.appExecutionProfile && review.appIntegrations?.server?.vaultRevision !== pin.revision + ':0') return;
          if (mode === 'rollback-check') return review.rollbackTargetId ? true as const : undefined;
          return await delegated.submit(grant, target, review, mode === 'rollback') ? 'pending' as const : undefined;
        }
        if (!fleet || fleet.id !== target.workspaceId || fleet.activationRevision !== pin.revision) return;
        if (mode === 'observe') {
          const state = await adapter.observeFleetApp?.(fleet, managed, target, plan, reviewed?.id, Date.now(), probe);
          return state === 'removed' && !await confirmRouteWithdrawal() ? 'pending' as const : state;
        }
        if (!reviewed?.serverFabricPlacement || reviewed.serverFabricPlacement.integrationDigest !== pin.bundleDigest) return;
        if (mode === 'rollback-check') return adapter.canRollbackFleetApp?.(fleet, reviewed) ? true as const : undefined;
        const queued = await ledger.change(teamId, undefined, ({ managed: active }, now) => {
          const current = active.sharedFleet;
          if (!current || current.activationRevision !== pin.revision || current.id !== fleet.id) return false;
          return adapter.queueFleetApp?.(current, target, plan, reviewed, api, mode === 'rollback', now, mode === 'remove') === true;
        });
        return queued ? 'pending' as const : undefined;
      });
    },
  };
}
