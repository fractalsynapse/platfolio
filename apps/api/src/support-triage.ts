import { createHash } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { compareSupportQueue, type SupportReportRecord } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';
import type { SupportConfig } from '@platfolio/workspaces/support-config';
import { downloadSupportFile } from './feedback-download.ts';
import { identifyOperator } from './operator.ts';
import { productProblem } from './product-problem.ts';
import { operationPath } from './public-operations.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import type { Groups } from './public-operations.ts';

type Schemas = components['schemas'];
const states = {
  received: 'received', 'needs-clarification': 'clarification_needed', 'under-review': 'under_review',
  proposed: 'proposed', closed: 'closed',
} as const;

export function reportView(record: SupportReportRecord): Schemas['Feedback'] {
  return {
    id: record.id, kind: record.productKind ?? (record.type === 'general-feedback' ? 'other' : record.type),
    ...(record.stagedAttachments?.length ? { attachments: record.stagedAttachments } : {}),
    status: states[record.status], message: record.message, createdAt: record.submittedAt,
    context: { origin: record.site, path: record.path }, ...(record.published ? { proposalId: record.proposalRef } : {}),
    threadLastUpdatedAt: record.history.at(-1)?.at ?? record.submittedAt,
  };
}

function triageView(record: SupportReportRecord, at: string): Schemas['TriageReport'] {
  const report = reportView(record);
  if (!['received', 'under_review'].includes(report.status)) return { report };
  const active = record.verifiedPriority && record.verifiedPriority.validUntil > at && record.verifiedPriority.credits > 0;
  return { report, priority: { severity: record.severity ?? 'normal', readySince: record.submittedAt,
    observedAt: at, reason: active ? 'team_boost' : record.priorityIntentId ? 'priority_unavailable' : 'age' } };
}

export function entryView(entry: SupportReportRecord['history'][number]): Schemas['ThreadMessage'] {
  return { id: entry.id, authorKind: entry.automated ? 'support_agent' : entry.by === 'maintainer' ? 'maintainer' : 'reporter',
    message: entry.message!, createdAt: entry.at };
}

export function bindSupportTriage(contract: ProductContract, context: KernelContext, config?: SupportConfig) {
  if (config?.role !== 'private') return { reads: [], writes: [] };
  const { store } = context;
  async function canReview(personId: string, path: Groups['path']) {
    if (path.projectId !== config!.id) return false;
    const teamId = String(path.teamId);
    const [team, membership] = await Promise.all([store.getTeam(teamId), store.getTeamMember(teamId, personId)]);
    return team.ok && team.value.name === config!.team && membership.ok && membership.value.role === 'owner';
  }

  const report = async (personId: string, path: Groups['path']) => await canReview(personId, path)
    ? store.getSupportReport(config.id, String(path.reportId)) : undefined;
  const reads = [
    bindOperatorReader(contract, context, 'listTriageReports', async (personId, { path, query }) => {
      if (!await canReview(personId, path)) return { status: 404 };
      const at = new Date().toISOString();
      const filtered = (await store.listSupportReports(config.id)).map(row => ({ id: row.id, row, view: triageView(row, at) }))
        .filter(({ view }) => !query.state || query.state === view.report.status)
        .sort((a, b) => Number(Boolean(b.view.priority)) - Number(Boolean(a.view.priority)) || compareSupportQueue(a.row, b.row, at));
      const rules = ['triage', config.id, path.teamId, query.state ?? null];
      const page = paginateById(filtered, Number(query.limit ?? 30), typeof query.cursor === 'string' ? query.cursor : undefined, rules);
      return { status: 200, body: { ...page, items: page.items.map(({ view }) => view) } };
    }),
    bindOperatorReader(contract, context, 'getTriageReport', async (personId, { path }) => {
      const row = await report(personId, path);
      return row ? { status: 200, body: triageView(row, new Date().toISOString()) } : { status: 404 };
    }),
    bindOperatorReader(contract, context, 'listTriageMessages', async (personId, { path, query }) => {
      const row = await report(personId, path);
      if (!row) return { status: 404 };
      const items = row.history.filter(entry => entry.message).map(entryView);
      return { status: 200, body: paginateById(items, Number(query.limit ?? 30),
        typeof query.cursor === 'string' ? query.cursor : undefined, ['triage-messages', config.id, path.teamId, row.id]) };
    }),
  ];

  const send = bindProtectedOperation(contract, context, 'sendClarification', async ({ operator, path, headers, body }) => {
    const row = await report(operator.person.id, path);
    if (!row) return { status: 404 };
    const input = body as Schemas['SupportMaintainerMessage'];
    const message = input.message.trim();
    if (!message || message.length > 4000) return { status: 422, reason: 'Enter a message of up to 4,000 characters.' };
    const hex = createHash('sha256').update(JSON.stringify([config.id, row.id, headers.get('Idempotency-Key')])).digest('hex');
    const id = hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-5' + hex.slice(13, 16) + '-8' + hex.slice(17, 20) + '-' + hex.slice(20, 32);
    const status = input.kind === 'clarification' ? 'needs-clarification' : 'under-review';
    const existing = row.history.find(entry => entry.id === id);
    if (existing) return existing.by === 'maintainer' && existing.status === status && existing.message === message
      ? { status: 201, body: entryView(existing) } : { status: 409 };
    if (row.status === 'closed' || row.published || row.history.length >= 100) return { status: 409 };
    const entry = { id, message, status, by: 'maintainer', at: new Date().toISOString() } as const;
    const saved = await store.saveSupportReport({ ...row, status, history: [...row.history, entry], revision: row.revision + 1 }, row.revision);
    return saved ? { status: 201, body: entryView(entry) } : { status: 409 };
  });

  const triage = bindProtectedOperation(contract, context, 'triageFeedback', async ({ operator, path, headers, body }) => {
    const row = await report(operator.person.id, path);
    if (!row) return { status: 404 };
    const input = body as Schemas['TriageWrite'];
    if (input.decision === 'mark_duplicate' ? !input.duplicateOf : input.duplicateOf) return { status: 422, reason: 'Choose the canonical feedback for a duplicate.' };
    const key = createHash('sha256').update(headers.get('Idempotency-Key')!).digest('hex');
    const command = createHash('sha256').update(JSON.stringify([input.decision, input.reason?.trim(), input.duplicateOf])).digest('hex');
    const prior = row.triageActions?.[key];
    if (prior) return prior === command ? { status: 200, body: reportView(row) } : { status: 409 };
    if (row.published || row.history.length >= 100 || (input.decision === 'reopen') !== (row.status === 'closed')) {
      return { status: 409, reason: 'Reload the current feedback state before reviewing it.' };
    }
    const duplicate = input.duplicateOf && await store.getSupportReport(config.id, input.duplicateOf);
    if (input.duplicateOf && (!duplicate || duplicate.id === row.id || duplicate.status === 'closed' || duplicate.duplicateOfReportId)) {
      return { status: 404 };
    }
    const status = input.decision === 'reopen' ? 'received' : input.decision === 'acknowledge' ? 'under-review' : 'closed';
    const at = new Date().toISOString();
    const { duplicateOfReportId: _priorDuplicate, ...record } = row;
    const next: SupportReportRecord = { ...record, status, revision: row.revision + 1,
      triageActions: { ...row.triageActions, [key]: command },
      ...(duplicate ? { duplicateOfReportId: duplicate.id } : {}),
      ...(input.reason?.trim() ? { triageNote: input.reason.trim() } : {}),
      // Only a separate substantive response consumes reserved credits.
      history: [...row.history, { id: crypto.randomUUID(), status, by: 'maintainer', at }],
    };
    if (!await store.saveSupportReport(next, row.revision)) return { status: 409 };
    return { status: 200, body: reportView(next) };
  });

  const attachment = contract.operations.get('getTriageAttachment')!;
  const files = {
    method: attachment.method, path: operationPath(contract.base, attachment),
    async request(request: Request, params: Groups) {
      const identity = await identifyOperator(context, request);
      if (identity.status !== 200) return productProblem(identity.status);
      const reportId = String(params.path.reportId);
      const attachmentId = String(params.path.attachmentId);
      if (![reportId, attachmentId].every(id => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))) return productProblem(404);
      if (!await canReview(identity.operator.person.id, params.path)) return productProblem(404);
      const file = await store.getSupportFile(config.id, reportId.toLowerCase(), attachmentId.toLowerCase());
      return file ? downloadSupportFile(file) : productProblem(404);
    },
  };
  return { reads, writes: [send, triage, files] };
}
