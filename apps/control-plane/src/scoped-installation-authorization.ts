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
      let tokenEvidence: Promise<string> | undefined;
      const observeToken: typeof fetch = async (input, init) => {
        const response = await request(input, init);
        if (input === railwayIssuer + '/oauth/token' && init?.method === 'POST' && response.ok) {
          tokenEvidence = describeProjectToken(response.clone()).catch(() => 'unreadable token response');
        }
        return response;
      };
      const provider = authorize(config, target ? observeToken : request);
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
        const grant = await useGrant(() => pending.complete(input)).catch(async (error: unknown) => {
          if (target) {
            const failure = projectReconnectFailure(error);
            const evidence = failure === 'token evidence rejected' && tokenEvidence ? ' - ' + await tokenEvidence : '';
            warn('Railway project reconnect failed: ' + failure + evidence);
          }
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

async function describeProjectToken(response: Response) {
  const token = await response.json() as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown; scope?: unknown };
  const scopes = typeof token.scope === 'string' ? token.scope.split(/\s+/).filter(Boolean) : [];
  const failures = [];
  if (typeof token.access_token !== 'string' || !token.access_token) failures.push('missing access token');
  if (!Number.isFinite(Number(token.expires_in)) || !(Number(token.expires_in) > 0)) failures.push('invalid token lifetime');
  if (token.refresh_token) failures.push('refresh token present');
  if (!scopes.length) failures.push('scope list missing');
  else if (!scopes.includes('project:member')) failures.push('project member scope missing');
  if (scopes.some(scope => scope.startsWith('workspace:'))) failures.push('workspace scope present');
  if (scopes.includes('offline_access')) failures.push('offline scope present');
  if (scopes.some(scope => !['openid', 'email', 'profile', 'project:member', 'offline_access'].includes(scope) && !scope.startsWith('workspace:'))) {
    failures.push('unexpected scope present');
  }
  return failures.join(' - ') || 'required evidence present';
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
