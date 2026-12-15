import { isDeepStrictEqual } from 'node:util';
import { validateRequestBody } from '@platfolio/api-contract';
import type { ApiRequestBodies, RequestBodyOf } from '@platfolio/api-contract/generated/types';
import { developmentCycle, ProposalRankingSchema, ProposalStatusSchema, sortProposals,
  type ProposalBallotActor, type ProposalReview, type StoreError } from '@platfolio/contracts';
import type { KernelContext, Request, RouteDefinition } from '@platfolio/kernel';
import type { scoped } from './capabilities.ts';
import { badRequest, notFound, send, spec, unauthorized, type HttpResponse } from './respond.ts';
import type { StripeDevelopment } from './stripe-development.ts';
import type { SupportConfig } from '@platfolio/workspaces/support-config';

const rankingPath = '/api/v1/support/ranking';
const personalPath = '/api/v1/support/votes';
const teamPath = '/api/v1/teams/{teamId}/support';
const statusPath = '/api/v1/support/proposals/';
const uuid = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;

type Access = {
  config: SupportConfig | undefined;
  scoped: typeof scoped;
  now: () => Date;
  development?: StripeDevelopment;
  admit: (context: KernelContext, request: Request) => Promise<{ ok: true; personId: string } | { ok: false; response: HttpResponse }>;
  maintainer: (context: KernelContext, teamId: string) => Promise<boolean>;
  publisher: (request: Request) => boolean;
  toHub: (path: string, method: string, data?: unknown) => Promise<Response | undefined>;
};

const missing = () => notFound('proposal resource', '');
const conflict = (message: string) => ({ status: 409, body: { error: 'conflict', message } });
const unavailable = () => ({ status: 503, body: { error: 'ranking-unavailable', message: 'The hub ranking is unavailable. Try again shortly.' } });
const reply = (operation: string, value: unknown): HttpResponse => ({
  ...send(operation, 200, value), headers: { 'cache-control': 'no-store' },
});
const refusal = (error: StoreError) => error.code === 'not-found' ? missing() : conflict(error.reason);

function input<K extends keyof ApiRequestBodies>(operation: K, request: Request): RequestBodyOf<K> | undefined {
  return !request.bodyError && validateRequestBody(spec(), operation, request.body).ok
    ? request.body as RequestBodyOf<K> : undefined;
}

export function proposalVoting(access: Access): RouteDefinition[] {
  const { config, scoped: scope, now, development } = access;

  async function vote(context: KernelContext, request: Request, actor: ProposalBallotActor, method: 'GET' | 'PUT', personId: string) {
    const team = actor.kind === 'team';
    const operation = team
      ? (method === 'GET' ? 'getTeamProposalBallot' : 'putTeamProposalBallot')
      : (method === 'GET' ? 'getPersonalProposalBallot' : 'putPersonalProposalBallot');
    let time: Date | undefined;
    if (team && development?.config.testClockTeamId === actor.id && development.config.projectId === config!.id) {
      try {
        const record = await context.store.getDevelopmentSubscription(actor.id, config!.id);
        if (record) time = await development.testClockTime(record);
      } catch {
        return send(operation, 503, { error: 'test-clock-unavailable',
          message: 'The Stripe test clock is unavailable or still advancing. Retry when the simulation is ready.' });
      }
    }
    const at = (time ?? now()).toISOString();
    if (method === 'GET') {
      return reply(operation, await context.store.getProposalBallot(config!.id, actor, at));
    }
    const ballot = input(team ? 'putTeamProposalBallot' : 'putPersonalProposalBallot', request);
    if (!ballot || new Set(ballot.allocations.map(row => row.proposalId.toLowerCase())).size !== ballot.allocations.length) {
      return badRequest('Enter a valid ballot and list each proposal once.');
    }
    const result = await context.store.putAttributedProposalBallot(config!.id, actor, at, ballot, personId);
    return result.ok ? reply(operation, result.value) : refusal(result);
  }

  async function hubRanking() {
    try {
      const response = await access.toHub(rankingPath, 'GET');
      if (response?.ok) return ProposalRankingSchema.parse(await response.json());
    } catch { return; }
  }

  async function queue(context: KernelContext, ranking: NonNullable<Awaited<ReturnType<typeof hubRanking>>>) {
    return {
      ...ranking,
      proposals: await Promise.all(ranking.proposals.map(async proposal => {
        const localReview = await context.store.getProposalReview(config!.id, proposal.id);
        return { ...proposal, ...(localReview ? { localReview } : {}) };
      })),
    };
  }

  async function sync(ranking: NonNullable<Awaited<ReturnType<typeof hubRanking>>>, id: string, review: ProposalReview) {
    const { revision, decision, explanation } = review;
    const projection = { revision, decision, ...(explanation ? { explanation } : {}) };
    try {
      const response = await access.toHub(statusPath + id + '/status', 'PUT', projection);
      if (response?.ok && isDeepStrictEqual(ProposalStatusSchema.parse(await response.json()), projection)) {
        ranking.proposals = sortProposals(ranking.proposals.map(row => row.id === id ? { ...row, reviewStatus: projection } : row));
      }
    } catch {
      // The private review is already durable. The queue exposes the pending projection for retry.
    }
  }

  const methods = ['GET', 'PUT'] as const;
  return [
    {
      method: 'GET', path: rankingPath, operationId: 'listProposalRanking',
      async handle(_request, _params, context) {
        if (!config || !('publisherDigest' in config)) return missing();
        const cycle = developmentCycle(now());
        return reply('listProposalRanking', { ...cycle, proposals: await context.store.listProposalRanking(config.id, cycle.cycleStart) });
      },
    },
    ...methods.map(method => ({
      method, path: personalPath, operationId: method === 'GET' ? 'getPersonalProposalBallot' : 'putPersonalProposalBallot',
      async handle(request: Request, _params: Record<string, string>, context: KernelContext) {
        if (!config || !('publisherDigest' in config)) return missing();
        const actor = await access.admit(context, request);
        return actor.ok ? vote(context, request, { kind: 'person', id: actor.personId }, method, actor.personId) : actor.response;
      },
    })),
    ...methods.map(method => scope(method, teamPath + '/votes', method === 'GET' ? 'getTeamProposalBallot' : 'putTeamProposalBallot',
      'marketplace.manage', ({ context, teamId, personId }, request) => config && 'publisherDigest' in config
        ? vote(context, request, { kind: 'team', id: teamId }, method, personId) : Promise.resolve(missing()), true)),
    {
      method: 'PUT', path: statusPath + '{proposalId}/status', operationId: 'receiveProposalReviewStatus',
      async handle(request, params, context) {
        if (!config || !('publisherDigest' in config)) return missing();
        if (!access.publisher(request)) return unauthorized('publisher-credential');
        if (!uuid.test(params.proposalId ?? '')) return missing();
        const status = ProposalStatusSchema.safeParse(input('receiveProposalReviewStatus', request));
        if (!status.success) return badRequest('Supply a valid public review decision.');
        const result = await context.store.projectProposalStatus(config.id, params.proposalId!.toLowerCase(), status.data);
        return result.ok ? reply('receiveProposalReviewStatus', result.value) : refusal(result);
      },
    },
    scope('GET', teamPath + '/reviews', 'listProposalReviewQueue', 'support.manage', async ({ context, teamId }) => {
      if (!await access.maintainer(context, teamId)) return missing();
      const ranking = await hubRanking();
      return ranking ? reply('listProposalReviewQueue', await queue(context, ranking)) : unavailable();
    }, true),
    scope('PUT', teamPath + '/reviews/{proposalId}', 'putProposalReview', 'support.manage', async ({ context, teamId, personId }, request, params) => {
      if (!await access.maintainer(context, teamId) || !uuid.test(params.proposalId ?? '')) return missing();
      const operation = 'putProposalReview';
      const proposed = input(operation, request);
      if (!proposed || [proposed.feasibility, proposed.cost, proposed.risk, proposed.scope].some(value => !value.trim())) {
        return badRequest('Record feasibility, cost, risk, and scope before saving the decision.');
      }
      const ranking = await hubRanking();
      if (!ranking) return unavailable();
      const id = params.proposalId!.toLowerCase();
      const index = ranking.proposals.findIndex(row => row.id === id);
      const proposal = ranking.proposals[index];
      if (!proposal) return missing();
      const prior = await context.store.getProposalReview(config!.id, id);
      const current = prior?.revision ?? 0;
      const fields = { decision: proposed.decision, feasibility: proposed.feasibility.trim(), cost: proposed.cost.trim(),
        risk: proposed.risk.trim(), scope: proposed.scope.trim(), ...(proposed.explanation?.trim() ? { explanation: proposed.explanation.trim() } : {}) };
      if (prior && proposed.revision === current - 1) {
        const { revision: _revision, reviewedAt: _at, snapshot, ...saved } = prior;
        if (!isDeepStrictEqual(saved, fields) || !isDeepStrictEqual(snapshot, proposed.snapshot)) return conflict('This review changed. Reload before editing it.');
        await sync(ranking, id, prior);
        return reply(operation, await queue(context, ranking));
      }
      if (proposed.revision !== current || current !== (proposal.reviewStatus?.revision ?? 0)) {
        return conflict('Reload the queue and publish any pending review before recording another one.');
      }
      const snapshot = { cycleStart: ranking.cycleStart, credits: proposal.credits, supporters: proposal.supporters, rank: index + 1 };
      if (!isDeepStrictEqual(snapshot, proposed.snapshot)) return conflict('The ranking changed. Reload and review the current vote totals before saving.');
      const review: ProposalReview = { ...fields, revision: current + 1, reviewedAt: now().toISOString(), snapshot };
      if (!await context.store.saveProposalReview(config!.id, id, personId, review)) return conflict('This review changed. Reload before editing it.');
      await sync(ranking, id, review);
      return reply(operation, await queue(context, ranking));
    }, true),
    scope('POST', teamPath + '/reviews/{proposalId}/sync', 'syncProposalReview', 'support.manage', async ({ context, teamId }, _request, params) => {
      if (!await access.maintainer(context, teamId) || !uuid.test(params.proposalId ?? '')) return missing();
      const id = params.proposalId!.toLowerCase();
      const review = await context.store.getProposalReview(config!.id, id);
      if (!review) return missing();
      const ranking = await hubRanking();
      if (!ranking) return unavailable();
      if (!ranking.proposals.some(row => row.id === id)) return missing();
      await sync(ranking, id, review);
      return reply('syncProposalReview', await queue(context, ranking));
    }, true),
  ];
}
