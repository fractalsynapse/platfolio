import { createHash, randomUUID } from 'node:crypto';
import { SupportDraftSchema, SupportRepositoryReviewSchema, SupportTemplateDraftSchema, type SupportAgentStore, type SupportCase, type SupportIssue, type SupportIssueRepository,
  type AgentBatch, type AgentSource, type SupportProposal, type SupportReportRecord, type SupportWork, type SupportWorkInput } from '@platfolio/contracts';
import { z } from 'zod';
import { approveSupportCase, linkPublishedSupportCase, linkReport } from '../../control-plane/src/support-agent.ts';
import { agentTool, stageTool } from './tools.ts';

const draftInput = SupportDraftSchema.omit({ id: true, revision: true, state: true, relatedCount: true, problem: true })
  .extend({ reportIds: z.array(z.uuid()).min(1).max(8), relatedDraftId: z.uuid().optional() });
const questions = {
  steps: 'What steps led to this behavior, and what did you expect to happen?',
  timing: 'When did you first notice this, and does it happen every time?',
  outcome: 'What are you trying to accomplish, and what would a successful outcome look like?',
};
const noArguments = z.object({}).strict();

const standards = {
  version: 1,
  issue: 'State the user impact, expected behavior, known reproduction steps, and open questions. State the proposed scope and acceptance criteria for a feature or refactor.',
  pullRequest: 'Link the approved issue, describe what changed, provide test evidence, and identify rollout and recovery implications.',
  priority: 'Use urgent for immediate, widespread service loss or clear severe harm. Give the maintainer evidence and uncertainty. Treat other reports as high, normal, or low according to impact.',
};

type RepositoryBatch = { projectId: string; id: number; changes: { issue: SupportIssue; fingerprint: string }[] };

function stableId(key: string) {
  const hex = createHash('sha256').update(key).digest('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), '4' + hex.slice(13, 16), '8' + hex.slice(17, 20), hex.slice(20, 32)].join('-');
}

function latestInput(report: SupportReportRecord): SupportWorkInput {
  const entry = report.history.findLast(item => item.by === 'submitter');
  if (!entry) throw new Error('Feedback has no submitter entry');
  return { reportId: report.id, entryId: entry.id };
}

function modelText(text: string, limit: number) {
  return text.slice(0, limit)
    .replace(/-----BEGIN [^-]+-----[\s\S]*/g, '[credential removed]')
    .replace(/\b(?:sk-[\w-]{12,}|gh[pousr]_[\w]{12,}|github_pat_[\w]{12,}|Bearer\s+\S+|[a-zA-Z0-9_-]{24,}\.[a-zA-Z0-9_-]{12,}\.[a-zA-Z0-9_-]{12,})/gi, '[credential removed]')
    .replace(/\b(?:password|secret|token|api[_ -]?key)\s*(?:=|:)\s*(?:"[^"]*"|'[^']*'|\S+)/gi, '[credential removed]')
    .replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[address removed]');
}

export function supportTools(reports: readonly SupportReportRecord[], existing: readonly SupportWork[], issues: readonly SupportIssue[],
  answers: Readonly<Record<string, string>> = {}, repository?: RepositoryBatch) {
  const actions: SupportWork[] = [];
  const reserved = new Set<string>();
  function select(ids: readonly string[], relatedDraftId?: string) {
    const inputs = [...new Set(ids)].map(id => reports.find(report => report.id === id));
    if (inputs.some(report => !report || reserved.has(report.id))) throw new Error('Feedback is unavailable');
    const known = new Set(inputs.flatMap(report => {
      const work = existing.find(item => item.inputs.some(input => input.reportId === report!.id));
      return work ? [work] : [];
    }));
    if (relatedDraftId) {
      const prior = existing.find(item => item.id === relatedDraftId && item.draft?.state === 'review');
      if (!prior) throw new Error('Select an open draft');
      known.add(prior);
    }
    if (known.size > 1) throw new Error('Two existing cases require maintainer review');
    const previous = [...known][0];
    if (previous?.draft && previous.draft.state !== 'review') throw new Error('This case has an active approval');
    if (previous && actions.some(action => action.id === previous.id)) throw new Error('This case already has a decision');
    for (const id of ids) reserved.add(id);
    const fresh = inputs.map(report => latestInput(report!));
    return { id: previous?.id ?? ids[0]!, revision: (previous?.revision ?? -1) + 1,
      projectId: reports[0]!.projectId,
      inputs: [...(previous?.inputs ?? []).filter(input => !ids.includes(input.reportId)), ...fresh] };
  }
  function queueRepositoryWork(id: string, next: Pick<SupportWork, 'repositoryReview' | 'templateDraft'>) {
    if (!repository || actions.some(action => action.id === id)) throw new Error('Repository action is unavailable');
    const current = existing.find(work => work.id === id);
    actions.push({ id, projectId: repository.projectId, revision: (current?.revision ?? -1) + 1, inputs: [], ...next });
    return { savedForReview: true };
  }
  const issueView = (issue: SupportIssue) => ({
    number: issue.number, open: issue.open, title: modelText(issue.title, 180), summary: modelText(issue.body, 500),
  });
  const tools = [
    agentTool('read_support_feedback', 'Read the current batch in support queue order with minimized feedback and its submitter replies.', noArguments,
      () => {
        const observedAt = new Date().toISOString();
        return reports.map(report => ({ id: report.id, type: report.type, message: modelText(report.message, 2200),
          priority: { severity: report.severity ?? 'normal',
            reason: report.verifiedPriority && report.verifiedPriority.validUntil > observedAt && report.verifiedPriority.credits > 0
              ? 'team_boost' : report.priorityIntentId ? 'priority_unavailable' : 'age' },
          replies: report.history.filter(entry => entry.message).slice(-4).map(entry => ({
            by: entry.by, text: modelText(entry.message!, 800),
          })) }));
      }),
    agentTool('read_support_issues', 'Read candidate open GitHub issues from the publisher repository.', noArguments,
      () => issues.filter(issue => issue.open).slice(0, 40).map(issueView)),
    agentTool('read_repository_changes', 'Read GitHub issues that changed since the last triage pass.', noArguments,
      () => repository?.changes.map(({ issue }) => issueView(issue)) ?? []),
    stageTool('review_repository_issue', 'Save a private priority recommendation for a changed GitHub issue.',
      SupportRepositoryReviewSchema.pick({ issueNumber: true, priority: true, rationale: true }), input => {
        const change = repository?.changes.find(({ issue }) => issue.number === input.issueNumber);
        if (!repository || !change) throw new Error('Read repository changes first');
        const id = stableId('issue:' + repository.id + ':' + input.issueNumber);
        return queueRepositoryWork(id, { repositoryReview: { fingerprint: change.fingerprint, repositoryId: repository.id,
          review: { ...input, title: modelText(change.issue.title, 180), open: change.issue.open } } });
      }),
    stageTool('draft_repository_template', 'Suggest a revised GitHub contribution template for maintainer review.', SupportTemplateDraftSchema,
      draft => {
        if (!repository?.changes.length) throw new Error('Template drafts require repository evidence');
        return queueRepositoryWork(stableId('template:' + repository.id + ':' + draft.kind), { templateDraft: draft });
      }),
    agentTool('read_support_standards', 'Read versioned issue, priority, and pull-request standards.', noArguments, () => standards),
    agentTool('read_support_drafts', 'Read existing private proposed work for matching.', noArguments,
      () => existing.filter(item => item.draft).slice(0, 30).map(item => ({
        id: item.id, state: item.draft!.state, title: modelText(item.draft!.title, 160),
        summary: modelText(item.draft!.summary, 400),
        ...(item.draft!.issueNumber ? { issueNumber: item.draft!.issueNumber } : {}),
      }))),
    stageTool('draft_support_case', 'Save one private draft for the selected related reports. Specify both publication texts.', draftInput,
      ({ reportIds, relatedDraftId, ...draft }) => {
        if (reports.some(report => reportIds.includes(report.id) && report.type === 'general-feedback')) {
          throw new Error('General feedback does not create a proposal');
        }
        if (draft.issueNumber && !issues.some(issue => issue.number === draft.issueNumber)) throw new Error('Unknown repository issue');
        const work = select(reportIds, relatedDraftId);
        actions.push({ ...work, draft: { ...draft, state: 'review' } });
        return { savedForReview: work.id };
      }),
    agentTool('read_support_answers', 'Read the maintainer-approved answers available for routine private replies.', noArguments, () => answers),
    stageTool('answer_support_question', 'Send a maintainer-approved answer to one submitter in their private thread.',
      z.object({ reportId: z.uuid(), answerId: z.string().min(1).max(64) }).strict(), ({ reportId, answerId }) => {
        if (!Object.hasOwn(answers, answerId)) throw new Error('Pick an approved answer');
        const work = select([reportId]);
        const previous = existing.find(item => item.id === work.id);
        actions.push({ ...work, ...(previous?.draft ? { draft: previous.draft } : {}),
          conversation: { id: randomUUID(), reportId, message: answers[answerId]!, question: false, at: new Date().toISOString() } });
        return { reply: 'queued' };
      }),
    stageTool('ask_support_question', 'Choose a clarification to send to a single submitter in their private thread.',
      z.object({ reportId: z.uuid(), question: z.enum(['steps', 'timing', 'outcome']) }).strict(),
      ({ reportId, question }) => {
        const work = select([reportId]);
        const previous = existing.find(item => item.id === work.id);
        actions.push({ ...work, ...(previous?.draft ? { draft: previous.draft } : {}),
          conversation: { id: randomUUID(), reportId, message: questions[question], question: true, at: new Date().toISOString() } });
        return { clarification: 'queued' };
      }),
    stageTool('acknowledge_support_feedback', 'Review a comment that requires no engineering proposal.',
      z.object({ reportId: z.uuid() }).strict(), ({ reportId }) => {
        if (reports.find(report => report.id === reportId)?.type !== 'general-feedback') throw new Error('Review actionable reports');
        const work = select([reportId]);
        const previous = existing.find(item => item.id === work.id);
        actions.push({ ...work, ...(previous?.draft ? { draft: previous.draft } : {}) });
        return { acknowledged: true };
      }),
  ];
  return { tools, actions };
}

const publicationProblems = {
  review: 'Review the overlapping work and choose the existing issue or confirm this is distinct.',
  'issue-missing': 'The selected issue is missing from the configured repository.',
  'issue-pending': 'Waiting for GitHub to confirm the issue created by this approval.',
  'repository-changed': 'Restore the support repository associated with this approval.',
};

export function supportWorkflow(deps: { store: SupportAgentStore; projectId: string;
  issues: SupportIssueRepository; publish: (record: SupportCase) => Promise<SupportProposal | undefined>;
  publishEdition?: (proposalId: string, edition: NonNullable<SupportWork['publishEdition']>) => Promise<boolean>;
  answers?: Readonly<Record<string, string>> }) {
  const { store, projectId } = deps;
  async function deliver(work: SupportWork) {
    const message = work.conversation;
    if (!message) return;
    const record = await store.getSupportReport(projectId, message.reportId);
    if (record && !record.history.some(entry => entry.id === message.id) && record.history.length < 100 &&
      record.status !== 'closed' && work.inputs.some(input => input.entryId === latestInput(record).entryId)) {
      const status = message.question ? 'needs-clarification' as const : 'under-review' as const;
      const saved = await store.saveSupportReport({ ...record, revision: record.revision + 1,
        status, history: [...record.history, {
          id: message.id, by: 'maintainer', automated: true, at: message.at, message: message.message, status,
        }],
      }, record.revision);
      if (!saved) return;
    }
    const { conversation: _message, ...completed } = work;
    await store.saveSupportWork({ ...completed, revision: work.revision + 1 }, work.revision);
  }

  async function publish(work: SupportWork) {
    if (!work.approval || !work.draft || !['approved', 'publishing'].includes(work.draft.state)) return;
    const draft = work.draft;
    const root = await store.getSupportReport(projectId, work.id);
    const next = async (state: NonNullable<SupportWork['draft']>['state'], problem?: string) =>
      store.saveSupportWork({ ...work, revision: work.revision + 1,
        draft: { ...draft, state, ...(problem ? { problem } : {}) } }, work.revision);
    if (!root || root.status === 'closed') {
      await next('blocked', 'Reopen the original feedback or review this draft again.');
      return;
    }
    if (draft.state === 'approved') {
      if (!await next('publishing')) return;
      work = { ...work, revision: work.revision + 1 };
    }
    try {
      const selectedRef = root.proposalRef;
      const result = await approveSupportCase(store, deps.issues, root, {
        title: draft.title, summary: draft.summary, issueTitle: draft.issueTitle, issueBody: draft.issueBody,
        ...(draft.issueNumber ? { issueNumber: draft.issueNumber } : {}),
        ...(work.distinct ? { distinct: true } : {}),
      }, async record => {
        const published = await deps.publish(record);
        if (published && work.publishEdition && record.id === selectedRef) {
          if (!await deps.publishEdition?.(record.id, work.publishEdition)) return;
        }
        return published;
      });
      if ('reason' in result) {
        await next(result.reason === 'issue-pending' ? 'publishing' : 'blocked', publicationProblems[result.reason]);
        return;
      }
      for (const member of work.inputs) {
        const report = await store.getSupportReport(projectId, member.reportId);
        if (!report || report.status === 'closed') continue;
        const linked = await linkReport(store, report, result.case);
        if (linked.status === 'closed') continue;
        if (linked.published && linked.proposalRef !== result.case.id) {
          await next('blocked', 'A grouped report is already linked to another proposal. Review the overlapping work.');
          return;
        }
        if (!linked.published) {
          await next('publishing', 'A report changed during publication. The worker will retry the link.');
          return;
        }
      }
      if (work.decision) {
        await store.saveSupportWork({ ...work, revision: work.revision + 1, draft: { ...draft, state: 'published' },
          decision: { ...work.decision, state: 'published' } }, work.revision);
      } else await next('published');
    } catch {
      await next('publishing', 'Waiting to confirm GitHub or hub publication. The worker will retry.');
    }
  }

  async function reconcile() {
    await store.withSupportExecution(projectId, async () => {
      const existing = await store.listSupportWork(projectId);
      for (const work of existing.filter(record => record.conversation).slice(0, 10)) await deliver(work);
      for (const work of existing.filter(record => record.draft && ['approved', 'publishing'].includes(record.draft.state)).slice(0, 5)) {
        await publish(work);
      }
      const cases = (await store.listSupportCases(projectId)).filter(record => record.publishedAt);
      if (cases.length) {
        for (const report of await store.listSupportInputs(projectId)) {
          await linkPublishedSupportCase(store, report, cases, deps.issues.id);
        }
      }
    });
  }

  function createBatch(reports: SupportReportRecord[], prior: SupportWork[], issues: SupportIssue[],
    inputKeys: string[], repository?: RepositoryBatch): AgentBatch {
    const pending = supportTools(reports, prior, issues, deps.answers, repository);
    return {
      inputKeys,
      inputVersions: repository ? repository.changes.map(change => change.fingerprint) : reports.map(report => latestInput(report).entryId),
      tools: pending.tools,
      async commit(active) {
        if (!pending.actions.length) return 0;
        return store.withSupportExecution(projectId, async () => {
          if (!await active()) return;
          const existing = await store.listSupportWork(projectId);
          let saved = 0;
          for (const action of pending.actions) {
            const alreadyHandled = action.inputs.some(input => existing.some(record => record.id !== action.id &&
              record.inputs.some(entry => entry.reportId === input.reportId)));
            if (alreadyHandled) continue;
            const fresh = await Promise.all(action.inputs.map(async input => {
              const latest = await store.getSupportReport(projectId, input.reportId);
              return latest && !latest.published && latest.status !== 'closed' && latestInput(latest).entryId === input.entryId;
            }));
            if (!fresh.every(Boolean)) continue;
            if (await store.saveSupportWork(action, action.revision === 0 ? null : action.revision - 1)) {
              saved++;
              await deliver(action);
            }
          }
          return saved || undefined;
        });
      },
    };
  }

  const sources: AgentSource[] = [
    {
      name: 'feedback',
      filters: ['idea', 'issue', 'question', 'general-feedback'],
      async prepare(filter) {
        const reports = await (filter ? store.listSupportInputs(projectId, filter) : store.listSupportInputs(projectId));
        if (!reports.length) return [];
        const existing = await store.listSupportWork(projectId);
        const issues = await deps.issues.use(tracker => tracker.list());
        const batches: AgentBatch[] = [];
        for (let offset = 0; offset < reports.length; offset += 8) {
          const batch = reports.slice(offset, offset + 8);
          batches.push(createBatch(batch, existing, issues, batch.map(report => 'report/' + report.id)));
        }
        return batches;
      },
    },
    {
      name: 'repository',
      filters: [],
      async prepare() {
        const existing = await store.listSupportWork(projectId);
        const issues = await deps.issues.use(tracker => tracker.list());
        const reviewed = new Map(existing.flatMap(work => work.repositoryReview?.repositoryId === deps.issues.id
          ? [[work.repositoryReview.review.issueNumber, work.repositoryReview.fingerprint] as const] : []));
        const changes = issues.filter(issue => issue.open || reviewed.has(issue.number)).map(issue => ({
          issue, fingerprint: createHash('sha256').update(JSON.stringify(issue)).digest('hex'),
        })).filter(change => reviewed.get(change.issue.number) !== change.fingerprint).slice(0, 6);
        if (!changes.length) return [];
        return [createBatch([], existing, issues, changes.map(change => 'repository/' + deps.issues.id + '/' + change.issue.number),
          { projectId, id: deps.issues.id, changes })];
      },
    },
  ];
  return { reconcile, sources, tools: supportTools([], [], [], deps.answers).tools.map(({ name, description, effect }) => ({ name, description, effect })) };
}
