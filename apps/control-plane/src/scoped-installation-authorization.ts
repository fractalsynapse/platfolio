import type { InstallationAuthorization, InstallationAuthorizationRequest, InstallationProvider, InstallationTarget } from '../../../packages/contracts/src/installation-provider.ts';
import type { RailwayInstallationConfig, railwayInstallationProvider } from '../../../packages/contracts/src/railway-installation.ts';
import { railwayIssuer } from '../../../packages/contracts/src/railway-oauth.ts';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';

type Authorize = (teamId: string, target?: InstallationTarget) => Promise<InstallationAuthorizationRequest | undefined>;
const scoped = new WeakMap<InstallationProvider, Authorize>();

export function authorizeInstallation(provider: InstallationProvider, teamId: string, target?: InstallationTarget) {
  const authorize = scoped.get(provider);
  return authorize ? authorize(teamId, target) : Promise.resolve(target ? provider.authorizeProject?.(target) : provider.authorize());
}

export function bindScopedRailwayAuthorization(provider: InstallationProvider, config: RailwayInstallationConfig,
  runtime: ReturnType<typeof runtimeIntegrations>, request: typeof fetch, warn: (message: string) => void) {
  scoped.set(provider, async (teamId, target) => {
    const scope = { kind: 'team' as const, teamId };
    const name = '@platfolio/railway';
    const capability = 'installation';
    return runtime.use(scope, name, 'api', capability, async (binding, pin) => {
      const { authorize } = binding as { authorize?: typeof railwayInstallationProvider };
      if (typeof authorize !== 'function') return;
      const projectRequest: typeof fetch = async (input, init) => {
        const response = await request(input, init);
        if (input !== railwayIssuer + '/oauth/token' || init?.method !== 'POST' || !response.ok) return response;
        const token = await response.clone().json().catch(() => undefined);
        if (!token || typeof token !== 'object' || !Object.hasOwn(token, 'refresh_token')) return response;
        // Railway can supply a refresh token without offline consent. The hub never gives it to the adapter.
        const { refresh_token: _, ...access } = token as Record<string, unknown>;
        await response.body?.cancel();
        return Response.json(access, { headers: { 'Cache-Control': 'no-store' } });
      };
      const provider = authorize(config, target ? projectRequest : request);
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
        const grant = await useGrant(() => pending.complete(input)).catch((error: unknown) => {
          if (target) warn('Railway project reconnect failed: ' + projectReconnectFailure(error));
          throw error;
        });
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

function projectReconnectFailure(error: unknown) {
  // Provider errors can echo request data. Emit only fixed categories.
  const message = error instanceof Error ? error.message : '';
  switch (message) {
    case 'Railway authorization was not completed': return 'callback rejected';
    case 'Railway authorization expired or was refused': return 'token exchange refused';
    case 'Railway did not authorize deployment': return 'token evidence rejected';
    case 'Authorize only the original Railway project': return 'provider grant did not match the saved project';
    case 'Could not verify the original Railway project': return 'provider project read-back was incomplete';
    case 'The original project could not be verified': return 'provider project read-back did not match the saved project';
    case 'The project contains an unexpected environment': return 'unexpected provider environment';
    case 'The original production environment is missing': return 'production environment missing';
    case 'Enable this Railway release or reconnect using the active release.': return 'integration activation changed';
  }
  if (/^railway (?:transport: )?authorizedInstallationProject\b/.test(message)) return 'provider grant lookup failed';
  if (/^railway (?:transport: )?installationProject\b/.test(message)) return 'provider project lookup failed';
  return 'verification failed';
}
