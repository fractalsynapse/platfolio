import { RAILWAY_AUTHORIZATION_CALLBACK } from '../../../contracts/src/customer-hosting-commands.ts';
import { exchangeRailwayCode, railwayAuthorization, railwayIssuer as issuer, railwayToken, railwayAuthorizedWorkspaces } from '../../../contracts/src/railway-oauth.ts';
import { HttpRailwayTransport, RailwayAuthorizationDenied } from '../../../contracts/src/railway-transport.ts';
import { starterWebRailwayPlacement, type CustomerRailwayGrant } from './customer-railway.ts';
import { customerRailwayWorkspaceTokens } from './customer-railway-workspace-token.ts';
import type { customerOpenBao, RailwayGrant, RailwayOAuthClient } from './customer-openbao.ts';

export interface RailwayAuthorizationSession {
  pending?: { state: string; verifier: string; version: number; until: number; release?: string };
}
interface Options {
  clientId?: string; callback: string; workspaceId: string; projectId?: string;
  session?: RailwayAuthorizationSession; release?: string;
}
type Vault = Pick<ReturnType<typeof customerOpenBao>, 'readGrant' | 'writeGrant' | 'readRailwayClient' | 'writeRailwayClient'> &
  Partial<Pick<ReturnType<typeof customerOpenBao>, 'decryptHandoff'>>;

export function customerRailwayOAuth({ clientId, callback, workspaceId, projectId, session = {}, release }: Options,
  bao: Vault, request: typeof fetch = fetch) {
  const workspaceTokens = bao.decryptHandoff && !projectId
    ? customerRailwayWorkspaceTokens(workspaceId, { ...bao, decryptHandoff: bao.decryptHandoff }, request) : undefined;
  const providerScope = projectId ? 'project:admin' : 'workspace:admin';
  const scope = 'openid email profile ' + providerScope + ' offline_access';
  const forProvider = (access: string, workspace = workspaceId): CustomerRailwayGrant =>
    ({ token: access, workspaceId: workspace, ...(projectId ? { projectId } : {}) });
  const redirect = new URL(callback);
  const localConfiguredClient = clientId && redirect.protocol === 'http:' && redirect.hostname === '127.0.0.1';
  if ((redirect.protocol !== 'https:' && !localConfiguredClient) || redirect.hostname.includes('*') ||
      redirect.username || redirect.password || redirect.search || redirect.hash ||
      redirect.pathname !== RAILWAY_AUTHORIZATION_CALLBACK) throw new Error('Use the installation’s exact HTTPS Railway callback');
  let refreshing: Promise<CustomerRailwayGrant> | undefined;
  let registering: Promise<string> | undefined;
  let unpersisted: RailwayOAuthClient | undefined;
  let retryConnectionAfter = 0;

  const registration = { client_name: 'Private Platfolio', redirect_uris: [callback], token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], scope };

  async function register(): Promise<RailwayOAuthClient> {
    const response = await request(issuer + '/oauth/register', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), headers: { 'content-type': 'application/json' },
      body: JSON.stringify(registration),
    });
    if (response.status !== 201) throw new Error('Railway could not register this installation’s callback');
    const data = await response.json() as { client_id?: string; registration_client_uri?: string; registration_access_token?: string;
      redirect_uris?: string[]; token_endpoint_auth_method?: string };
    const management = data.registration_client_uri ? new URL(data.registration_client_uri) : undefined;
    if (!data.client_id || !data.registration_access_token || data.token_endpoint_auth_method !== 'none' ||
        data.redirect_uris?.length !== 1 || data.redirect_uris[0] !== callback || management?.origin !== issuer ||
        management.username || management.password || management.search || management.hash || !/^\/oauth\/register\/[^/]+$/.test(management.pathname)) {
      throw new Error('Railway returned an invalid registration');
    }
    return { id: data.client_id, callback, managementUrl: management.href, managementToken: data.registration_access_token };
  }

  async function updateClientCallback(saved: RailwayOAuthClient, version: number) {
    const management = new URL(saved.managementUrl);
    if (management.origin !== issuer || management.username || management.password || management.search ||
        management.hash || !/^\/oauth\/register\/[^/]+$/.test(management.pathname)) {
      throw new Error('Railway returned an invalid registration address');
    }
    const headers = { authorization: 'Bearer ' + saved.managementToken, 'content-type': 'application/json' };
    const options = { redirect: 'error', headers } as const;
    type Metadata = { client_id?: string; token_endpoint_auth_method?: string; redirect_uris?: string[];
      registration_access_token?: string; registration_client_uri?: string };
    const metadata = async (response: Response): Promise<Metadata> => {
      if (!response.ok) throw new Error('Railway could not confirm the new callback. Reconnect Railway to continue.');
      const data = await response.json() as Metadata;
      if (data.client_id !== saved.id || data.token_endpoint_auth_method !== 'none' ||
          (data.registration_client_uri && data.registration_client_uri !== management.href)) {
        throw new Error('Railway returned a different public client');
      }
      return data;
    };
    const correct = ({ redirect_uris }: Metadata) => redirect_uris?.length === 1 && redirect_uris[0] === callback;
    const current = await metadata(await request(management, { ...options, signal: AbortSignal.timeout(10000) }));
    const confirmed = correct(current) ? current : await metadata(await request(management, {
      ...options, method: 'PUT', signal: AbortSignal.timeout(10000),
      body: JSON.stringify({ ...registration, client_id: saved.id }),
    }));
    if (!correct(confirmed)) throw new Error('Railway did not bind the reviewed callback');
    await bao.writeRailwayClient({ ...saved, callback, managementToken: confirmed.registration_access_token ?? saved.managementToken }, version);
  }

  async function savedClientId() {
    const { version, grant } = await bao.readRailwayClient();
    if (grant) {
      if (unpersisted && unpersisted.id !== grant.id) {
        await request(unpersisted.managementUrl, { method: 'DELETE', redirect: 'error', signal: AbortSignal.timeout(4000),
          headers: { authorization: 'Bearer ' + unpersisted.managementToken } }).catch(() => undefined);
      }
      unpersisted = undefined;
      if (grant.callback !== callback) await updateClientCallback(grant, version);
      return grant.id;
    }
    const client = unpersisted ??= await register();
    await bao.writeRailwayClient(client, version);
    unpersisted = undefined;
    return client.id;
  }

  function resolveClientId() {
    if (clientId) return Promise.resolve(clientId);
    registering ??= savedClientId().finally(() => { registering = undefined; });
    return registering;
  }

  async function begin() {
    const { version, grant } = await bao.readGrant();
    if (grant && 'kind' in grant) throw new Error('Replace the workspace token in Connections.');
    const id = await resolveClientId();
    const { state, verifier, url } = railwayAuthorization(id, callback, scope);
    session.pending = { state, verifier, version, until: Date.now() + 5 * 60_000, ...(release ? { release } : {}) };
    return url;
  }

  async function verifyProjectAccess(access: string, expectedProject: string) {
    const transport = new HttpRailwayTransport({ fetch: request });
    const { externalWorkspaces: [workspace, ...others] } = await transport.graphql<{
      externalWorkspaces: { id: string; projects: { id: string }[] }[];
    }>({
      operation: 'authorizedProjects', credential: { kind: 'workspace', token: access },
      query: 'query { externalWorkspaces { id projects { id } } }',
    });
    if (others.length || workspace?.id !== workspaceId || workspace.projects.length !== 1 ||
        workspace.projects[0]?.id !== expectedProject) {
      throw new Error('Authorize only the configured Starter Web project');
    }
    const workspaces = await railwayAuthorizedWorkspaces(access, transport).catch((error: unknown) => {
      if (error instanceof RailwayAuthorizationDenied) return [];
      throw error;
    });
    if (workspaces.length) throw new Error('Use Railway consent with project access only');
    await starterWebRailwayPlacement(forProvider(access), transport);
  }

  async function complete(input: { code: string; state: string; issuer: string; error: string }) {
    const pending = session.pending;
    if (!pending || pending.release !== release || pending.state !== input.state || pending.until < Date.now()) return false;
    const { verifier, version } = pending;
    delete session.pending;
    try {
      if ((await bao.readGrant()).version !== version) return false;
      const exchanged = await exchangeRailwayCode(request, await resolveClientId(), callback, verifier, input, providerScope);
      if (!exchanged.refresh) return false;
      const grant: RailwayGrant = { ...exchanged, refresh: exchanged.refresh };
      if (projectId) await verifyProjectAccess(grant.access, projectId);
      else if (!(await railwayAuthorizedWorkspaces(grant.access, new HttpRailwayTransport({ fetch: request })))
        .some(({ id }) => id === workspaceId)) return false;
      await bao.writeGrant(grant, version);
      refreshing = undefined;
      retryConnectionAfter = 0;
      return true;
    } catch { return false; }
  }

  async function useGrant() {
    const { version, grant } = await bao.readGrant();
    if (!grant || 'disconnectedBy' in grant) throw new Error('Connect Railway before launching');
    if ('kind' in grant) {
      if (await workspaceTokens?.readAccess(version, grant) !== 'connected') throw new Error('Check the workspace token in Connections.');
      return forProvider(grant.token, grant.workspaceId);
    }
    if (grant.expires > Date.now() + 10 * 60_000) {
      if (projectId) await verifyProjectAccess(grant.access, projectId);
      return forProvider(grant.access);
    }
    const renewed = await railwayToken(request, await resolveClientId(), { grant_type: 'refresh_token', refresh_token: grant.refresh }, providerScope);
    if (projectId) await verifyProjectAccess(renewed.access, projectId);
    const fresh = { ...renewed, refresh: renewed.refresh ?? grant.refresh };
    await bao.writeGrant(fresh, version);
    return forProvider(fresh.access);
  }

  function credential() {
    if (!refreshing) {
      const current = useGrant().finally(() => {
        if (refreshing === current) refreshing = undefined;
      });
      refreshing = current;
    }
    return refreshing;
  }

  async function connection() {
    try {
      const { grant } = await bao.readGrant();
      if (!grant) return 'connect';
      if ('disconnectedBy' in grant) return 'revoked';
      if ('kind' in grant) return await credential().then(() => 'connected' as const, () => 'connect' as const);
      if (retryConnectionAfter > Date.now()) return 'connect';
      await credential();
      return 'connected';
    } catch {
      // The setup screen polls. Keep an explicit reconnect available without retrying a failed refresh on each poll.
      retryConnectionAfter = Date.now() + 30_000;
      return 'connect';
    }
  }

  async function connectionDetails() {
    const { grant, version } = await bao.readGrant();
    if (grant && 'kind' in grant) return workspaceTokens?.observe(version, grant);
    if (projectId || grant && 'access' in grant) return { details: { method: 'oauth' as const } };
  }

  async function setWorkspaceToken(teamId: string, input: { workspaceId: string; requestKey: string; encryptedHandoff: string }) {
    if (!workspaceTokens) return 'refused';
    const result = await workspaceTokens.replace(teamId, input);
    if (result === 'verified') {
      refreshing = undefined;
      retryConnectionAfter = 0;
    }
    return result;
  }

  async function disconnectTarget() {
    const { grant, version } = await bao.readGrant();
    if (grant && !('disconnectedBy' in grant)) return { revision: version, resource: projectId ?? ('kind' in grant ? grant.workspaceId : workspaceId) };
  }

  async function disconnect(revision: number, resource: string, planId: string) {
    try {
      const { grant, version } = await bao.readGrant();
      if (!grant) return 'stale';
      if ('disconnectedBy' in grant) return grant.disconnectedBy === planId ? 'revoked' : 'stale';
      if (version !== revision || resource !== (projectId ?? ('kind' in grant ? grant.workspaceId : workspaceId))) return 'stale';
      if ('kind' in grant) {
        if (!workspaceTokens || !await workspaceTokens.rejected(grant.token) ||
            grant.retiringToken && !await workspaceTokens.rejected(grant.retiringToken)) return 'revoke_in_railway';
      }
      await bao.writeGrant({ disconnectedBy: planId }, version);
      refreshing = undefined;
      const { grant: saved } = await bao.readGrant();
      return saved && 'disconnectedBy' in saved && saved.disconnectedBy === planId ? 'revoked' : 'unavailable';
    } catch { return 'unavailable'; }
  }

  async function hasGrant() {
    const { grant } = await bao.readGrant();
    return Boolean(grant && !('disconnectedBy' in grant));
  }

  return { begin, complete, credential, connection, connectionDetails, setWorkspaceToken, disconnectTarget, disconnect, hasGrant };
}
