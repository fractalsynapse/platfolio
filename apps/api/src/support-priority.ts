import { supportHostOrigins } from '../../control-plane/src/support-handoffs.ts';
import { createHash, timingSafeEqual } from 'node:crypto';
import { paginateById, validateAgainst, validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { supportCreditDigest, type SupportIntent } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';
import type { SupportConfig } from '@platfolio/workspaces/support-config';
import { bindOperatorReader } from './operator-reader.ts';
import { productProblem } from './product-problem.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { declaredParameters, operationPath, validateParameters, type Groups } from './public-operations.ts';

type Schemas = components['schemas'];
const opaque = /^[a-f0-9]{64}$/;
const reportIdPattern = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const bearer = (request: Request) => /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('Authorization') ?? '')?.[1];

export function bindSupportPriority(contract: ProductContract, context: KernelContext, config: SupportConfig | undefined,
  now = () => new Date(), requestProvider: typeof fetch = fetch,
  sandboxClock?: { teamId: string; read(): Promise<Date | undefined> }) {
  const { store } = context;
  const api = contract.api;
  const operation = (name: string) => contract.operations.get(name)!;

  async function creditClock() {
    const time = await sandboxClock?.read();
    if (time && sandboxClock) return { teamId: sandboxClock.teamId, at: time.toISOString() };
  }

  function bridge(name: string, handle: (input: Groups, body: unknown, key?: string) => Promise<Response>) {
    const op = operation(name);
    const parameters = declaredParameters(api, op);
    return {
      method: op.method, path: operationPath(contract.base, op),
      async request(request: Request, raw: Groups) {
        const checked = validateParameters(api, parameters.filter(row => row.in !== 'header'), raw);
        if (!checked.valid) return productProblem(400);
        const parameter = parameters.find(row => row.in === 'header' && row.name === 'Idempotency-Key');
        const key = request.headers.get('Idempotency-Key') ?? undefined;
        if (parameter && (!key || !validateAgainst(api, parameter.schema, key).ok)) return productProblem(400);
        try {
          const body: unknown = op.method === 'GET' ? undefined : await request.json().catch(() => undefined);
          if (op.method !== 'GET' && !validateRequestBody(api, name, body).ok) return productProblem(400);
          return await handle(checked.input, body, key);
        } catch { return productProblem(503); }
      },
    };
  }

  const intake = config?.role === 'hub' ? config : undefined;
  function signedPublisher(request: Request) {
    const token = bearer(request);
    return intake && token && timingSafeEqual(createHash('sha256').update(token).digest(), Buffer.from(intake.publisherDigest, 'hex'));
  }
  function publisherRoute(name: string, handle: Parameters<typeof bridge>[1]) {
    const route = bridge(name, handle);
    return { ...route, request(request: Request, raw: Groups) {
      if (!intake) return productProblem(404);
      if (!signedPublisher(request)) return productProblem(401);
      return route.request(request, raw);
    } };
  }

  function reply(name: string, value: object) {
    return validateResponse(api, name, 200, value).ok
      ? Response.json(value, { headers: { 'Cache-Control': 'no-store' } }) : productProblem(503);
  }

  function reviewHref(intentId: string) {
    return new URL('/priority-credits/feedback/' + encodeURIComponent(intentId), intake!.hubOrigin).href;
  }

  async function projectIntent(intent: SupportIntent, at: string): Promise<Schemas['FeedbackCreditIntent']> {
    const state = intent.result ? 'confirmed' : intent.expiresAt <= at ? 'expired' : 'pending';
    const reservation = intent.result
      ? await store.readSupportReservation(intent.projectId, intent.publisherId, intent.result.reservationId, at, await creditClock()) : undefined;
    const destination = intent.result
      ? new URL('/embed/support/' + encodeURIComponent(intent.projectId) + '/feedback', intake!.intakeOrigin)
      : new URL(reviewHref(intent.id));
    if (intent.result) destination.searchParams.set('intent', intent.id);
    return {
      id: intent.id, state, expiresAt: intent.expiresAt, requestedCredits: intent.payload.credits,
      ...(state === 'expired' ? {} : { continuation: { rel: state === 'pending' ? 'review' : 'feedback', href: destination.href } }),
      ...(reservation ? { reservation } : {}),
    };
  }

  const keyId = intake?.publisherDigest;
  const register = 'registerFeedbackCreditIntent';
  const inspect = 'readFeedbackCreditIntent';
  const reservationRead = 'readCreditReservation';
  const settle = 'settleCredits';
  const hub = intake && keyId ? [
    publisherRoute(register, async (_params, raw, key) => {
      const input = raw as Schemas['FeedbackCreditIntentWrite'];
      if (input.projectId !== intake.id || !opaque.test(input.reportAlias) || !opaque.test(input.reporterLinkId) ||
          !opaque.test(input.returnContinuationId)) return productProblem(404);
      const reporter = await store.getSupportContact(intake.id, input.reporterLinkId);
      if (!reporter) return productProblem(404);
      const at = now().toISOString();
      const record = await store.registerSupportIntent(keyId, reporter.personId, key!, input, at, await creditClock());
      return 'status' in record ? productProblem(record.status, record.reason) : reply(register, await projectIntent(record, at));
    }),
    publisherRoute(inspect, async ({ path }) => {
      const record = await store.readSupportIntent(intake.id, String(path.intentId));
      return record?.publisherId === keyId ? reply(inspect, await projectIntent(record, now().toISOString())) : productProblem(404);
    }),
    publisherRoute(reservationRead, async ({ path }) => {
      const reservation = await store.readSupportReservation(intake.id, keyId, String(path.reservationId), now().toISOString(), await creditClock());
      return reservation ? reply(reservationRead, reservation) : productProblem(404);
    }),
    publisherRoute(settle, async ({ path }, raw, key) => {
      const input = raw as Schemas['CreditSettlement'];
      const result = await store.settleSupportReservation(intake.id, keyId, String(path.reservationId), key!, input, now().toISOString(), await creditClock());
      return 'status' in result ? productProblem(result.status, result.reason) : reply(settle, result);
    }),
    bindProtectedOperation(contract, context, 'approveFeedbackCredit', async ({ operator, path, headers, body }) => {
      if (operator.claims.emailVerified !== true) return { status: 403, reason: 'Verify your primary email before approving credits.' };
      const intent = await store.readSupportIntent(intake.id, String(path.intentId));
      if (!intent || intent.publisherId !== keyId || intent.reporterId !== operator.person.id) return { status: 404 };
      const input = body as Schemas['FeedbackCreditApproval'];
      const at = now().toISOString();
      const clock = input.teamId === sandboxClock?.teamId ? await creditClock() : undefined;
      const approved = await store.approveSupportIntent({
        intentId: intent.id, reporterId: operator.person.id, teamId: input.teamId, digest: input.reviewDigest,
        key: headers.get('Idempotency-Key')!, now: at,
        ...(clock ? { clock } : {}),
      }, intake.id);
      return 'status' in approved ? approved : { status: 200, body: await projectIntent(approved, at) };
    }),
  ] : [];

  const reads = intake && keyId ? [
    bindOperatorReader(contract, context, 'getFeedbackCreditReview', async (personId, { path, query }, operator) => {
      if (operator?.claims.emailVerified !== true) return { status: 403 };
      const intent = await store.readSupportIntent(intake.id, String(path.intentId));
      const at = now().toISOString();
      if (!intent || intent.reporterId !== personId || intent.publisherId !== keyId || intent.expiresAt <= at || intent.result) return { status: 404 };
      const priorId = intent.payload.priorReservationId;
      const teams = await store.readTeamDirectory(personId);
      const owned = teams.filter(team => team.role === 'owner');
      const clock = owned.some(({ team }) => team.id === sandboxClock?.teamId) ? await creditClock() : undefined;
      const eligible = await Promise.all(owned.map(async ({ team, profile }) => {
        const state = await store.readTeamPriority({ projectId: intake.id, personId, teamId: team.id, now: clock?.teamId === team.id ? clock.at : at });
        if (!state) return;
        if (priorId) {
          if (!await store.supportReservationOwnedBy(intake.id, keyId, priorId, team.id, personId, at, clock)) return;
        }
        const { budget } = state.ballot;
        return { id: team.id, slug: team.name, name: profile.displayName, budget,
          reviewDigest: supportCreditDigest(intent, team.id, budget) };
      }));
      const page = paginateById(eligible.filter(row => row !== undefined).sort((a, b) => a.id.localeCompare(b.id)),
        100, typeof query.cursor === 'string' ? query.cursor : undefined, ['feedback-credit', intent.id, personId]);
      return { status: 200, body: { id: intent.id, projectId: intent.projectId, credits: intent.payload.credits, expiresAt: intent.expiresAt,
        teams: page.items, ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}) } };
    }),
  ] : [];

  const publisher = config?.role === 'private' ? config : undefined;
  const startName = 'beginFeedbackCreditReview';
  const spoke = publisher ? [{
    method: operation(startName).method, path: operationPath(contract.base, operation(startName)),
    async request(request: Request, groups: Groups) {
      try {
        const token = bearer(request);
        if (!token) return productProblem(401);
        if (groups.path.projectId !== publisher.id || typeof groups.path.reportId !== 'string' ||
            !reportIdPattern.test(groups.path.reportId)) return productProblem(404);
        const at = now().toISOString();
        const session = await store.readSupportGrant({
          projectId: publisher.id, purpose: 'session', digest: createHash('sha256').update(token).digest('hex'),
        }, at);
        if (!session || !(await supportHostOrigins(context, publisher)).origins.includes(session.origin)) return productProblem(401);
        const report = await store.getSupportReport(publisher.id, groups.path.reportId.toLowerCase());
        if (!report || report.reporter !== session.reporter || report.site !== session.origin || report.status === 'closed' || report.type === 'general-feedback') return productProblem(404);
        const key = request.headers.get('Idempotency-Key');
        const header = declaredParameters(api, operation(startName)).find(row => row.in === 'header' && row.name === 'Idempotency-Key');
        const input: unknown = await request.json().catch(() => undefined);
        if (!header || !key || !validateAgainst(api, header.schema, key).ok || !validateRequestBody(api, startName, input).ok) return productProblem(400);
        const { credits } = input as Schemas['FeedbackCreditRequest'];
        const contact = await store.getSupportContact(publisher.id, report.reporter);
        const alias = contact?.hubAlias ?? (!contact ? report.reporter : undefined);
        if (!alias || !opaque.test(alias)) return productProblem(403, 'Sign in with a linked hub reporter account.');
        const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
        const authorization = { Authorization: 'Bearer ' + publisher.publisherKey, 'Content-Type': 'application/json' };
        const getPrevious = async (id: string): Promise<Schemas['FeedbackCreditIntent']> => {
          const address = operationPath(contract.base, operation(inspect)).replace(':intentId', encodeURIComponent(id));
          const result = await requestProvider(new URL(address, publisher.hubApiOrigin), {
            headers: authorization, redirect: 'error', signal: AbortSignal.timeout(5_000),
          });
          if (!result.ok) throw new Error('Feedback credit review unavailable');
          const value: unknown = await result.json();
          if (!validateResponse(api, inspect, 200, value).ok) throw new Error('Invalid feedback credit review');
          return value as Schemas['FeedbackCreditIntent'];
        };
        const previous = report.priorityIntentId ? await getPrevious(report.priorityIntentId) : undefined;
        if (previous?.state === 'pending') {
          if (previous.requestedCredits !== credits) return productProblem(409, 'Finish the open credit review or wait for it to expire.');
          const url = previous.continuation && URL.parse(previous.continuation.href);
          if (url?.origin !== publisher.hubOrigin || url.pathname !== '/priority-credits/feedback/' + encodeURIComponent(previous.id)) {
            return productProblem(503);
          }
          return reply(startName, { id: previous.id, href: url.href, expiresAt: previous.expiresAt });
        }
        const preceding = previous?.state === 'expired' && report.priorityPreviousIntentId
          ? await getPrevious(report.priorityPreviousIntentId) : undefined;
        const reservation = previous?.reservation ?? preceding?.reservation;
        const priorReservationId = reservation?.state === 'reserved' ? reservation.id : undefined;
        if (reservation?.state === 'support_used' || reservation?.state === 'converted') return productProblem(409);
        if (credits === 0 && !priorReservationId) return productProblem(409, 'There is no unused reservation to withdraw.');
        const intent = await requestProvider(new URL(operationPath(contract.base, operation(register)), publisher.hubApiOrigin), {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5_000),
          headers: { ...authorization, 'Idempotency-Key': hash([report.id, key]) },
          body: JSON.stringify({ projectId: publisher.id, reportAlias: hash([publisher.id, report.id]),
            reporterLinkId: alias, credits, returnContinuationId: hash([report.id, key, 'return']),
            ...(priorReservationId ? { priorReservationId } : {}) }),
        });
        if (!intent.ok) return productProblem(intent.status === 404 ? 404 : intent.status === 409 ? 409 : 503);
        const result: unknown = await intent.json();
        if (!validateResponse(api, register, 200, result).ok) return productProblem(503);
        const projected = result as Schemas['FeedbackCreditIntent'];
        const href = projected.continuation && URL.parse(projected.continuation.href);
        if (href?.origin !== publisher.hubOrigin || href.pathname !== '/priority-credits/feedback/' + encodeURIComponent(projected.id)) {
          return productProblem(503);
        }
        if (report.priorityIntentId !== projected.id && !await store.saveSupportReport({
          ...report, priorityIntentId: projected.id, ...(priorReservationId && (preceding ?? previous)
            ? { priorityPreviousIntentId: (preceding ?? previous)!.id } : {}), revision: report.revision + 1,
        }, report.revision)) return productProblem(409, 'The feedback changed. Refresh before reviewing credits.');
        await store.trackFeedbackCredit(publisher.id, report.id);
        return reply(startName, { id: projected.id, href: href.href, expiresAt: projected.expiresAt });
      } catch { return productProblem(503); }
    },
  }] : [];
  return { reads, writes: [...hub, ...spoke] };
}
