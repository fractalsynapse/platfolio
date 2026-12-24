import { createHash, randomUUID } from 'node:crypto';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { customerLaunch, type BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { railwayIssuer } from '../../../packages/contracts/src/railway-oauth.ts';
import { integrationCallback } from './integration-callback.ts';
import { bindProtectedOperation, type OperatorInput } from './protected-operation.ts';

type Connection = components['schemas']['Connection'];
type Flow = components['schemas']['BrowserFlow'];
type Attempt = { state: string; actorId: string; requestKey: string; path: string; flow: Flow; until: number; claimed: boolean };
const statePattern = /^[A-Za-z0-9_-]{43}$/;
const consentLifetime = 5 * 60_000;

/** Only the installation worker sees PKCE verifiers and Railway tokens. */
export function bindSpokeRailwayConnection(contract: ProductContract, context: KernelContext, config: BootConfig,
  siteOrigin: string, request: typeof fetch, installationId: string) {
  const customer = config.customerLaunch;
  if (!customer) return;
  const { store } = context;
  const { teamId } = customer;
  const worker = customerLaunch(customer, request);
  let attempt: Attempt | undefined;
  let changing = false;

  async function status(): Promise<Connection> {
    const response = await worker.call('setup');
    const setup = response.ok ? response.body as {
      openBao?: unknown; railway?: unknown; railwayTarget?: unknown; railwayDisconnected?: unknown;
      railwayAccess?: Connection['railwayAccess']; railwayTokenAccess?: 'connected' | 'expired' | 'unavailable';
    } | null : undefined;
    const tokenStatus = setup?.railwayAccess?.method === 'workspace_token' && setup.openBao === 'ready'
      ? await worker.call('railway-token-status') : undefined;
    const token = tokenStatus?.ok ? tokenStatus.body as { access?: 'connected' | 'expired' | 'unavailable'; details?: Connection['railwayAccess'] } | null : undefined;
    const access = tokenStatus ? token?.access ?? 'unavailable' : setup?.railwayTokenAccess;
    const details = token?.details ?? setup?.railwayAccess;
    const verified = tokenStatus ? access === 'connected' : setup?.railway === 'connected';
    const disconnected = setup?.railwayDisconnected === true;
    const resource = typeof setup?.railwayTarget === 'string' ? setup.railwayTarget : undefined;
    return { id: 'railway', integrationId: 'railway', teamId, label: 'Railway',
      status: disconnected ? 'revoked' : verified ? 'verified' : access === 'expired' ? 'expired'
        : access === 'unavailable' || setup?.openBao !== 'ready' ? 'failed' : 'pending',
      ...(details ? { railwayAccess: details } : {}),
      ...(resource ? { allowedResources: [resource] } : {}),
      evidence: { source: 'worker', freshness: 'current', observedAt: new Date().toISOString(),
        result: disconnected || verified ? 'verified' : setup?.openBao === 'ready' ? 'pending' : 'unknown' } };
  }

  async function authorize({ operator, path, body, headers }: OperatorInput, reconnect: boolean) {
    const actorId = operator.person.id;
    if (path.teamId !== teamId || reconnect && path.connectionId !== 'railway') return { status: 404 } as const;
    const member = await store.getTeamMember(teamId, actorId);
    if (!member.ok) return { status: 404 } as const;
    if (member.value.role !== 'owner') return { status: 403 } as const;
    const input = body as components['schemas']['ConnectionCreate'] | components['schemas']['FlowStart'];
    if (input.continuation !== 'connection-detail' || 'integrationId' in input && (input.integrationId !== 'railway' || input.resource)) {
      return { status: 422, reason: 'Start from the Railway connection for this private workspace.' } as const;
    }
    const team = await store.getTeam(teamId);
    if (!team.ok) return { status: 404 } as const;
    const destination = '/dashboard/teams/' + encodeURIComponent(team.value.name) + '/connections/railway';
    if ((await status()).railwayAccess?.method === 'workspace_token') {
      return { status: 422, reason: 'Replace the Railway workspace token from the connection page.' } as const;
    }
    const requestKey = headers.get('Idempotency-Key')!;
    if (changing) return { status: 409, reason: 'A Railway authorization is already being processed. Try again shortly.' } as const;
    if (attempt && attempt.until > Date.now() && !attempt.claimed) {
      return attempt.actorId === actorId && attempt.path === destination
        ? { status: 200, body: attempt.flow } as const
        : { status: 409, reason: 'An owner already started Railway authorization for this workspace.' } as const;
    }
    if (attempt?.requestKey === requestKey && attempt.actorId === actorId) return { status: 409, reason: 'Start a new authorization from the connection page.' } as const;
    changing = true;
    try {
      const result = await worker.call('authorize');
      const url = result.ok ? (result.body as { authorizationUrl?: unknown } | null)?.authorizationUrl : undefined;
      const target = typeof url === 'string' ? URL.parse(url) : undefined;
      const state = target?.searchParams.get('state');
      if (target?.origin !== railwayIssuer || target.pathname !== '/oauth/auth' || target.username || target.password || !state || !statePattern.test(state)) {
        return { status: 503, reason: 'Check that secret storage is ready, then retry Railway authorization.' } as const;
      }
      const until = Date.now() + consentLifetime;
      const flow = { id: randomUUID(), href: target.href, expiresAt: new Date(until).toISOString() };
      attempt = { state, actorId, requestKey, path: destination, flow, until, claimed: false };
      return { status: 200, body: flow } as const;
    } finally {
      changing = false;
    }
  }

  const callback = integrationCallback(contract, siteOrigin, 'railway', async (input) => {
    const pending = attempt;
    if (!pending || pending.claimed || pending.state !== input.state || pending.until + consentLifetime <= Date.now()) return;
    pending.claimed = true;
    const exchange = pending.until > Date.now();
    if (exchange) changing = true;
    try {
      const member = await store.getTeamMember(teamId, pending.actorId);
      if (!member.ok || member.value.role !== 'owner') return;
      if (!exchange || pending.until <= Date.now()) return pending.path + '?railway=expired';
      const result = await worker.call('callback', input);
      return pending.path + (result.ok && result.body === true ? '?railway=connected' : '?railway=retry');
    } finally {
      if (exchange) changing = false;
    }
  });

  async function disconnect(revision: number, resource: string, planId: string) {
    if (changing) return 'unavailable';
    changing = true;
    try {
      const result = await worker.call('railway-disconnect', { revision, resource, planId });
      if (!result.ok) return 'unavailable';
      if (result.body === 'revoked') {
        attempt = undefined;
        return 'revoked';
      }
      return result.body === 'stale' || result.body === 'revoke_in_railway' ? result.body : 'unavailable';
    } finally {
      changing = false;
    }
  }

  const setToken = bindProtectedOperation(contract, context, 'setRailwayWorkspaceToken', async ({ operator, path, body, headers }) => {
    if (path.teamId !== teamId) return { status: 404 };
    const member = await store.getTeamMember(teamId, operator.person.id);
    if (!member.ok) return { status: 404 };
    if (member.value.role !== 'owner' || operator.claims.issuer !== config.issuer) return { status: 403 };
    const input = body as components['schemas']['RailwayWorkspaceTokenWrite'];
    if (!/^v1\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/.test(input.encryptedHandoff)) {
      return { status: 422, reason: 'Encrypt the workspace token in the Railway connection form.' };
    }
    const result = await worker.call('railway-workspace-token', { ...input, requestKey: headers.get('Idempotency-Key')! });
    if (result.ok && result.body === 'verified') return { status: 200, body: await status() };
    if ((result.detail as { code?: unknown } | undefined)?.code === 'integration_required') {
      return { status: 503, reason: 'Enable Railway under Administration → Workspace integration defaults before connecting.' };
    }
    if (result.body === 'refused') return { status: 422, reason: 'Use a new Railway token scoped only to the selected workspace.' };
    if (result.body === 'conflict') return { status: 409, reason: 'Check the current connection. Revoke any superseded token before replacing it again.' };
    return { status: 503, reason: 'The workspace token could not be verified. Check Vault and Railway and try again.' };
  });
  async function ownerSession(operator: OperatorInput['operator'], addressedTeam: unknown):
  Promise<{ status: 403 | 404 } | { installationId: string; session: string }> {
    if (addressedTeam !== teamId) return { status: 404 } as const;
    const member = await store.getTeamMember(teamId, operator.person.id);
    if (!member.ok) return { status: 404 } as const;
    const { issuer, clientId, sessionId, subject } = operator.claims;
    if (member.value.role !== 'owner' || issuer !== config.issuer || !sessionId) return { status: 403 } as const;
    const session = createHash('sha256').update(JSON.stringify([issuer, clientId, subject, sessionId])).digest('hex');
    return { installationId, session } as const;
  }

  const staleReview = { status: 409, code: 'precondition_failed',
    reason: 'This Railway review is no longer current. Check the workspace token again.' } as const;
  const refusedToken = { status: 422, code: 'secret_unverified',
    reason: 'Use a valid Railway token for one workspace. Create it in Railway with the workspace selected.' } as const;
  const unavailable = { status: 503, code: 'provider_unavailable',
    reason: 'Platfolio could not check the workspace token. Check that Vault is ready and Railway is enabled, then try again.' } as const;

  const prepareToken = bindProtectedOperation(contract, context, 'prepareRailwayWorkspaceTokenReview', async ({ operator, path, body, headers }) => {
    const address = await ownerSession(operator, path.teamId);
    if ('status' in address) return address;
    const input = body as components['schemas']['RailwayWorkspaceTokenReviewInput'];
    const result = await worker.call('railway-token-review-prepare', { ...input, ...address, requestKey: headers.get('Idempotency-Key')! });
    if (!result.ok) return result.status === 400 ? refusedToken : unavailable;
    if (result.body === 'refused') return refusedToken;
    if (result.body === 'stale') return staleReview;
    if (result.body === 'busy') return { status: 429 };
    if (result.body === 'wrong_workspace') {
      const name = (await status()).railwayAccess?.workspaceName;
      return { status: 422, code: 'receipt_scope_mismatch',
        reason: name && name.length <= 80 ? 'Use a workspace token for ' + name + '. The saved token is still in place.'
          : 'Use a token for the currently connected Railway workspace. The saved token is still in place.' };
    }
    if (!result.body || typeof result.body !== 'object') return unavailable;
    return { status: 201, body: result.body };
  });

  const decideToken = bindProtectedOperation(contract, context, 'decideRailwayWorkspaceTokenReview', async ({ operator, path, body, headers }) => {
    const address = await ownerSession(operator, path.teamId);
    if ('status' in address) return address;
    const input = body as components['schemas']['RailwayWorkspaceTokenReviewDecision'];
    const result = await worker.call('railway-token-review-decide', {
      ...input, ...address, reviewId: path.reviewId, requestKey: headers.get('Idempotency-Key')!,
    });
    if (!result.ok) return result.status === 400 ? staleReview : unavailable;
    if (result.body === 'verified') return { status: 200, body: await status() };
    if (result.body === 'canceled') return { status: 204 };
    if (result.body === 'stale') return staleReview;
    if (result.body === 'refused') return refusedToken;
    if (result.body === 'conflict') return { status: 409, reason: 'Check the current connection. Revoke any superseded token before replacing it again.' };
    return unavailable;
  });
  return { status, setToken, prepareToken, decideToken, disconnect, disconnectTarget: () => worker.call('railway-disconnect-target'), teamId, ...callback, callbackAlias: worker.callbackPath,
    authorize,
    close() { attempt = undefined; },
  };
}
