import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ApiRequestBodies, RequestBodyOf, SupportAttachment, SupportMaintainerReport, SupportProposal, SuccessOf } from '@platfolio/api-contract/generated/types';
import type { SupportCase, SupportGrant, SupportReportRecord, SupportWork } from '@platfolio/contracts';
import { publicMilestone, reviewedProposalSections, supportInputId } from '@platfolio/contracts';
import type { ExtensionDescriptor, KernelContext, Request, RouteDefinition } from '@platfolio/kernel';
import type { scoped } from './capabilities.ts';
import { badRequest, bearerToken, notFound, send, spec, unauthorized, type HttpResponse } from './respond.ts';
import type { StripeDevelopment } from './stripe-development.ts';
import type { SupportConfig } from '@platfolio/workspaces/support-config';
import type { supportWorkerClient } from './support-worker-client.ts';

import { proposalVoting } from './support-voting.ts';
import { hubContactAlias, supportDelivery } from './support-delivery.ts';
import type { NotificationDirectory } from './notification-directory.ts';

type Admission = (
  context: KernelContext, request: Request
) => Promise<{ ok: true; personId: string; issuer: string } | { ok: false; response: HttpResponse }>;

const projectPath = '/api/v1/support/project';
const handoffPath = '/api/v1/support/handoffs';
const reportsPath = '/api/v1/support/reports';
const queuePath = '/api/v1/teams/{teamId}/support/reports';
const proposalsPath = '/api/v1/support/proposals';
const attachmentPath = '/{reportId}/attachments/{index}';
const codePattern = /^[A-Za-z0-9_-]{43}$/;
const reportPattern = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const missing = () => notFound('feedback resource', '');
const conflict = () => ({ status: 409, body: { error: 'conflict', message: 'Refresh the feedback and try again.' } });
const unavailable = () => ({ status: 503, body: { error: 'support-unavailable', message: 'Feedback is temporarily unavailable. Keep your draft and try again.' } });

function body<K extends keyof ApiRequestBodies>(operation: K, request: Request): RequestBodyOf<K> | undefined {
  return !request.bodyError && validateRequestBody(spec(), operation, request.body).ok
    ? request.body as RequestBodyOf<K> : undefined;
}

function privateResponse(operation: string, value: unknown): HttpResponse {
  return { ...send(operation, 200, value), headers: { 'cache-control': 'no-store' } };
}

function reportView(record: SupportReportRecord, agent?: { cases: readonly SupportCase[]; work: readonly SupportWork[] }): SupportMaintainerReport {
  const { id, type, message, path, site, submittedAt, status, history, attachments } = record;
  const work = agent?.work.find(item => item.draft && item.inputs.some(input => input.reportId === id));
  const draft = work?.draft && (({ issueNumber, problem, ...fields }) => ({
    ...fields, ...(issueNumber ? { issueNumber } : {}), ...(problem ? { problem } : {}),
  }))(work.draft);
  const issue = agent?.cases.find(item => item.id === record.proposalRef)?.issue;
  return { id, type, message, path, site, submittedAt, status,
    history: history.map(({ status, message, automated, ...entry }) => ({
      ...entry, ...(status ? { status } : {}), ...(message ? { message } : {}), ...(automated ? { automated } : {}),
    })),
    attachments: attachments.map(({ name, type }) => ({ name, type })),
    ...(agent ? { agentEnabled: true } : {}),
    ...(work && draft ? { draft: { ...draft, id: work.id, revision: work.revision, relatedCount: work.inputs.length } } : {}),
    ...(issue?.state === 'linked' ? { issueNumber: issue.number } : {}),
    ...(record.published ? { proposalId: record.proposalRef } : {}) };
}

function validAttachment({ type, data }: SupportAttachment): boolean {
  const bytes = Buffer.from(data, 'base64');
  if (bytes.toString('base64') !== data) return false;
  if (type === 'image/png') return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (type === 'image/jpeg') return bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
  try { return !new TextDecoder('utf-8', { fatal: true }).decode(bytes).includes('\0'); } catch { return false; }
}

export function supportFeedback(
  owner: typeof scoped, config: SupportConfig | undefined, admit: Admission, fetchImpl: typeof fetch = fetch,
  now: () => Date = () => new Date(),
  supportWorker?: ReturnType<typeof supportWorkerClient>,
  directory?: NotificationDirectory,
  hubIssuer?: string,
  development?: StripeDevelopment,
): ExtensionDescriptor {
  const timestamp = () => now().toISOString();
  const role = config?.role;
  const intake = config && 'publisherDigest' in config ? config : undefined;
  const publisher = config && 'publisherKey' in config ? config : undefined;
  const worker = publisher ? supportWorker : undefined;
  const visible = config && { id: config.id, role: config.role, title: config.title, intakeOrigin: config.intakeOrigin,
    hubOrigin: config.hubOrigin, allowedOrigins: config.allowedOrigins };
  const plain = (method: string, path: string, operationId: string, handle: RouteDefinition['handle']): RouteDefinition =>
    ({ method, path, operationId, handle });

  async function grant(context: KernelContext, purpose: SupportGrant['purpose'], reporter: string, origin: string, ttl: number) {
    const code = randomBytes(32).toString('base64url');
    const expiresAt = new Date(now().getTime() + ttl).toISOString();
    await context.store.saveSupportGrant({ digest: digest(code), purpose, projectId: config!.id, reporter, origin, expiresAt }, timestamp());
    return { code, expiresAt };
  }

  const handoff = async (context: KernelContext, code: string, origin: string) =>
    context.store.readSupportGrant({ digest: digest(code), projectId: config!.id, purpose: 'handoff' }, timestamp(), origin);

  function matchesPublisher(request: Request) {
    if (!intake) return false;
    const key = bearerToken(request.headers.authorization);
    return Boolean(key && codePattern.test(key) &&
      timingSafeEqual(Buffer.from(digest(key), 'hex'), Buffer.from(intake.publisherDigest, 'hex')));
  }

  async function toHub(path: string, method: string, data?: unknown, code?: string, key?: string): Promise<Response | undefined> {
    if (!publisher) return;
    try {
      return await fetchImpl(new URL(path, publisher.hubApiOrigin), { method, redirect: 'error',
        headers: { authorization: 'Bearer ' + publisher.publisherKey, 'content-type': 'application/json',
          ...(code === undefined ? {} : { 'x-platfolio-support-handoff': code }), ...(key ? { 'Idempotency-Key': key } : {}) },
        ...(data === undefined ? {} : { body: JSON.stringify(data) }), signal: AbortSignal.timeout(8000) });
    } catch {
      return;
    }
  }

  async function view(context: KernelContext, record: SupportReportRecord, agent?: Parameters<typeof reportView>[1]) {
    const current = reportView(record, agent);
    if (!record.published) return current;
    const last = (await context.store.listProposalDelivery(record.projectId, record.proposalRef)).findLast(event =>
      event.action === 'start' || event.action === 'publish');
    const milestone = last && publicMilestone(last);
    return { ...current, ...(milestone ? { milestone } : {}) };
  }

  async function registerContact(context: KernelContext, personId: string, issuer: string) {
    const project = config!.id;
    const reporter = digest(JSON.stringify([project, role, personId]));
    const identity = (await context.store.listIdentities(personId)).find(proof => proof.issuer === (intake ? issuer : hubIssuer));
    const hubAlias = identity && hubContactAlias(project, identity);
    await context.store.putSupportContact(project, reporter, { personId, ...(hubAlias ? { hubAlias } : {}) });
    if (intake && hubAlias) await context.store.putSupportContact(project, hubAlias, { personId });
    return reporter;
  }

  async function teamView(context: KernelContext, records: SupportReportRecord[]) {
    const agent = worker ? { cases: await context.store.listSupportCases(config!.id), work: await context.store.listSupportWork(config!.id) } : undefined;
    return Promise.all(records.map(record => view(context, record, agent)));
  }

  async function session(context: KernelContext, request: Request) {
    const token = bearerToken(request.headers.authorization);
    return token && codePattern.test(token) ?
      context.store.readSupportGrant({ projectId: config!.id, digest: digest(token), purpose: 'session' }, timestamp()) : undefined;
  }

  async function report(context: KernelContext, id: string | undefined, reporter?: string) {
    if (!id || !reportPattern.test(id)) return;
    const existing = await context.store.getSupportReport(config!.id, id.toLowerCase());
    return existing && (!reporter || existing.reporter === reporter) ? existing : undefined;
  }

  async function isMaintainer(context: KernelContext, teamId: string) {
    if (!publisher) return false;
    const team = await context.store.getTeam(teamId);
    return team.ok && team.value.name === config!.team;
  }

  async function append(context: KernelContext, prior: SupportReportRecord, update: SupportReportRecord['history'][number], operation: string) {
    const replay = prior.history.find(item => item.id === update.id);
    if (replay) return replay.by === update.by && replay.message === update.message &&
      (update.by === 'submitter' || replay.status === update.status) ? privateResponse(operation, await view(context, prior)) : conflict();
    if (prior.history.length >= 100) return { status: 409, body: { error: 'thread-full', message: 'This feedback thread has reached its message limit.' } };
    const next = { ...prior, status: update.status ?? prior.status, history: [...prior.history, update], revision: prior.revision + 1 };
    if (await context.store.saveSupportReport(next, prior.revision)) return privateResponse(operation, await view(context, next));
    return conflict();
  }

  const delivery = supportDelivery({ config, scoped: owner, now, maintainer: isMaintainer,
    publisher: matchesPublisher, session, report, toHub: (path, method, body, key) => toHub(path, method, body, undefined, key), ...(directory ? { directory } : {}) });
  return { id: 'project-feedback', requires: ['store', 'identity', 'email'],
    onBoot: delivery.onBoot, routes: [
    ...proposalVoting({ config, scoped: owner, now, ...(development ? { development } : {}), async admit(context, request) {
      const auth = await admit(context, request);
      if (auth.ok && intake) await registerContact(context, auth.personId, auth.issuer);
      return auth;
    }, maintainer: isMaintainer, publisher: matchesPublisher, toHub }),
    ...delivery.routes,
    plain('GET', projectPath, 'getSupportProject', async () =>
      visible ? privateResponse('getSupportProject', visible) : missing()),
    plain('POST', handoffPath, 'issueSupportHandoff', async (request, _params, context) => {
      if (!config) return missing();
      const input = body('issueSupportHandoff', request);
      if (!input) return badRequest('Choose an approved feedback origin.');
      if (!config.allowedOrigins.includes(input.origin) || (publisher && input.origin !== config.intakeOrigin)) return missing();
      const auth = await admit(context, request);
      if (!auth.ok) return auth.response;
      const reporter = await registerContact(context, auth.personId, auth.issuer);
      const { code } = await grant(context, 'handoff', reporter, input.origin, 120_000);
      return privateResponse('issueSupportHandoff', { code });
    }),
    plain('POST', handoffPath + '/redeem', 'redeemSupportHandoff', async (request, _params, context) => {
      if (!intake) return missing();
      if (!matchesPublisher(request)) return unauthorized('publisher-credential');
      const code = request.headers['x-platfolio-support-handoff'];
      if (typeof code !== 'string' || !codePattern.test(code)) return unauthorized('feedback-handoff');
      const input = body('redeemSupportHandoff', request);
      if (!input) return badRequest('Provide a valid feedback handoff.');
      if (input.projectId !== config!.id || !config!.allowedOrigins.includes(input.origin)) return missing();
      const redeemed = await handoff(context, code, input.origin);
      return redeemed ? privateResponse('redeemSupportHandoff', { reporter: redeemed.reporter }) : missing();
    }),
    plain('POST', '/api/v1/support/session', 'exchangeSupportHandoff', async (request, _params, context) => {
      if (!publisher) return missing();
      const code = bearerToken(request.headers.authorization);
      if (!code || !codePattern.test(code)) return unauthorized('feedback-handoff');
      const input = body('exchangeSupportHandoff', request);
      if (!input) return badRequest('Provide a valid feedback handoff.');
      if (!config!.allowedOrigins.includes(input.origin)) return missing();
      let reporter: string | undefined;
      if (input.issuer === 'private') reporter = (await handoff(context, code, input.origin))?.reporter;
      else {
        const response = await toHub(handoffPath + '/redeem', 'POST',
          { origin: input.origin, projectId: config!.id }, code);
        if (!response || response.status >= 500) return unavailable();
        if (response.ok) {
          const result: unknown = await response.json().catch(() => undefined);
          if (!validateResponse(spec(), 'redeemSupportHandoff', 200, result).ok) return unavailable();
          reporter = (result as SuccessOf<'redeemSupportHandoff'>).reporter;
        }
      }
      if (!reporter) return unauthorized('handoff-expired');
      const { code: sessionCredential, expiresAt } = await grant(context, 'session', reporter, input.origin, 30 * 60_000);
      return privateResponse('exchangeSupportHandoff', { sessionCredential, expiresAt });
    }),
    plain('GET', reportsPath, 'listMySupportReports', async (request, _params, context) => {
      if (!publisher) return missing();
      const current = await session(context, request);
      if (!current) return unauthorized('feedback-session');
      return privateResponse('listMySupportReports', await Promise.all((await context.store.listSupportReports(config!.id, current.reporter)).map(record => view(context, record))));
    }),
    plain('POST', reportsPath, 'submitSupportReport', async (request, _params, context) => {
      if (!publisher) return missing();
      const current = await session(context, request);
      if (!current) return unauthorized('feedback-session');
      const input = body('submitSupportReport', request);
      if (!input || !input.message.trim() || input.path.startsWith('//') || /[\u0000-\u001f\\]/.test(input.path) ||
          !input.attachments.every(validAttachment)) return badRequest('Enter a message, a page path, and supported attachments.');
      const submission = { ...input, id: input.id.toLowerCase(), message: input.message.trim() };
      const at = timestamp();
      const record: SupportReportRecord = { ...submission, projectId: config!.id, reporter: current.reporter, site: current.origin,
        submittedAt: at, status: 'received', revision: 0, proposalRef: randomUUID(),
        history: [{ id: randomUUID(), by: 'submitter', at, status: 'received' }] };
      if (await context.store.saveSupportReport(record, null)) return privateResponse('submitSupportReport', reportView(record));
      const prior = await report(context, record.id, current.reporter);
      if (!prior) return missing();
      const { id, type, message, path, attachments } = prior;
      return isDeepStrictEqual({ id, type, message, path, attachments }, submission) && prior.site === current.origin
        ? privateResponse('submitSupportReport', reportView(prior)) : conflict();
    }),
    plain('POST', reportsPath + '/{reportId}/reply', 'replyToSupportReport', async (request, params, context) => {
      if (!publisher) return missing();
      const current = await session(context, request);
      if (!current) return unauthorized('feedback-session');
      const input = body('replyToSupportReport', request);
      if (!input?.message.trim()) return badRequest('Enter a reply.');
      const prior = await report(context, params.reportId, current.reporter);
      if (!prior) return missing();
      if (prior.status === 'closed' && !prior.history.some(({ id }) => id === input.id.toLowerCase())) return conflict();
      return append(context, prior, { id: input.id.toLowerCase(), at: timestamp(), by: 'submitter', message: input.message.trim(),
        ...(prior.status === 'needs-clarification' ? { status: 'under-review' } : {}) }, 'replyToSupportReport');
    }),
    plain('GET', reportsPath + attachmentPath, 'getMySupportAttachment', async (request, params, context) => {
      if (!publisher) return missing();
      const current = await session(context, request);
      if (!current) return unauthorized('feedback-session');
      const prior = await report(context, params.reportId, current.reporter);
      const file = prior?.attachments[Number(params.index)];
      return file ? privateResponse('getMySupportAttachment', file) : missing();
    }),
    owner('GET', queuePath, 'listTeamSupportReports', 'support.manage', async ({ context, teamId }) =>
      await isMaintainer(context, teamId) ?
        privateResponse('listTeamSupportReports', await teamView(context, await context.store.listSupportReports(config!.id))) : missing(), true),
    owner('GET', queuePath + attachmentPath, 'getTeamSupportAttachment', 'support.manage', async ({ context, teamId }, _request, params) => {
      if (!await isMaintainer(context, teamId)) return missing();
      const file = (await report(context, params.reportId))?.attachments[Number(params.index)];
      return file ? privateResponse('getTeamSupportAttachment', file) : missing();
    }, true),
    owner('POST', queuePath + '/{reportId}/review', 'reviewSupportReport', 'support.manage', async ({ context, teamId }, request, params) => {
      if (!await isMaintainer(context, teamId)) return missing();
      const input = body('reviewSupportReport', request);
      if (!input || (input.status === 'needs-clarification' && !input.message?.trim())) return badRequest('Enter a clarification question or select a different status.');
      const prior = await report(context, params.reportId);
      if (!prior) return missing();
      return append(context, prior, { id: input.id.toLowerCase(), at: timestamp(), by: 'maintainer', status: input.status,
        ...(input.message?.trim() ? { message: input.message.trim() } : {}) }, 'reviewSupportReport');
    }, true),
    ...(['GET', 'POST'] as const).map(method => {
      const operation = method === 'GET' ? 'getTeamSupportWorker' : 'connectTeamSupportWorker';
      return owner(method, '/api/v1/teams/{teamId}/support/agent', operation, 'support.manage', async ({ context, teamId }) => {
        if (!worker || !await isMaintainer(context, teamId)) return missing();
        try {
          if (method === 'POST') return privateResponse(operation, await worker.connect());
          const status = await worker.status();
          const work = await context.store.listSupportWork(config!.id);
          const repositoryReviews = work.flatMap(item => item.repositoryReview ? [item.repositoryReview.review] : [])
            .sort((a, b) => Number(b.open) - Number(a.open) || b.issueNumber - a.issueNumber).slice(0, 20);
          const templateDrafts = work.flatMap(item => item.templateDraft ? [item.templateDraft] : []).slice(0, 2);
          return privateResponse(operation, { ...status, repositoryReviews, templateDrafts });
        } catch {
          return unavailable();
        }
      }, true);
    }),
    ...(['GET', 'PUT'] as const).map(method => {
      const operation = method === 'GET' ? 'getTeamAgentConfiguration' : 'saveTeamAgentConfiguration';
      return owner(method, '/api/v1/teams/{teamId}/support/agent/configuration', operation, 'support.manage', async ({ context, teamId }, request) => {
        if (!worker || !await isMaintainer(context, teamId)) return missing();
        try {
          if (method === 'GET') return privateResponse(operation, await worker.configuration());
          const input = body('saveTeamAgentConfiguration', request);
          if (!input) return badRequest('Enter valid agent YAML and its current revision.');
          const saved = await worker.saveConfiguration(input);
          if (saved === 400) return badRequest('Check the YAML and use only the tools and sources listed by this worker.');
          if (saved === 409) return { status: 409, body: { error: 'configuration-changed',
            message: 'Someone changed the agent settings. Reload and review the current configuration before saving.' } };
          return privateResponse(operation, saved);
        } catch {
          return unavailable();
        }
      }, true);
    }),
    owner('PUT', queuePath + '/{reportId}/proposal', 'publishSupportProposal', 'support.manage', async ({ context, teamId, personId }, request, params) => {
      if (!await isMaintainer(context, teamId)) return missing();
      const input = body('publishSupportProposal', request);
      if (!input?.title.trim() || !input.summary.trim()) return badRequest('Enter the approved public title and summary.');
      if (input.issueNumber && input.distinct) return badRequest('Choose an existing issue or confirm that the work is distinct.');
      const selectedFields = input.issueNumber || input.distinct || input.draftId || input.draftRevision !== undefined || input.issueTitle || input.issueBody;
      if (!worker && selectedFields) return badRequest('Connect a support worker before approving a draft.');
      if (worker) {
        const prior = await report(context, params.reportId);
        if (!prior) return missing();
        if (prior.type === 'general-feedback' || prior.status === 'closed') return conflict();
        if (prior.published) return privateResponse('publishSupportProposal', (await teamView(context, [prior]))[0]);
        const work = (await context.store.listSupportWork(config!.id))
          .find(item => item.draft && item.inputs.some(member => member.reportId === prior.id));
        if (!work?.draft || work.id !== input.draftId || work.revision !== input.draftRevision) return conflict();
        if (work.draft.state !== 'review' && work.draft.state !== 'blocked') return conflict();
        if (!input.issueTitle?.trim() || !input.issueBody?.trim()) return badRequest('Review and approve the GitHub issue title and body.');
        const current = await Promise.all(work.inputs.map(async member => {
          const source = await report(context, member.reportId);
          return source && source.status !== 'closed' && supportInputId(source) === member.entryId;
        }));
        if (!current.every(Boolean)) return { status: 409, body: {
          error: 'feedback-changed', message: 'The feedback changed after the draft was prepared. Review the next draft before approving.',
        } };
        const { issueNumber: _priorIssue, problem: _priorProblem, ...draft } = work.draft;
        const { distinct: _priorDistinct, ...workRecord } = work;
        const next: SupportWork = { ...workRecord, revision: work.revision + 1,
          approval: { personId, at: timestamp(), draftRevision: work.revision },
          ...(input.distinct ? { distinct: true as const } : {}), draft: { ...draft, state: 'approved',
          title: input.title.trim(), summary: input.summary.trim(), issueTitle: input.issueTitle.trim(), issueBody: input.issueBody.trim(),
          ...(input.issueNumber ? { issueNumber: input.issueNumber } : {}),
        } };
        if (!await context.store.saveSupportWork(next, work.revision)) return conflict();
        return privateResponse('publishSupportProposal', (await teamView(context, [prior]))[0]);
      }
      const candidate = { title: input.title.trim(), summary: input.summary.trim() };
      let prior = await report(context, params.reportId);
      if (!prior) return missing();
      if (prior.type === 'general-feedback' || prior.status === 'closed') return conflict();
      if (prior.proposal && !isDeepStrictEqual(prior.proposal, candidate)) return conflict();
      if (prior.published) return privateResponse('publishSupportProposal', reportView(prior));
      if (!prior.proposal) {
        const saved: SupportReportRecord = { ...prior, proposal: candidate, revision: prior.revision + 1 };
        if (!await context.store.saveSupportReport(saved, prior.revision)) return conflict();
        prior = saved;
      }
      const result = await toHub(proposalsPath + '/' + prior.proposalRef, 'PUT', candidate);
      if (result?.status === 409) return conflict();
      const projection: unknown = result?.ok ? await result.json().catch(() => undefined) : undefined;
      if (!validateResponse(spec(), 'receiveSupportProposal', 200, projection).ok) return unavailable();
      const published = projection as SupportProposal;
      if (published.id !== prior.proposalRef || published.title !== candidate.title || published.summary !== candidate.summary) return unavailable();
      const next: SupportReportRecord = { ...prior, status: 'proposed', published: true, revision: prior.revision + 1,
        history: [...prior.history, { id: randomUUID(), by: 'maintainer', at: published.publishedAt, status: 'proposed' }] };
      return await context.store.saveSupportReport(next, prior.revision) ? privateResponse('publishSupportProposal', reportView(next)) : conflict();
    }, true),
    owner('PUT', '/api/v1/teams/{teamId}/support/proposals/{proposalId}/editions', 'publishSupportProposalEdition', 'support.manage',
      async ({ context, teamId }, request, params) => {
        if (!await isMaintainer(context, teamId)) return missing();
        const operation = 'publishSupportProposalEdition';
        const proposalId = params.proposalId;
        const draft = body(operation, request);
        if (!proposalId || !reportPattern.test(proposalId) || !draft || !reviewedProposalSections(draft.document)) {
          return badRequest('Review the proposal document and include Problem, Proposed outcome, and Acceptance criteria.');
        }
        const response = await toHub(proposalsPath + '/' + proposalId.toLowerCase() + '/editions', 'PUT', draft);
        if (response?.status === 409) return conflict();
        if (response?.status === 404) return missing();
        const receipt = response?.ok ? await response.json().catch(() => undefined) : undefined;
        if (!validateResponse(spec(), operation, 200, receipt).ok) return unavailable();
        const confirmed = receipt as SuccessOf<typeof operation>;
        if (confirmed.id !== draft.id.toLowerCase() || confirmed.revision !== draft.expectedRevision + 1 ||
            confirmed.changeNote !== draft.changeNote.trim()) return unavailable();
        return privateResponse(operation, confirmed);
      }, true),
    plain('PUT', proposalsPath + '/{proposalId}/editions', 'receiveSupportProposalEdition', async (request, params, context) => {
      if (!intake) return missing();
      if (!matchesPublisher(request)) return unauthorized('publisher-credential');
      const operation = 'receiveSupportProposalEdition';
      const draft = body(operation, request);
      const proposalId = params.proposalId;
      if (!proposalId || !reportPattern.test(proposalId) || !draft?.title.trim() || !draft.summary.trim() ||
          !draft.changeNote.trim() || !reviewedProposalSections(draft.document)) return badRequest('Supply the exact reviewed public edition.');
      const edition = await context.store.publishPublicProposalEdition(config!.id, proposalId.toLowerCase(), {
        ...draft, id: draft.id.toLowerCase(), title: draft.title.trim(), summary: draft.summary.trim(),
        document: draft.document.trim(), changeNote: draft.changeNote.trim(),
      }, timestamp());
      if (edition === 'missing') return missing();
      if (edition === 'conflict') return conflict();
      const { id, revision, publishedAt, changeNote } = edition;
      return privateResponse(operation, { id, revision, publishedAt, changeNote });
    }),
    plain('GET', proposalsPath, 'listSupportProposals', async (_request, _params, context) =>
      intake ? privateResponse('listSupportProposals', await context.store.listSupportProposals(config!.id)) : missing()),
    plain('PUT', proposalsPath + '/{proposalId}', 'receiveSupportProposal', async (request, params, context) => {
      if (!intake) return missing();
      if (!matchesPublisher(request)) return unauthorized('publisher-credential');
      const input = body('receiveSupportProposal', request);
      if (!input?.title.trim() || !input.summary.trim() || !params.proposalId || !reportPattern.test(params.proposalId)) {
        return badRequest('Supply an approved proposal.');
      }
      const next: SupportProposal = { id: params.proposalId.toLowerCase(), title: input.title.trim(), summary: input.summary.trim(),
        status: 'proposed', publishedAt: timestamp() };
      const saved = await context.store.saveSupportProposal(config!.id, next);
      return saved.title === next.title && saved.summary === next.summary ? privateResponse('receiveSupportProposal', saved) : conflict();
    }),
  ] };
}
