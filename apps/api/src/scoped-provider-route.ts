import { bindCustomerProviderRoute, type CustomerLaunchConfig } from '../../control-plane/src/customer-launch.ts';
import { isProviderRevocation, scopedBucketCommand, scopedProviderCommand } from '../../../packages/contracts/src/scoped-provider-command.ts';
import type { IntegrationScope } from '../../../packages/contracts/src/integration-state.ts';
import type { Store } from '../../../packages/contracts/src/persistence.ts';
import type { SourceBuildWorker } from '@platfolio/deployments/builds';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';

export function scopedCustomerProviderRoute(worker: CustomerLaunchConfig, store: Pick<Store, 'readAppBuild' | 'runtimeIntegrations'>,
  runtime: ReturnType<typeof runtimeIntegrations>) {
  return bindCustomerProviderRoute(worker, async (command, send, platformId) => {
    const selected = scopedProviderCommand(command);
    if (!selected || selected.target && selected.target.teamId !== worker.teamId ||
        selected.target && platformId && selected.target.id !== platformId) return { ok: false, status: 404 };
    let recorded: { scope: IntegrationScope; revision: number; bundleDigest: string } | undefined;
    if (command.action === 'github-build-dispatch' || command.action === 'github-build-observe') {
      const record = await store.readAppBuild(command.body.buildId);
      if (record) {
        if (record.teamId !== worker.teamId || record.attempt !== command.body.attempt ||
            platformId && record.appId !== platformId) return { ok: false, status: 404 };
        platformId = record.appId;
        recorded = record.githubBinding;
      }
    }
    const id = selected.target?.id ?? platformId;
    const scope = id ? { kind: 'platform' as const, teamId: worker.teamId, platformId: id } : { kind: 'workspace' as const };
    // Connection revocation has its own reviewed operation. Let it retire a grant using the prior exact adapter.
    if (isProviderRevocation(command.action) && scope.kind === 'workspace') {
      const current = await store.runtimeIntegrations.current(scope, selected.package);
      if (current?.state === 'disabled' && current.revision > 1) {
        const previous = await store.runtimeIntegrations.recorded(scope, selected.package, current.revision - 1);
        const release = previous?.releaseId === current.releaseId && await store.runtimeIntegrations.release(previous.releaseId);
        if (release && previous?.state === 'enabled') {
          recorded = { scope, revision: previous.revision, bundleDigest: release.evidence.bundleDigest };
        }
      }
    }
    const requiresBucket = scopedBucketCommand(command);
    return await runtime.use(scope, selected.package, 'installation-worker', selected.capability, async binding => {
      const { handle } = binding as { handle?: string };
      if (!handle) return;
      const dispatch = async (registry?: string) => {
        if (!requiresBucket) return send(handle, registry);
        return await runtime.use(scope, '@platfolio/cloudflare', 'installation-worker', 'object-storage', async storage => {
          const { handle: storageHandle } = storage as { handle?: string };
          if (storageHandle) return send(handle, registry, storageHandle);
        }).catch(() => undefined);
      };
      if (selected.package === '@platfolio/railway' && selected.target) {
        const withRegistry = await runtime.use(scope, '@platfolio/github', 'installation-worker', 'registry', async registry => {
          const { handle: registryHandle } = registry as { handle?: string };
          if (registryHandle) return { result: await dispatch(registryHandle) };
        }).catch(() => undefined);
        if (withRegistry) return withRegistry.result;
      }
      return dispatch();
    }, recorded).catch(() => undefined) ?? { ok: false, status: 503, detail: { code: 'integration_required' } };
  });
}

export function beginScopedGithubWorkflow(teamId: string, runtime: ReturnType<typeof runtimeIntegrations>): NonNullable<SourceBuildWorker['beginWorkflow']> {
  return async (appId, start) => await runtime.use({ kind: 'platform', teamId, platformId: appId }, '@platfolio/github',
    'installation-worker', 'workflow', async (binding, pin) => {
      if (!('handle' in binding) || pin.scope.kind === 'team') return false;
      await start({ scope: pin.scope, revision: pin.revision, bundleDigest: pin.bundleDigest });
      return true;
    }).catch(() => false) ?? false;
}
