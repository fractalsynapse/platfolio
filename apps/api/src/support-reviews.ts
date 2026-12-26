import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { paginateById, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { ProposalDeliveryInputSchema, ProposalRankingSchema, ProposalStatusSchema, type ProposalReview, type RankedProposal } from '@platfolio/contracts';
import { deliveryIssue } from '../../../packages/contracts/src/proposal-delivery.ts';
import type { KernelContext } from '@platfolio/kernel';
import type { SupportConfig } from '@platfolio/workspaces/support-config';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { Groups } from './public-operations.ts';

type Model = components['schemas'];
type View = Model['ReviewItem'];
type Delivery = Awaited<ReturnType<KernelContext['store']['listProposalDelivery']>>;
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const missing = { status: 404 } as const;
const unavailable = { status: 503, reason: 'The hub ranking is unavailable. Try again when it reconnects.' } as const;

export function bindSupportReviews(contract: ProductContract, context: KernelContext, siteOrigin: string,
  config?: SupportConfig, fetchProvider = fetch) {
  if (config?.role !== 'private') return { reads: [], writes: [] };
  const { store } = context;
  const { id: projectId, publisherKey } = config;
  const clock = () => new Date().toISOString();
  async function allowed(personId: string, path: Groups['path']) {
    if (path.projectId !== projectId) return false;
    const teamId = String(path.teamId);
    const team = await store.getTeam(teamId);
    if (!team.ok || team.value.name !== config!.team) return false;
    const member = await store.getTeamMember(teamId, personId);
    return member.ok && member.value.role === 'owner';
  }
  function toHub(path: string, init?: RequestInit) {
    return fetchProvider(new URL(path, config!.hubApiOrigin), { ...init, redirect: 'error', signal: AbortSignal.timeout(8000) });
  }
  async function ranking() {
    const response = await toHub('/api/v1/support/ranking').catch(() => undefined);
    return response?.ok ? ProposalRankingSchema.safeParse(await response.json().catch(() => undefined)).data : undefined;
  }
  async function publishDecision(id: string, record: ProposalReview) {
    const projection = { decision: record.decision, revision: record.revision };
    const response = await toHub('/api/v1/support/proposals/' + id + '/status', {
      method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + publisherKey },
      body: JSON.stringify(projection),
    }).catch(() => undefined);
    return !!response?.ok && isDeepStrictEqual(ProposalStatusSchema.safeParse(await response.json().catch(() => undefined)).data, projection);
  }

  function reviewView(proposal: RankedProposal, rank: number, local: ProposalReview | undefined, delivery: Delivery, observedAt: string): View {
    const latest = delivery.at(-1);
    const current = local?.decision ?? proposal.reviewStatus?.decision;
    const state: View['state'] = latest?.action === 'publish' ? 'delivered' : latest?.action === 'start' || latest?.action === 'request-changes' ? 'implementing'
      : latest?.action === 'approve' || latest?.action === 'stage' ? 'staging' : current === 'accepted' ? 'accepted'
      : current === 'deferred' ? 'deferred' : current === 'declined' ? 'closed' : current ? 'under_review' : 'ready';
    const candidate = delivery.findLast(event => event.candidate)?.candidate;
    const release = latest?.release;
    return { id: proposal.id, projectId, draftId: proposal.id, publicProposalId: proposal.id, state, rank,
      rankObservedAt: observedAt, evidence: [
        { source: 'platfolio', freshness: 'current', observedAt, reference: proposal.title },
        ...(local ? [{ source: 'platfolio' as const, freshness: 'current' as const, observedAt: local.reviewedAt,
          result: local.revision === proposal.reviewStatus?.revision ? 'verified' as const : 'pending' as const, reference: local.scope.slice(0, 256) }] : []),
        ...(candidate ? [{ source: 'provider' as const, freshness: 'current' as const, result: 'verified' as const,
          reference: candidate.digest, link: { rel: 'staging', href: candidate.checks } }] : []),
        ...(release ? [{ source: 'registry' as const, freshness: 'current' as const, result: 'verified' as const,
          reference: release.version, link: { rel: 'release', href: release.notesUrl } }] : []),
      ] };
  }

  function reviewTag(cycle: string, row: RankedProposal, rank: number, revision: number) {
    return '"' + digest([projectId, cycle, row.id, rank, revision, row.credits, row.supporters]) + '"';
  }

  async function target(personId: string, path: Groups['path']) {
    if (!await allowed(personId, path)) return missing;
    const current = await ranking();
    if (!current) return unavailable;
    const index = current.proposals.findIndex(row => row.id === path.reviewId);
    const proposal = current.proposals[index];
    if (!proposal) return missing;
    const [review, events] = await Promise.all([store.getProposalReview(projectId, proposal.id), store.listProposalDelivery(projectId, proposal.id)]);
    const rank = index + 1;
    return { proposal, review, events, rank, cycle: current.cycleStart,
      tag: reviewTag(current.cycleStart, proposal, rank, review?.revision ?? 0) };
  }

  const reads = [
    bindOperatorReader(contract, context, 'listReviewQueue', async (personId, { path, query }) => {
      if (!await allowed(personId, path)) return missing;
      const data = await ranking();
      if (!data) return unavailable;
      const page = paginateById(data.proposals, Number(query.limit ?? 30),
        typeof query.cursor === 'string' ? query.cursor : undefined, ['support-reviews', projectId, path.teamId, data.cycleStart]);
      const at = clock();
      const items = await Promise.all(page.items.map(async proposal => {
        const [local, events] = await Promise.all([store.getProposalReview(projectId, proposal.id), store.listProposalDelivery(projectId, proposal.id)]);
        return reviewView(proposal, data.proposals.indexOf(proposal) + 1, local, events, at);
      }));
      return { status: 200, body: { ...page, items } };
    }),
    bindOperatorReader(contract, context, 'getReview', async (personId, { path }) => {
      const item = await target(personId, path);
      if ('status' in item) return item;
      return { status: 200, etag: item.tag, body: reviewView(item.proposal, item.rank, item.review, item.events, clock()) };
    }),
  ];

  const decision = bindProtectedOperation(contract, context, 'setTechnicalReview', async ({ operator, path, headers, body }) => {
    const item = await target(operator.person.id, path);
    if ('status' in item) return item;
    if (item.events.length) return { status: 409, reason: 'Use delivery review to change a proposal already in implementation.' };
    const input = body as Model['ReviewWrite'];
    const notes = { scope: input.rationale.trim(), feasibility: input.feasibility.trim(), cost: input.cost.trim(), risk: input.risk.trim() };
    if (Object.values(notes).some(value => !value)) return { status: 422, reason: 'Record scope, feasibility, cost and risk.' };
    const state = { under_review: 'clarification-requested', accepted: 'accepted', deferred: 'deferred', closed: 'declined' } as const;
    const revision = item.review?.revision ?? 0;
    const key = headers.get('If-Match');
    if (key !== item.tag) {
      const priorTag = item.review && reviewTag(item.cycle, item.proposal, item.rank, item.review.revision - 1);
      if (!item.review || key !== priorTag || item.review.decision !== state[input.decision] || Object.entries(notes).some(([name, value]) => item.review![name as keyof typeof notes] !== value)) {
        return { status: 412, reason: 'The ranking or review changed. Read the current review again.' };
      }
      const synced = await publishDecision(item.proposal.id, item.review);
      if (!synced) return { status: 503, reason: 'The review is saved. Retry to relay it to the hub.' };
      const status = { decision: item.review.decision, revision: item.review.revision };
      return { status: 200, body: reviewView({ ...item.proposal, reviewStatus: status }, item.rank, item.review, item.events, clock()) };
    }
    if (revision !== (item.proposal.reviewStatus?.revision ?? 0)) {
      return { status: 409, reason: 'The previous decision is awaiting the hub. Retry that review before recording a new decision.' };
    }
    const review: ProposalReview = { revision: revision + 1, decision: state[input.decision],
      ...notes, reviewedAt: clock(),
      snapshot: { cycleStart: item.cycle, credits: item.proposal.credits, supporters: item.proposal.supporters, rank: item.rank } };
    if (!await store.saveProposalReview(projectId, item.proposal.id, operator.person.id, review)) return { status: 409 };
    const synced = await publishDecision(item.proposal.id, review);
    if (!synced) return { status: 503, reason: 'The review is saved. Retry to relay it to the hub.' };
    return { status: 200, body: reviewView({ ...item.proposal, reviewStatus: { decision: review.decision, revision: review.revision } },
      item.rank, review, item.events, clock()) };
  });

  function deploymentDigest(images: { service: string; digest: string }[]) {
    return 'sha256:' + digest(images.map(({ service, digest }) => [service, digest]).sort((a, b) => a[0]!.localeCompare(b[0]!)));
  }

  const delivery = bindProtectedOperation(contract, context, 'trackProposalDelivery', async ({ operator, path, headers, body }) => {
    const item = await target(operator.person.id, path);
    if ('status' in item) return item;
    if (!item.review) return { status: 409, reason: 'Record the technical decision first.' };
    const input = body as Model['DeliveryWrite'];
    const hash = digest([projectId, item.proposal.id, headers.get('Idempotency-Key')]);
    const id = hash.slice(0, 8) + '-' + hash.slice(8, 12) + '-5' + hash.slice(13, 16) + '-8' + hash.slice(17, 20) + '-' + hash.slice(20, 32);
    const replay = item.events.find(event => event.id === id);
    const { candidate } = item.events.findLast(event => event.candidate) ?? {};
    const fixed = { id, revision: replay?.revision ?? item.events.length };
    let raw: unknown;
    switch (input.state) {
      case 'implementing': {
        const supplied = input.pullRequest && URL.parse(input.pullRequest);
        const match = supplied && supplied.origin === 'https://github.com' && !supplied.username && !supplied.password &&
          /^\/([^/]+\/[^/]+)\/pull\/([1-9]\d*)$/.exec(supplied.pathname);
        if (!match) return { status: 422, reason: 'Enter the implementation pull request URL.' };
        const issue = (await store.listSupportCases(projectId)).find(record => record.id === item.proposal.id);
        if (issue?.issue.state !== 'linked' || issue.repository && match[1]?.toLowerCase() !== issue.repository.toLowerCase()) {
          return { status: 409, reason: 'Link the approved issue and choose a pull request in its repository.' };
        }
        raw = { ...fixed, action: 'start', pullRequest: Number(match[2]) };
        break;
      }
      case 'staging': {
        if (!input.candidateDeploymentId) return { status: 422, reason: 'Choose a verified staging deployment.' };
        const saved = await store.readAppDeployment(input.candidateDeploymentId);
        if (!saved || saved.teamId !== path.teamId || saved.environment !== 'staging' || saved.state !== 'succeeded' || !saved.observed?.length) return missing;
        const observed = await store.readAppDeploymentEvidence({ id: saved.id, teamId: saved.teamId, appId: saved.appId,
          environment: saved.environment, personId: operator.person.id });
        const plan = (observed?.review as { plan?: Model['Plan'] } | undefined)?.plan;
        const commit = plan?.proposed?.sourceCommit ?? plan?.expected?.sourceCommit;
        if (!commit || !/^[a-f0-9]{40}$/.test(commit)) return { status: 422, reason: 'The staging evidence must include the source commit.' };
        raw = { ...fixed, action: 'stage', candidate: { commit, digest: deploymentDigest(saved.observed),
          checks: new URL('/dashboard/operations/' + saved.id, siteOrigin).href, summary: 'Verified staging deployment ' + saved.id } };
        break;
      }
      case 'approve_candidate':
        raw = { ...fixed, action: 'approve' };
        break;
      case 'return_for_revision':
        raw = { ...fixed, action: 'request-changes', reason: input.reason?.trim() };
        break;
      case 'delivered': {
        if (!input.listingId || !input.releaseId || !candidate) return { status: 422, reason: 'Review a staged candidate and choose its exact public release.' };
        const route = '/api/v2/platforms/' + encodeURIComponent(input.listingId) + '/releases/' + encodeURIComponent(input.releaseId);
        const response = await toHub(route).catch(() => undefined);
        const rawRelease: unknown = response?.ok && await response.json().catch(() => undefined);
        if (!response?.ok || !validateResponse(contract.api, 'getPlatformRelease', 200, rawRelease).ok) return { status: 503, reason: 'Platfolio could not verify the published release.' };
        const published = rawRelease as Model['Release'];
        if (published.id !== input.releaseId || published.listingId !== input.listingId || published.status !== 'published' ||
            !published.publishedAt || !published.pin.images?.length || deploymentDigest(published.pin.images) !== candidate.digest ||
            (published.pin.sourceCommit && published.pin.sourceCommit !== candidate.commit)) {
          return { status: 409, reason: 'The public release must match the verified candidate images and source.' };
        }
        const publicLink = new URL(route.replace('/api/v2/platforms/', '/marketplace/'), config.hubOrigin).href;
        raw = { ...fixed, action: 'publish', release: { kind: 'published', version: published.version,
          notesUrl: publicLink, commit: candidate.commit, digest: candidate.digest, evidenceUrl: new URL(route, config.hubApiOrigin).href } };
        break;
      }
    }
    const parsed = ProposalDeliveryInputSchema.safeParse(raw);
    if (!parsed.success) return { status: 422, reason: 'Supply the required delivery evidence.' };
    if (replay) {
      const { at: _time, ...prior } = replay;
      return isDeepStrictEqual(prior, parsed.data) ? { status: 200, body: reviewView(item.proposal, item.rank, item.review, item.events, clock()) }
        : { status: 409, reason: 'This request key already refers to a different delivery event.' };
    }
    const issue = deliveryIssue(parsed.data, item.events, item.review.decision === 'accepted', false);
    if (issue) return { status: 409, reason: issue };
    const event = { ...parsed.data, at: clock() };
    if (!await store.saveProposalDelivery(projectId, item.proposal.id, event)) return { status: 409, reason: 'The delivery history changed.' };
    return { status: 200, body: reviewView(item.proposal, item.rank, item.review, [...item.events, event], clock()) };
  });

  return { reads, writes: [decision, delivery] };
}
