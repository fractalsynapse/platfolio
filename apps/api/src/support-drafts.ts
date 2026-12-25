import { linkReport } from '../../control-plane/src/support-agent.ts';
import { createHash, randomUUID } from 'node:crypto';
import { paginateById, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { PublicProposalEditionReceiptSchema, reviewedProposalSections, supportInputId, type SupportWork } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';
import type { SupportConfig } from '@platfolio/workspaces/support-config';
import type { StoredWorkspaceReview } from '../../../packages/contracts/src/workspace-review.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { Groups } from './public-operations.ts';

type Model = components['schemas'];
export type SupportDraftReview = {
  kind: 'support-draft'; plan: Model['Plan']; command: Model['ProposalDecision'];
};
const missing = { status: 404 } as const;
const stale = { status: 409, reason: 'The feedback or draft changed. Reload and review its current revision.' } as const;
const unavailable = { status: 503, reason: 'Proposal publication is temporarily unavailable. Retry this approval.' } as const;
const hash = (input: unknown) => createHash('sha256').update(JSON.stringify(input)).digest('hex');
const tag = (work: SupportWork) => '"' + work.id + ':' + work.revision + '"';

type Config = Extract<SupportConfig, { role: 'private' }>;

export function bindSupportDrafts(contract: ProductContract, context: KernelContext, config: Config,
  installationId: string, siteOrigin: string, workerEnabled: boolean, fetchProvider = fetch) {
  const { store } = context;
  const projectId = config.id;

  async function allowed(personId: string, path: Groups['path']) {
    const teamId = String(path.teamId);
    if (path.projectId !== projectId) return;
    const [team, member] = await Promise.all([store.getTeam(teamId), store.getTeamMember(teamId, personId)]);
    if (team.ok && team.value.name === config.team && member.ok && member.value.role === 'owner') return team.value;
  }
  async function readable(review: SupportDraftReview, personId: string, teamId: string) {
    return review.plan.scope.installationId === installationId && review.plan.scope.teamId === teamId &&
      Boolean(await allowed(personId, { teamId, projectId }));
  }

  const works = () => store.listSupportWork(projectId);
  async function view(work: SupportWork): Promise<Model['ProposalDraft']> {
    const reports = await Promise.all(work.inputs.map(input => store.getSupportReport(projectId, input.reportId)));
    const publicId = reports.find(report => report?.published)?.proposalRef;
    const content = work.productDraft ?? {
      title: work.draft!.title, problem: work.draft!.summary, outcome: work.draft!.issueBody,
      feedbackIds: work.inputs.map(item => item.reportId), evidenceIds: [],
      ...(work.draft!.issueNumber ? { existingIssue: String(work.draft!.issueNumber) } : {}),
    };
    const state = work.decision?.state ?? (work.draft?.state === 'published' ? 'published'
      : ['approved', 'publishing'].includes(work.draft?.state ?? '') ? 'approved_local'
      : work.draft && !work.productDraft ? 'awaiting_review' : 'draft');
    return { id: work.id, revision: work.revision, status: state, content, ...(publicId ? { publicProposalId: publicId } : {}) };
  }

  const reads = [
    bindOperatorReader(contract, context, 'listProposalDrafts', async (personId, { path, query }) => {
      if (!await allowed(personId, path)) return missing;
      const current = (await works()).filter(item => item.draft);
      current.sort((a, b) => a.id.localeCompare(b.id));
      const page = paginateById(current, Number(query.limit ?? 30), typeof query.cursor === 'string' ? query.cursor : undefined,
        ['support-drafts', projectId, path.teamId]);
      return { status: 200, body: { ...page, items: await Promise.all(page.items.map(view)) } };
    }),
    bindOperatorReader(contract, context, 'getProposalDraft', async (personId, { path }) => {
      if (!await allowed(personId, path)) return missing;
      const item = (await works()).find(item => item.id === path.draftId && item.draft);
      return item ? { status: 200, etag: tag(item), body: await view(item) } : missing;
    }),
  ];

  const drafts = (['draftProposal', 'reviseProposalDraft'] as const).map(name =>
    bindProtectedOperation(contract, context, name, async ({ operator, path, headers, body }) => {
      const team = await allowed(operator.person.id, path);
      if (!team) return missing;
      const input = body as Model['ProposalWrite'];
      const title = input.title.trim(), problem = input.problem.trim(), outcome = input.outcome.trim();
      const feedbackIds = [...new Set(input.feedbackIds)];
      const existingIssue = input.existingIssue && Number(input.existingIssue);
      if (!title || !problem || !outcome || !feedbackIds.length || existingIssue && !Number.isSafeInteger(existingIssue) ||
          input.existingIssue && (!existingIssue || existingIssue <= 0)) {
        return { status: 422, reason: 'Provide a title, problem, outcome, and at least one report. Enter the existing issue number if known.' };
      }
      const key = hash([operator.person.id, headers.get('Idempotency-Key')]);
      const digest = hash([name, path.draftId ?? null, headers.get('If-Match'), input]);
      return await store.withSupportExecution(projectId, async () => {
        const current = await works();
        const prior = name === 'draftProposal' ? current.find(item => item.id === feedbackIds[0]) : current.find(item => item.id === path.draftId);
        const rootId = prior?.id ?? feedbackIds[0]!;
        const location = '/dashboard/teams/' + encodeURIComponent(team.name) + '/support/' + projectId + '/drafts/' + rootId;
        if (prior?.draftRequests?.[key]) return prior.draftRequests[key] === digest
          ? { status: name === 'draftProposal' ? 201 as const : 200 as const, body: await view(prior), location, etag: tag(prior) } : stale;
        if (name === 'reviseProposalDraft' && !prior?.draft) return missing;
        if (name === 'draftProposal' && prior?.draft || prior?.draft && ['approved', 'publishing', 'published'].includes(prior.draft.state)) return stale;
        if (name === 'reviseProposalDraft' && tag(prior!) !== headers.get('If-Match')) return { status: 412 as const };
        if (!feedbackIds.includes(rootId) || current.some(item => item.id !== rootId && item.draft &&
          item.inputs.some(link => feedbackIds.includes(link.reportId)))) return stale;
        const reports = await Promise.all(feedbackIds.map(id => store.getSupportReport(projectId, id)));
        const valid = reports.filter(report => report && report.type !== 'general-feedback' && !report.published && report.status !== 'closed' && supportInputId(report));
        if (valid.length !== feedbackIds.length) return missing;
        if (input.evidenceIds.some(id => !valid.some(report => report?.stagedAttachments?.some(file => file.id === id)))) return missing;
        if ((prior?.revision ?? 0) >= 2_147_483_646 || Object.keys(prior?.draftRequests ?? {}).length >= 250) return stale;
        const draft: SupportWork = { ...prior, projectId, id: rootId, revision: prior ? prior.revision + 1 : 0,
          productDraft: { ...input, title, problem, outcome, feedbackIds },
          draftRequests: { ...prior?.draftRequests, [key]: digest },
          inputs: valid.map(item => ({ reportId: item!.id, entryId: supportInputId(item!)! })),
          draft: { state: 'review', kind: valid[0]!.type === 'issue' ? 'bug' : 'feature', priority: prior?.draft?.priority ?? 'normal',
            rationale: 'Maintainer draft', title, summary: problem.slice(0, 2000), issueTitle: title, issueBody: (problem + '\n\n' + outcome).slice(0, 4000),
            ...(existingIssue ? { issueNumber: existingIssue } : {}) },
        };
        delete draft.decision;
        delete draft.approval;
        delete draft.publishEdition;
        if (!await store.saveSupportWork(draft, prior?.revision ?? null)) return stale;
        return { status: name === 'draftProposal' ? 201 as const : 200 as const, body: await view(draft), location, etag: tag(draft) };
      }) ?? unavailable;
    }));

  function hub(path: string, init?: RequestInit) {
    return fetchProvider(new URL(path, config.hubApiOrigin), { ...init, redirect: 'error', signal: AbortSignal.timeout(8000) });
  }
  async function latestEdition(proposalId: string) {
    const response = await hub('/api/v2/proposals/' + encodeURIComponent(proposalId)).catch(() => undefined);
    const value: unknown = response?.ok && await response.json().catch(() => undefined);
    if (response?.ok && validateResponse(contract.api, 'getProposal', 200, value).ok) return value as Model['Proposal'];
  }
  function projection(command: Model['ProposalDecision'], id: string, expectedRevision: number, title: string) {
    return { id, expectedRevision, title, summary: command.publicSummary!.trim(),
      document: command.publicDocument!.trim(), topic: command.publicTopic, changeNote: command.publicChangeNote!.trim() };
  }

  const decision = bindProtectedOperation(contract, context, 'planProposalDecision', async ({ operator, path, headers, body }) => {
    const team = await allowed(operator.person.id, path);
    if (!team) return missing;
    const actor = operator.person.id;
    const command = body as Model['ProposalDecision'];
    const requestKey = hash(headers.get('Idempotency-Key'));
    const intentDigest = hash(['support-draft', installationId, projectId, command]);
    const prior = await store.findWorkspaceReviewByRequest(team.id, actor, requestKey);
    if (prior) {
      const review = prior.document as SupportDraftReview;
      return review.kind === 'support-draft' && prior.intentDigest === intentDigest
        ? { status: 201, body: review.plan, location: review.plan.review!.href } : stale;
    }
    const item = (await works()).find(row => row.id === command.draftId && row.draft);
    if (!item?.draft) return missing;
    if (item.revision !== command.revision) return stale;
    const publicWrite = command.disposition === 'publish_for_voting' || command.disposition === 'revise_public';
    if (publicWrite && (!command.publicSummary?.trim() || !command.publicChangeNote?.trim() ||
        !command.publicDocument || !reviewedProposalSections(command.publicDocument) ||
        !/^[a-z0-9][a-z0-9-]{0,62}$/.test(command.publicTopic ?? ''))) {
      return { status: 422, reason: 'Review the public summary and supply Problem, Proposed outcome and Acceptance criteria sections.' };
    }
    if (command.disposition === 'publish_for_voting' && (!workerEnabled || !['review', 'blocked'].includes(item.draft.state))) {
      return { status: 409, reason: 'A scoped support worker and a reviewable draft are required to link the verified GitHub issue.' };
    }
    if (command.disposition === 'revise_public' && (await view(item)).publicProposalId !== command.canonicalProposalId) return stale;
    if (command.disposition === 'merge' && !command.canonicalProposalId) return { status: 422, reason: 'Choose the canonical proposal.' };
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    const digest = 'sha256:' + hash([intentDigest, id, expiresAt]);
    const plan: Model['Plan'] = { id, digest, scope: { installationId, teamId: team.id }, approval: 'human', expiresAt,
      blockers: [], action: 'review_proposal_' + command.disposition,
      changes: [item.draft.title, command.disposition.replaceAll('_', ' ')], proposalDecision: command,
      review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href },
      evidence: [{ source: 'platfolio', freshness: 'current', link: { rel: 'draft', href:
        new URL('/dashboard/teams/' + encodeURIComponent(team.name) + '/support/' + projectId + '/drafts/' + item.id, siteOrigin).href } }],
    };
    const document: SupportDraftReview = { kind: 'support-draft', plan, command };
    const saved = await store.reserveWorkspaceReview({ id, actorId: actor, teamId: team.id, requestKey, intentDigest, digest, expiresAt, document });
    if (!saved) return stale;
    const reviewed = (saved.document as SupportDraftReview).plan;
    return { status: 201, body: reviewed, location: reviewed.review!.href };
  });

  async function observe(review: SupportDraftReview, saved: StoredWorkspaceReview) {
    if (!saved.completedAt || !await readable(review, saved.actorId, saved.teamId)) return;
    const operation: Model['Operation'] = {
      id: saved.id, planId: saved.id, scope: review.plan.scope, action: review.plan.action, state: 'succeeded',
      createdAt: saved.completedAt, updatedAt: saved.completedAt, blockers: [], evidence: review.plan.evidence!,
      link: { rel: 'operation', href: new URL('/dashboard/operations/' + saved.id, siteOrigin).href },
    };
    return { status: 202 as const, body: operation, location: operation.link.href };
  }

  async function apply(review: SupportDraftReview, saved: StoredWorkspaceReview, approvalId: string) {
    if (!await readable(review, saved.actorId, saved.teamId)) return missing;
    if (saved.completedAt) return await observe(review, saved) ?? missing;
    if (approvalId !== saved.approvalId || Date.parse(saved.expiresAt) <= Date.now()) return stale;
    const { command } = review;
    const result = await store.withSupportExecution(projectId, async () => {
      const item = (await works()).find(row => row.id === command.draftId);
      if (!item?.draft) return missing;
      if (item.decision?.id === saved.id) return { status: 200 as const };
      if (item.revision !== command.revision || (command.disposition !== 'revise_public' && command.disposition !== 'merge' &&
          ['approved', 'publishing', 'published'].includes(item.draft.state))) return stale;
      const next: SupportWork = { ...item, revision: item.revision + 1, approval: { personId: saved.actorId,
        draftRevision: item.revision, at: new Date().toISOString() } };
      if (command.disposition === 'publish_for_voting') {
        if (!workerEnabled) return unavailable;
        const reports = await Promise.all(item.inputs.map(input => store.getSupportReport(projectId, input.reportId)));
        if (reports.some((report, index) => !report || report.status === 'closed' || report.published || supportInputId(report) !== item.inputs[index]?.entryId)) return stale;
        next.publishEdition = projection(command, saved.id, 0, item.draft.title);
        next.draft = { ...item.draft, state: 'approved', summary: command.publicSummary!.slice(0, 2000) };
        next.decision = { id: saved.id, state: 'approved_local' };
      } else if (command.disposition === 'revise_public') {
        const canonical = command.canonicalProposalId!;
        if ((await view(item)).publicProposalId !== canonical) return stale;
        const publicProposal = await latestEdition(canonical);
        if (!publicProposal) return unavailable;
        if (publicProposal.currentEditionId !== command.expectedPublicEditionId && publicProposal.currentEditionId !== saved.id) return stale;
        if (publicProposal.currentEditionId !== saved.id) {
          const listed = await hub('/api/v2/proposals/' + encodeURIComponent(canonical) + '/revisions?limit=1').catch(() => undefined);
          const raw: unknown = listed?.ok && await listed.json().catch(() => undefined);
          if (!listed?.ok || !validateResponse(contract.api, 'listProposalRevisions', 200, raw).ok) return unavailable;
          const revision = (raw as { items: { id: string; revision: number }[] }).items[0];
          if (!revision || revision.id !== command.expectedPublicEditionId) return stale;
          const edition = projection(command, saved.id, revision.revision, item.draft.title);
          const confirmed = await hub('/api/v1/support/proposals/' + encodeURIComponent(canonical) + '/editions', {
            method: 'PUT', headers: { Authorization: 'Bearer ' + config.publisherKey, 'Content-Type': 'application/json' }, body: JSON.stringify(edition),
          }).catch(() => undefined);
          if (confirmed?.status === 409) return stale;
          const receipt = confirmed?.ok && PublicProposalEditionReceiptSchema.safeParse(await confirmed.json().catch(() => undefined)).data;
          if (!receipt || receipt.id !== saved.id || receipt.revision !== revision.revision + 1) return unavailable;
        }
        next.decision = { id: saved.id, state: 'published' };
      } else if (command.disposition === 'merge') {
        const canonical = command.canonicalProposalId!;
        const linked = (await store.listSupportCases(projectId)).find(record => record.id === canonical && record.publishedAt && record.issue.state === 'linked');
        if (!linked || !['review', 'blocked'].includes(item.draft.state)) return stale;
        for (const member of item.inputs) {
          const report = await store.getSupportReport(projectId, member.reportId);
          if (!report || report.status === 'closed' || report.published && report.proposalRef !== canonical || supportInputId(report) !== member.entryId) return stale;
          const updated = await linkReport(store, report, linked);
          if (!updated.published || updated.proposalRef !== canonical) return stale;
        }
        next.draft = { ...item.draft, state: 'published' };
        next.decision = { id: saved.id, state: 'published' };
      } else {
        const state = { approve_local: 'approved_local', defer: 'deferred', close: 'closed' } as const;
        next.decision = { id: saved.id, state: state[command.disposition] };
      }
      return await store.saveSupportWork(next, item.revision) ? { status: 200 as const } : stale;
    });
    if (!result || result.status !== 200) return result ?? unavailable;
    const completed = await store.completeWorkspaceReview(saved.id, saved.actorId, approvalId, new Date().toISOString());
    return completed && await observe(review, completed) || unavailable;
  }

  return { reads, writes: [...drafts, decision], readable, apply, observe };
}
