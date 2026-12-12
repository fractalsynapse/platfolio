import { createHash } from 'node:crypto';
import { HttpRailwayTransport, RailwayAuthorizationDenied } from '../packages/contracts/src/railway-transport.ts';
import { railwayWorkspaceTokenPurpose } from '../packages/workspaces/src/recovery-crypto.ts';
import type { customerOpenBao } from './customer-openbao.ts';

export interface RailwayWorkspaceGrant {
  kind: 'workspace_token';
  workspaceId: string;
  token: string;
  rotationDueAt: string;
  retiringToken?: string;
  request: string;
  envelope: string;
}

type Vault = Pick<ReturnType<typeof customerOpenBao>, 'readGrant' | 'writeGrant' | 'decryptHandoff'>;
type Access = 'connected' | 'expired' | 'unavailable';
type TokenResult = 'verified' | 'refused' | 'unavailable' | 'conflict';
const rotateAfter = 30 * 24 * 60 * 60_000;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export function customerRailwayWorkspaceTokens(workspaceId: string, vault: Vault, request: typeof fetch) {
  const transport = new HttpRailwayTransport({ fetch: request, requestTimeoutMs: 5_000 });
  let observation: { version: number; at: number; check: Promise<Access> } | undefined;
  let retireCheck: { version: number; at: number; check: Promise<boolean> } | undefined;

  async function proveWorkspace(token: string): Promise<Access> {
    try {
      // Both fields must agree. A workspace read by itself also accepts personal account tokens.
      const { apiToken, workspace } = await transport.graphql<{
        apiToken: { workspaces: { id: string }[] }; workspace: { id: string };
      }>({
        operation: 'verifyWorkspaceToken',
        query: 'query ($workspaceId: String!) { apiToken { workspaces { id } } workspace(workspaceId: $workspaceId) { id } }',
        variables: { workspaceId }, credential: { kind: 'workspace', token },
      });
      return workspace?.id === workspaceId && apiToken?.workspaces?.length === 1 && apiToken.workspaces[0]?.id === workspaceId
        ? 'connected' : 'expired';
    } catch (error) {
      return error instanceof RailwayAuthorizationDenied ? 'expired' : 'unavailable';
    }
  }

  async function readAccess(version: number, grant: RailwayWorkspaceGrant): Promise<Access> {
    if (grant.workspaceId !== workspaceId) return 'expired';
    if (observation?.version !== version || Date.now() - observation.at >= 30_000) {
      observation = { version, at: Date.now(), check: proveWorkspace(grant.token) };
    }
    return observation.check;
  }

  async function rejected(token: string) {
    try {
      await transport.graphql({
        operation: 'observeWorkspaceTokenRevocation',
        query: 'query { apiToken { workspaces { id } } }',
        credential: { kind: 'workspace', token },
      });
      return false;
    } catch (error) {
      return error instanceof RailwayAuthorizationDenied;
    }
  }

  async function isWorkspaceToken(token: string) {
    try {
      // Railway documents this read as available only to account credentials.
      await transport.graphql({ operation: 'excludeAccountToken', query: 'query { me { id } }',
        credential: { kind: 'workspace', token } });
      return 'refused';
    } catch (error) {
      return error instanceof RailwayAuthorizationDenied ? 'verified' : 'unavailable';
    }
  }

  async function replace(teamId: string, input: { workspaceId: string; requestKey: string; encryptedHandoff: string }): Promise<TokenResult> {
    if (input.workspaceId !== workspaceId) return 'refused';
    let token: string;
    try {
      token = vault.decryptHandoff(railwayWorkspaceTokenPurpose({ teamId, ...input }), input.encryptedHandoff);
    } catch {
      return 'refused';
    }
    if (!/^[\x21-\x7e]{16,2048}$/.test(token)) return 'refused';
    const { grant, version } = await vault.readGrant();
    const prior = grant && 'kind' in grant ? grant : undefined;
    const requestId = digest(input.requestKey);
    const envelope = digest(input.encryptedHandoff);
    if (prior?.request === requestId) return prior.envelope === envelope ? 'verified' : 'conflict';
    if (prior?.token === token) return 'refused';
    if (prior?.retiringToken && !await rejected(prior.retiringToken)) return 'conflict';
    const scope = await proveWorkspace(token);
    if (scope !== 'connected') return scope === 'expired' ? 'refused' : 'unavailable';
    const typed = await isWorkspaceToken(token);
    if (typed !== 'verified') return typed;
    const retiringToken = prior && !await rejected(prior.token) ? prior.token : undefined;
    const candidate: RailwayWorkspaceGrant = { kind: 'workspace_token', workspaceId, token, request: requestId, envelope,
      rotationDueAt: new Date(Date.now() + rotateAfter).toISOString(), ...(retiringToken ? { retiringToken } : {}) };
    try {
      await vault.writeGrant(candidate, version);
    } catch {
      const saved = await vault.readGrant();
      if (saved.grant && 'kind' in saved.grant && saved.grant.request === requestId) {
        return saved.grant.envelope === envelope ? 'verified' : 'conflict';
      }
      return saved.version !== version ? 'conflict' : 'unavailable';
    }
    return 'verified';
  }

  async function observe(version: number, grant: RailwayWorkspaceGrant) {
    const access = await readAccess(version, grant);
    if (grant.retiringToken && (retireCheck?.version !== version || Date.now() - retireCheck.at >= 30_000)) {
      const token = grant.retiringToken;
      retireCheck = { version, at: Date.now(), check: rejected(token).then(async (confirmed) => {
        if (!confirmed) return false;
        const { retiringToken: _retired, ...active } = grant;
        await vault.writeGrant(active, version).catch(() => undefined);
        return true;
      }) };
    }
    const retiring = Boolean(grant.retiringToken) && await retireCheck?.check !== true;
    return { access, details: { method: grant.kind, rotationDueAt: grant.rotationDueAt,
      rotation: retiring || access === 'expired' || Date.parse(grant.rotationDueAt) <= Date.now()
        ? 'action_needed' as const : 'scheduled' as const } };
  }

  return { replace, observe, readAccess, rejected };
}
