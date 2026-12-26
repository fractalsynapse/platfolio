import { supportHostOrigins } from '../../control-plane/src/support-handoffs.ts';
import { createHash, randomUUID } from 'node:crypto';
import { paginateById, InvalidCursor, validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { feedbackFileLimit, type StagedSupportFile, type SupportReportRecord } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';
import type { SupportConfig } from '@platfolio/workspaces/support-config';
import { downloadSupportFile } from './feedback-download.ts';
import { productProblem } from './product-problem.ts';
import { declaredParameters, operationPath, validateParameters, type Groups } from './public-operations.ts';
import { entryView, reportView } from './support-triage.ts';

type Model = components['schemas'];
export const supportRecordId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const hash = (data: string) => createHash('sha256').update(data).digest('hex');
function recordId(parts: unknown[]) {
  const h = hash(JSON.stringify(parts));
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-5' + h.slice(13, 16) + '-8' + h.slice(17, 20) + '-' + h.slice(20, 32);
}

function acceptedMedia(file: File, bytes: Uint8Array, screenshot: boolean): StagedSupportFile['mediaType'] | undefined {
  if (file.type === 'image/png' && Buffer.from(bytes.subarray(0, 8)).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (screenshot) return;
  if (file.type === 'image/jpeg' && Buffer.from(bytes.subarray(0, 3)).equals(Buffer.from([255, 216, 255]))) return 'image/jpeg';
  if (file.type !== 'text/plain') return;
  try {
    if (!new TextDecoder('utf-8', { fatal: true }).decode(bytes).includes('\0')) return 'text/plain';
  } catch { return; }
}

export function bindFeedbackReporter(contract: ProductContract, context: KernelContext, config?: SupportConfig, fetchProvider = fetch) {
  if (config?.role !== 'private') return { routes: [], upload: [] };
  const projectId = config.id;
  const { store } = context;

  type Session = { projectId: string; reporter: string; origin: string };
  type Call = (request: Request, params: Groups, session: Session, key?: string) => Promise<Response>;
  function route(name: string, call: Call) {
    const operation = contract.operations.get(name)!;
    const parameters = declaredParameters(contract.api, operation).filter(parameter => parameter.in !== 'header');
    return { method: operation.method, path: operationPath(contract.base, operation),
      async request(request: Request, raw: Groups) {
        const auth = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('Authorization') ?? '');
        if (!auth) return productProblem(401);
        try {
          if (raw.path.projectId !== projectId) return productProblem(404);
          const grant = await store.readSupportGrant({ projectId, purpose: 'session', digest: hash(auth[1]!) }, new Date().toISOString());
          if (!grant || !(await supportHostOrigins(context, config!)).origins.includes(grant.origin)) return productProblem(401);
          const params = validateParameters(contract.api, parameters, raw);
          if (!params.valid) return productProblem(400);
          const key = request.headers.get('Idempotency-Key') ?? undefined;
          if (operation.method !== 'GET' && (!key || !/^[ -~]{16,160}$/.test(key))) return productProblem(400);
          if (params.input.path.reportId && !supportRecordId.test(String(params.input.path.reportId))) return productProblem(404);
          return await call(request, params.input, { projectId, reporter: grant.reporter, origin: grant.origin }, key);
        } catch (error) {
          if (error instanceof InvalidCursor) return productProblem(400);
          return productProblem(503);
        }
      },
    };
  }

  function reply(name: string, status: 200 | 201, data: object, location?: string) {
    return validateResponse(contract.api, name, status, data).ok ? Response.json(data, { status,
      headers: { 'Cache-Control': 'private, no-store', ...(location ? { Location: location } : {}) } }) : productProblem(503);
  }

  async function ownReport(params: Groups, session: Session) {
    const row = await store.getSupportReport(projectId, String(params.path.reportId).toLowerCase());
    return row?.reporter === session.reporter && row.site === session.origin ? row : undefined;
  }

  const upload = route('uploadFeedbackAttachment', async (request, _params, session, key) => {
    if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('multipart/form-data;')) return productProblem(400);
    const form = await request.formData().catch(() => undefined);
    const file = form?.get('file');
    const flag = form?.get('screenshotRedacted');
    if (!form || !(file instanceof File) || form.getAll('file').length !== 1 ||
        form.getAll('screenshotRedacted').length > 1 || [...form.keys()].some(field => !['file', 'screenshotRedacted'].includes(field)) ||
        (flag !== null && flag !== 'true' && flag !== 'false')) return productProblem(400);
    if (file.size < 1 || file.size > feedbackFileLimit || !file.name.trim() || file.name.length > 140 || /[\x00-\x1f]/.test(file.name)) {
      return productProblem(422, 'Choose a supported file of up to 8 MiB.');
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const screenshot = flag === 'true';
    const mediaType = acceptedMedia(file, bytes, screenshot);
    if (!mediaType) return productProblem(422, 'Choose a PNG, JPEG or UTF-8 text file.');
    const result = await store.stageSupportFile(session, { key: key!, now: new Date().toISOString(), content: bytes,
      metadata: { id: randomUUID(), name: file.name, mediaType, sizeBytes: file.size, ...(screenshot ? { screenshotRedacted: true } : {}) } });
    if (result === 'conflict') return productProblem(409, 'This upload key already refers to a different file.');
    if (result === 'quota') return productProblem(422, 'This reporter has reached the 16 MiB staged attachment limit.');
    return reply('uploadFeedbackAttachment', 201, result, '/api/v2/support/projects/' + projectId + '/attachments/' + result.id);
  });

  const list = (name: string, query: Groups['query'], source: { id: string }[], cursorScope: unknown) =>
    reply(name, 200, paginateById(source, Number(query.limit ?? 30), typeof query.cursor === 'string' ? query.cursor : undefined, cursorScope));

  const routes = [
    route('submitFeedback', async (request, _params, session, key) => {
      const input = await request.json().catch(() => undefined) as Model['FeedbackWrite'] | undefined;
      if (!input || !validateRequestBody(contract.api, 'submitFeedback', input).ok) return productProblem(400);
      const path = input.context.path;
      const message = input.message.trim();
      const ids = (input.attachmentIds ?? []).map(item => item.toLowerCase());
      if (!message || !path.startsWith('/') || path.startsWith('//') || /[\x00-\x1f\\]/.test(path) ||
          input.context.origin !== session.origin || ids.some(id => !supportRecordId.test(id)) || ids.length !== new Set(ids).size) return productProblem(422);
      const now = new Date().toISOString();
      const id = recordId([projectId, session.reporter, session.origin, key]);
      const record: SupportReportRecord = {
        id, projectId, reporter: session.reporter, site: session.origin, path, message,
        type: input.kind === 'other' ? 'general-feedback' : input.kind === 'refactor' ? 'idea' : input.kind,
        ...(input.kind === 'refactor' ? { productKind: 'refactor' } : {}),
        attachments: [], reportRequestHash: hash(JSON.stringify([input.kind, message, path, ids])),
        submittedAt: now, status: 'received', revision: 0, proposalRef: randomUUID(),
        history: [{ id: randomUUID(), by: 'submitter', status: 'received', at: now }],
      };
      const saved = await store.attachSupportFiles(record, ids);
      if (saved === 'missing') return productProblem(404, 'A selected attachment is unavailable.');
      if (saved === 'conflict') return productProblem(409, 'This request key already refers to a different report.');
      return reply('submitFeedback', 201, reportView(saved), '/api/v2/support/projects/' + projectId + '/reports/' + id);
    }),
    route('listFeedback', async (_request, { query }, session) =>
      list('listFeedback', query, (await store.listSupportReports(projectId, session.reporter)).filter(row => row.site === session.origin).map(reportView),
        [projectId, session.reporter, session.origin])),
    route('getFeedback', async (_request, params, session) => {
      const row = await ownReport(params, session);
      if (!row) return productProblem(404);
      const data = reportView(row);
      if (row.published) {
        const events = await store.listProposalDelivery(projectId, row.proposalRef);
        const current = events.at(-1);
        if (current?.action === 'publish' && current.release?.kind === 'published') {
          const pending = await store.listPendingProposalDelivery(projectId);
          if (!pending.some(item => item.event.id === current.id)) data.status = 'delivered';
        } else if (events.some(item => item.action === 'start')) data.status = 'in_progress';
      }
      if (row.priorityIntentId) {
        const result = await fetchProvider(new URL('/api/v2/bridge/priority-credit-intents/' + encodeURIComponent(row.priorityIntentId), config.hubApiOrigin), {
          headers: { Authorization: 'Bearer ' + config.publisherKey }, signal: AbortSignal.timeout(4000), redirect: 'error',
        }).catch(() => undefined);
        const value: unknown = result?.ok && await result.json().catch(() => undefined);
        if (value && validateResponse(contract.api, 'readFeedbackCreditIntent', 200, value).ok) {
          const reservation = (value as Model['FeedbackCreditIntent']).reservation;
          if (reservation) data.priorityCredits = reservation;
        }
      }
      return reply('getFeedback', 200, data);
    }),
    route('listFeedbackMessages', async (_request, params, session) => {
      const row = await ownReport(params, session);
      return row ? list('listFeedbackMessages', params.query, row.history.filter(entry => entry.message).map(entryView),
        [projectId, session.reporter, row.id]) : productProblem(404);
    }),
    route('replyToFeedback', async (request, params, session, key) => {
      const row = await ownReport(params, session);
      if (!row) return productProblem(404);
      const input = await request.json().catch(() => undefined) as Model['MessageWrite'] | undefined;
      if (!input || !validateRequestBody(contract.api, 'replyToFeedback', input).ok) return productProblem(400);
      const message = input.message.trim();
      if (!message || message.length > 4000) return productProblem(422, 'Enter a message of up to 4,000 characters.');
      const id = recordId([projectId, session.reporter, row.id, key]);
      const previous = row.history.find(entry => entry.id === id);
      if (previous) return previous.by === 'submitter' && previous.message === message
        ? reply('replyToFeedback', 201, entryView(previous)) : productProblem(409);
      if (row.status === 'closed' || row.history.length >= 100) return productProblem(409);
      const status = row.status === 'needs-clarification' ? 'under-review' : row.status;
      const entry = { id, by: 'submitter', at: new Date().toISOString(), message, status } as const;
      return await store.saveSupportReport({ ...row, status, history: [...row.history, entry], revision: row.revision + 1 }, row.revision)
        ? reply('replyToFeedback', 201, entryView(entry)) : productProblem(409);
    }),
    route('getReporterAttachment', async (_request, params, session) => {
      const row = await ownReport(params, session);
      const id = String(params.path.attachmentId).toLowerCase();
      const file = row && supportRecordId.test(id) ? await store.getSupportFile(projectId, row.id, id) : undefined;
      return file ? downloadSupportFile(file) : productProblem(404);
    }),
  ];
  return { routes, upload: [upload] };
}
