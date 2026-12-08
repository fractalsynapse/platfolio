import { randomUUID } from 'node:crypto';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { customerLaunch, type BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { railwayIssuer } from '../../../packages/contracts/src/railway-oauth.ts';
import { integrationCallback } from './integration-callback.ts';
import type { OperatorInput } from './protected-operation.ts';

type Flow = components['schemas']['BrowserFlow'];
type Attempt = { state: string; actorId: string; requestKey: string; path: string; flow: Flow; until: number; claimed: boolean };
const statePattern = /^[A-Za-z0-9_-]{43}$/;
const consentLifetime = 5 * 60_000;

/** Only the installation worker sees PKCE verifiers and Railway tokens. */
export function bindSpokeRailwayConnection(contract: ProductContract, context: KernelContext, config: BootConfig,
  siteOrigin: string, request: typeof fetch) {
  const customer = config.role === 'private' ? config.customerLaunch : undefined;
  if (!customer) return;
  const { store } = context;
  const { teamId } = customer;
  const worker = customerLaunch(customer, request);
  let attempt: Attempt | undefined;
  let changing = false;

  async function status(): Promise<components['schemas']['Connection']> {
    const response = await worker.call('setup');
    const setup = response.ok ? response.body as {
      openBao?: unknown; railway?: unknown; railwayTarget?: unknown; railwayDisconnected?: unknown;
    } | null : undefined;
    const verified = setup?.railway === 'connected';
    const disconnected = setup?.railwayDisconnected === true;
    const resource = typeof setup?.railwayTarget === 'string' ? setup.railwayTarget : undefined;
    return { id: 'railway', integrationId: 'railway', teamId, label: 'Railway',
      status: disconnected ? 'revoked' : verified ? 'verified' : setup?.openBao === 'ready' ? 'pending' : 'failed',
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
      return result.body === 'stale' ? 'stale' : 'unavailable';
    } finally {
      changing = false;
    }
  }

  return { status, disconnect, disconnectTarget: () => worker.call('railway-disconnect-target'), teamId, ...callback, callbackAlias: worker.callbackPath,
    authorize,
    close() { attempt = undefined; },
  };
}
