import type { InstallationAuthorization, InstallationAuthorizationRequest, InstallationProvider, InstallationTarget } from '../../../packages/contracts/src/installation-provider.ts';
import type { RailwayInstallationConfig, railwayInstallationProvider } from '../../../packages/contracts/src/railway-installation.ts';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';

type Authorize = (teamId: string, target?: InstallationTarget) => Promise<InstallationAuthorizationRequest | undefined>;
const scoped = new WeakMap<InstallationProvider, Authorize>();

export function authorizeInstallation(provider: InstallationProvider, teamId: string, target?: InstallationTarget) {
  const authorize = scoped.get(provider);
  return authorize ? authorize(teamId, target) : Promise.resolve(target ? provider.authorizeProject?.(target) : provider.authorize());
}

export function bindScopedRailwayAuthorization(provider: InstallationProvider, config: RailwayInstallationConfig,
  runtime: ReturnType<typeof runtimeIntegrations>, request: typeof fetch) {
  scoped.set(provider, async (teamId, target) => {
    const scope = { kind: 'team' as const, teamId };
    const name = '@platfolio/railway';
    const capability = 'installation';
    return runtime.use(scope, name, 'api', capability, async (binding, pin) => {
      const { authorize } = binding as { authorize?: typeof railwayInstallationProvider };
      if (typeof authorize !== 'function') return;
      const provider = authorize(config, request);
      const pending = target ? provider.authorizeProject?.(target) : provider.authorize();
      if (!pending) return;
      async function useGrant<T>(execute: () => Promise<T>) {
        const outcome = await runtime.use(scope, name, 'api', capability, async (_adapter, active) => {
          if (active.releaseId === pin.releaseId && (!target || active.revision === pin.revision)) return { result: await execute() };
        });
        if (!outcome) throw new Error('Enable this Railway release or reconnect using the active release.');
        return outcome.result;
      }
      return { ...pending, async complete(input: Parameters<typeof pending.complete>[0]): Promise<InstallationAuthorization> {
        const grant = await useGrant(() => pending.complete(input));
        const { recover, maintain, inspectRemoval, domains } = grant;
        return {
          expires: grant.expires, workspaces: grant.workspaces, ...(grant.project ? { project: grant.project } : {}),
          launch: (...args) => useGrant(() => grant.launch(...args)),
          ...(recover ? { recover: (...args: Parameters<typeof recover>) => useGrant(() => recover(...args)) } : {}),
          ...(maintain ? { maintain: (...args: Parameters<typeof maintain>) => useGrant(() => maintain(...args)) } : {}),
          ...(inspectRemoval ? { inspectRemoval: (...args: Parameters<typeof inspectRemoval>) => useGrant(() => inspectRemoval(...args)) } : {}),
          ...(domains ? { domains: (...args: Parameters<typeof domains>) => useGrant(() => domains(...args)) } : {}),
        };
      } };
    }).catch(() => undefined);
  });
  return () => { scoped.delete(provider); };
}
