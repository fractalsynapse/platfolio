import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { validateRequestBody } from '@platfolio/api-contract';
import type { ApiRequestBodies, FeedbackCreditView, RequestBodyOf } from '@platfolio/api-contract/generated/types';
import { deliveryIssue, developmentCycle, FeedbackCreditCommandSchema, FeedbackCreditViewSchema, ProposalDeliveryInputSchema,
  ProposalMilestoneSchema, ProposalNoticeReceiptSchema, publicMilestone, type FeedbackCredit, type ProposalDeliveryStep,
  type ProposalMilestone, type SupportReportRecord } from '@platfolio/contracts';
import type { KernelContext, Request, RouteDefinition } from '@platfolio/kernel';
import type { scoped } from './capabilities.ts';
import type { NotificationDirectory } from './notification-directory.ts';
import { badRequest, notFound, send, spec, unauthorized } from './respond.ts';
import type { SupportConfig } from '@platfolio/workspaces/support-config';

const reservations = '/api/v1/support/credit-reservations/';
const proposals = '/api/v1/support/proposals/';
const reports = '/api/v1/support/reports/';
const reviews = '/api/v1/teams/{teamId}/support/reviews/{proposalId}/delivery';
const uuid = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/;
const missing = () => notFound('proposal or feedback', '');
const unavailable = () => ({ status: 503, body: { error: 'feedback-delivery-unavailable', message: 'The feedback connection is temporarily unavailable. Try again.' } });
const conflict = (message: string) => ({ status: 409, body: { error: 'conflict', message } });
const reply = (operation: string, value: unknown) => ({ ...send(operation, 200, value), headers: { 'cache-control': 'no-store' } });

function input<K extends keyof ApiRequestBodies>(operation: K, request: Request): RequestBodyOf<K> | undefined {
  return !request.bodyError && validateRequestBody(spec(), operation, request.body).ok ? request.body as RequestBodyOf<K> : undefined;
}

function reservationId(projectId: string, reportId: string) {
  const hex = createHash('sha256').update(JSON.stringify(['feedback-credits', projectId, reportId])).digest('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), '4' + hex.slice(13, 16), '8' + hex.slice(17, 20), hex.slice(20, 32)].join('-');
}

export function hubContactAlias(project: string, identity: { issuer: string; subject: string }) {
  return createHash('sha256').update(JSON.stringify([project, 'hub-proof', identity.issuer, identity.subject])).digest('hex');
}

async function proposalEmailPreference(store: KernelContext['store'], personId: string, at: string) {
  const account = await store.personalNotifications.read(personId);
  // An explicit account choice takes precedence over a previously saved legacy opt-in.
  if (account.revision > 0) {
    const enabledAt = 'emailEnabledAt' in account && typeof account.emailEnabledAt === 'string' ? account.emailEnabledAt : undefined;
    if (account.email && (!enabledAt || Date.parse(enabledAt) <= Date.parse(at))) {
      return { kind: 'account' } as const;
    }
    return;
  }
  const legacy = await store.getNotificationEmailPreference(personId);
  if (legacy && Date.parse(legacy.enabledAt) <= Date.parse(at)) return { kind: 'legacy', ...legacy } as const;
}

async function proposalEmailSubject(store: KernelContext['store'], personId: string, at: string, issuer: string) {
  const preference = await proposalEmailPreference(store, personId, at);
  if (preference?.kind === 'legacy') return preference.issuer === issuer ? preference.subject : undefined;
  if (!preference) return;
  const local = (await store.listIdentities(personId)).filter(identity => identity.issuer === issuer);
  return local.length === 1 ? local[0]?.subject : undefined;
}

async function queueNotice(context: KernelContext, personId: string, proposalId: string, milestone: ProposalMilestone, origin: string) {
  if (!await proposalEmailPreference(context.store, personId, milestone.at)) return;
  await context.store.queueProposalNotice({ id: milestone.id + '-' + personId, personId, proposalId, milestone,
    link: new URL('/proposals#proposal-' + proposalId, origin).href });
}

export async function deliverProposalNotices(context: Pick<KernelContext, 'store' | 'email'>, directory: NotificationDirectory, now: Date) {
  if (context.email.driver === 'none' || !(await directory.ready?.() ?? true)) return;
  const work = await context.store.leaseProposalNotices(now.toISOString());
  await Promise.all(work.map(async job => {
    let retryAt: string | undefined;
    let sentAt: string | undefined;
    try {
      const subject = () => proposalEmailSubject(context.store, job.personId, job.milestone.at, directory.issuer);
      const recipient = await subject();
      if (recipient) {
        const address = await directory.verifiedPrimary(recipient);
        if (address && await subject() === recipient) {
          const version = job.milestone.release?.version;
          const title = version ? 'Proposal delivered in ' + version : 'Work started on a proposal';
          const rehearsal = job.milestone.release?.kind === 'rehearsal';
          const result = await context.email.send({ to: [address],
            subject: 'Platfolio: ' + (rehearsal ? 'Staging rehearsal · ' : '') + title,
            text: [rehearsal ? 'This is a staging rehearsal.' : undefined, title + '.', job.milestone.release?.notesUrl,
              'See the proposal or use the feedback panel to follow up.', job.link].filter(Boolean).join('\n\n'),
            correlationId: job.id });
          if (result.accepted) sentAt = result.sentAt;
          else if (!['rejected', 'payload-too-large'].includes(result.code)) throw new Error('Relay unavailable');
        }
      }
    } catch {
      retryAt = new Date(now.getTime() + Math.min(3600_000, 120_000 * job.attempts)).toISOString();
    }
    await context.store.settleProposalNotice(job, retryAt, sentAt);
  }));
}

type Access = {
  config: SupportConfig | undefined;
  scoped: typeof scoped;
  now: () => Date;
  maintainer: (context: KernelContext, teamId: string) => Promise<boolean>;
  publisher: (request: Request) => boolean;
  session: (context: KernelContext, request: Request) => Promise<{ reporter: string } | undefined>;
  report: (context: KernelContext, id: string | undefined, reporter?: string) => Promise<SupportReportRecord | undefined>;
  toHub: (path: string, method: string, body: unknown, key?: string) => Promise<Response | undefined>;
  directory?: NotificationDirectory;
};

export function supportDelivery(access: Access) {
  const { config, now, scoped: scope } = access;
  const project = config?.id ?? '';
  let wake: (() => void) | undefined;
  const plain = (method: string, path: string, operationId: string, handle: RouteDefinition['handle']): RouteDefinition =>
    ({ method, path, operationId, handle });

  async function recipient(context: KernelContext, reporter: string) {
    const local = await context.store.getSupportContact(project, reporter);
    if (!local) return { reporter, alias: reporter, local };
    const alias = local.hubAlias && (await context.store.listIdentities(local.personId))
      .some(identity => hubContactAlias(project, identity) === local.hubAlias) ? local.hubAlias : undefined;
    return { reporter, alias, local };
  }

  async function creditCommand(context: KernelContext, report: SupportReportRecord, command: Omit<RequestBodyOf<'settleFeedbackCredits'>, 'reporter'>) {
    const { alias: reporter } = await recipient(context, report.reporter);
    if (!reporter) return { state: 'unavailable' } as const;
    const result = await access.toHub(reservations + reservationId(project, report.id), 'PUT', { reporter, ...command });
    if (result?.status === 409) return 'conflict' as const;
    if (!result?.ok) return undefined;
    return FeedbackCreditViewSchema.safeParse(await result.json().catch(() => undefined)).data;
  }

  const newReservations = '/api/v2/bridge/priority-credit-reservations/';
  const publishedReservation = z.object({
    id: z.uuid(), state: z.enum(['reserved', 'support_used', 'converted', 'released', 'expired', 'funding_reversed']),
    activeCredits: z.number().int().min(0).max(100), reservedAt: z.iso.datetime(), revision: z.number().int().nonnegative(),
  });
  const intentStatus = z.object({
    state: z.enum(['pending', 'confirmed', 'expired']), reservation: publishedReservation.optional(),
  });

  async function syncTeamCredit(context: KernelContext, report: SupportReportRecord) {
    const base = '/api/v2/bridge/priority-credit-intents/';
    async function inspect(id: string) {
      const reply = await access.toHub(base + encodeURIComponent(id), 'GET', undefined);
      return reply?.ok ? intentStatus.safeParse(await reply.json().catch(() => undefined)).data : undefined;
    }
    const latest = await inspect(report.priorityIntentId!);
    const earlier = latest && !latest.reservation && report.priorityPreviousIntentId
      ? await inspect(report.priorityPreviousIntentId) : undefined;
    const reservation = latest?.reservation ?? earlier?.reservation;
    const at = now();
    let boost: SupportReportRecord['verifiedPriority'];
    if (reservation?.state === 'reserved' && reservation.activeCredits) {
      boost = { credits: reservation.activeCredits,
        validUntil: new Date(Math.min(at.getTime() + 20_000, Date.parse(developmentCycle(at).cycleEnd))).toISOString() };
    }
    const substantive = reservation && report.history.find(entry => entry.by === 'maintainer' && entry.message &&
      entry.status !== 'needs-clarification' && Date.parse(entry.at) >= Date.parse(reservation.reservedAt));
    const action = reservation?.state === 'reserved' && substantive ? 'use_for_support'
      : reservation?.state === 'support_used' && report.published ? 'convert'
      : reservation?.state === 'reserved' && report.status === 'closed' ? 'release' : undefined;
    if (reservation && action) {
      const outcome = await access.toHub(newReservations + reservation.id, 'PUT', {
        action, revision: reservation.revision,
        ...(action === 'convert' ? { proposalId: report.proposalRef } : {}),
        ...(action === 'use_for_support' ? { responseEvidenceId: substantive!.id } : {}),
      }, createHash('sha256').update(JSON.stringify([reservation.id, action, reservation.revision])).digest('hex'));
      if (outcome?.ok) boost = undefined;
    }
    if (report.verifiedPriority || boost) {
      const { verifiedPriority: _prior, ...fields } = report;
      await context.store.saveSupportReport({ ...fields, ...(boost ? { verifiedPriority: boost } : {}),
        revision: report.revision + 1 }, report.revision);
    }
    const terminal = reservation && ['converted', 'released', 'expired', 'funding_reversed'].includes(reservation.state);
    if ((terminal || latest?.state === 'expired' && !reservation) && latest?.state !== 'pending') {
      await context.store.untrackFeedbackCredit(project, report.id);
    }
  }

  async function syncCredit(context: KernelContext, report: SupportReportRecord) {
    if (!report.published && report.status !== 'closed') return;
    const result = await creditCommand(context, report, report.published
      ? { action: 'convert', proposalId: report.proposalRef } : { action: 'release' });
    if (result && result !== 'conflict' && ['converted', 'released', 'expired'].includes(result.state)) {
      await context.store.untrackFeedbackCredit(project, report.id);
    }
    return result;
  }

  async function publicDelivery(context: KernelContext, proposalId: string, event: ProposalDeliveryStep) {
    const milestone = publicMilestone(event);
    if (!milestone) return;
    const path = proposals + proposalId + '/delivery';
    const response = await access.toHub(path, 'PUT', milestone);
    const confirmed = response?.ok && ProposalMilestoneSchema.safeParse(await response.json().catch(() => undefined)).data;
    if (!isDeepStrictEqual(milestone, confirmed)) return;
    if (milestone.state === 'delivered') {
      const reporters = await context.store.listProposalReporters(project, proposalId);
      const contacts = await Promise.all(reporters.map(reporter => recipient(context, reporter)));
      const aliases = [...new Set(contacts.flatMap(({ alias }) => alias ? [alias] : []))];
      const matched = new Set<string>();
      for (let i = 0; i < aliases.length; i += 100) {
        const relay = await access.toHub(path + '/recipients', 'PUT', { milestoneId: milestone.id, aliases: aliases.slice(i, i + 100) });
        const accepted = relay?.ok && ProposalNoticeReceiptSchema.safeParse(await relay.json().catch(() => undefined)).data;
        if (!accepted) return;
        for (const alias of accepted.accepted) matched.add(alias);
      }
      for (const { local, alias } of contacts) {
        if (local && (!alias || !matched.has(alias))) {
          await queueNotice(context, local.personId, proposalId, milestone, config!.hubOrigin);
        }
      }
    }
    await context.store.confirmProposalProjection(project, milestone.id);
  }

  async function deliveryView(context: KernelContext, id: string, history?: ProposalDeliveryStep[]) {
    const [events, cases, pending] = await Promise.all([
      history ?? context.store.listProposalDelivery(project, id),
      context.store.listSupportCases(project),
      context.store.listPendingProposalDelivery(project),
    ]);
    const issue = cases.find(record => record.id === id)?.issue;
    const pendingIds = new Set(pending.filter(row => row.proposalId === id).map(row => row.event.id));
    return { revision: events.length, history: events, rehearsalAllowed: config?.rehearsal === true,
      syncedRevision: events.findIndex(event => pendingIds.has(event.id)) < 0 ? events.length : events.findIndex(event => pendingIds.has(event.id)),
      ...(issue?.state === 'linked' ? { issue: issue.number } : {}) };
  }

  async function creditView(context: KernelContext, record: FeedbackCredit | undefined, at: string): Promise<FeedbackCreditView> {
    if (!record) return { state: 'available' };
    const ballot = await context.store.getProposalBallot(project, { kind: record.actorKind, id: record.actorId }, at);
    const state = record.released ? 'released' : record.cycleStart !== ballot.cycleStart || !ballot.capacity ? 'expired'
      : record.proposalId ? 'converted' : 'reserved';
    return { state, credits: record.credits, cycleStart: record.cycleStart };
  }

  async function budgets(context: KernelContext, personId: string, at: string) {
    const personal = await context.store.getProposalBallot(project, { kind: 'person', id: personId }, at);
    const teamIds = await context.store.teamsForPerson(personId);
    const paid = await Promise.all(teamIds.map(async teamId => {
      const member = await context.store.getTeamMember(teamId, personId);
      if (!member.ok || member.value.role !== 'owner') return;
      const team = await context.store.getTeam(teamId);
      if (!team.ok) return;
      const ballot = await context.store.getProposalBallot(project, { kind: 'team', id: teamId }, at);
      if (ballot.capacity) return { teamId, title: team.value.name, available: ballot.available };
    }));
    return [{ title: 'My account', available: personal.available }, ...paid.filter(item => item !== undefined)];
  }

  const routes: RouteDefinition[] = [
    ...(['GET', 'PUT'] as const).map(method => {
      const operation = method === 'GET' ? 'getFeedbackCredits' : 'putFeedbackCredits';
      return plain(method, reports + '{reportId}/credits', operation, async (request, params, context) => {
        if (!config || !('publisherKey' in config)) return missing();
        const session = await access.session(context, request);
        if (!session) return unauthorized('feedback-session');
        const report = await access.report(context, params.reportId, session.reporter);
        if (!report || report.type === 'general-feedback') return missing();
        if (method === 'GET') {
          const result = await creditCommand(context, report, { action: 'inspect' });
          return result && result !== 'conflict' ? reply(operation, result) : unavailable();
        }
        const supplied = input('putFeedbackCredits', request);
        if (!supplied) return badRequest('Enter the number of priority credits to reserve.');
        if (report.status === 'closed' || (report.published && (await context.store.listProposalDelivery(project, report.proposalRef)).at(-1)?.action === 'publish')) {
          return conflict('Closed or delivered feedback cannot reserve credits.');
        }
        await context.store.trackFeedbackCredit(project, report.id);
        const result = await creditCommand(context, report, { action: 'reserve', ...supplied });
        if (result === 'conflict') return conflict('Your available credits or reservation changed. Reload the feedback and try again.');
        if (!result) return unavailable();
        const settled = result.state === 'reserved' ? await syncCredit(context, report) : undefined;
        return reply(operation, settled && settled !== 'conflict' ? settled : result);
      });
    }),
    plain('PUT', reservations + '{reservationId}', 'settleFeedbackCredits', async (request, params, context) => {
      const operation = 'settleFeedbackCredits';
      if (!config || !('publisherDigest' in config)) return missing();
      if (!access.publisher(request)) return unauthorized('publisher-credential');
      const parsed = FeedbackCreditCommandSchema.safeParse(input(operation, request));
      const id = params.reservationId;
      if (!parsed.success || !id || !uuid.test(id)) return badRequest('Supply a valid project credit reservation.');
      const command = parsed.data;
      const contact = await context.store.getSupportContact(project, command.reporter);
      if (!contact) return reply(operation, { state: 'unavailable' });
      const existing = await context.store.getFeedbackCredit(project, id);
      if (existing && existing.personId !== contact.personId) return missing();
      const at = now().toISOString();
      if (command.action === 'inspect') return reply(operation, { ...await creditView(context, existing, at),
        ...(!existing ? { accounts: await budgets(context, contact.personId, at) } : {}) });
      if (command.action === 'reserve') {
        if (command.credits === undefined || command.proposalId) return badRequest('Supply a credit amount and an eligible account.');
        const { teamId, credits } = command;
        if (teamId) {
          const member = await context.store.getTeamMember(teamId, contact.personId);
          if (!member.ok || member.value.role !== 'owner') return missing();
        }
        const value: FeedbackCredit = { id, personId: contact.personId, actorId: teamId ?? contact.personId,
          actorKind: teamId ? 'team' : 'person', cycleStart: developmentCycle(now()).cycleStart, credits };
        if (!await context.store.reserveFeedbackCredit(project, value, at)) return conflict('This month has insufficient available credits.');
        return reply(operation, await creditView(context, await context.store.getFeedbackCredit(project, id), at));
      }
      if ((command.action === 'convert') !== !!command.proposalId || command.credits !== undefined || command.teamId) {
        return badRequest('Provide a proposal only when converting a reservation.');
      }
      const settled = await context.store.settleFeedbackCredit(project, id, at, command.proposalId?.toLowerCase());
      if (settled?.proposalId && command.proposalId?.toLowerCase() !== settled.proposalId) {
        return conflict('This reservation has already been applied to a different proposal.');
      }
      return reply(operation, await creditView(context, settled, at));
    }),
    ...(['GET', 'PUT'] as const).map(method => {
      const operation = method === 'GET' ? 'getProposalDelivery' : 'putProposalDelivery';
      return scope(method, reviews, operation, 'support.manage', async ({ context, teamId }, request, params) => {
        const id = params.proposalId;
        if ((!config || !('publisherKey' in config)) || !id || !uuid.test(id) || !await access.maintainer(context, teamId)) return missing();
        const technicalReview = await context.store.getProposalReview(project, id);
        if (!technicalReview) return missing();
        const history = await context.store.listProposalDelivery(project, id);
        if (method === 'GET') return reply(operation, await deliveryView(context, id, history));
        const parsed = ProposalDeliveryInputSchema.safeParse(input('putProposalDelivery', request));
        if (!parsed.success) return badRequest('Supply the implementation, candidate, or release details for this step.');
        const update = parsed.data;
        const prior = history.find(event => event.id === update.id);
        if (prior) {
          const { at: _at, ...original } = prior;
          if (!isDeepStrictEqual(original, update)) return conflict('This delivery event is already recorded with different evidence.');
          wake?.();
          return reply(operation, await deliveryView(context, id, history));
        }
        if (update.revision !== history.length) return conflict('The implementation history changed. Reload before saving.');
        const issue = deliveryIssue(update, history, technicalReview.decision === 'accepted', config?.rehearsal === true);
        if (issue) return conflict(issue);
        const event = { ...update, at: now().toISOString() };
        if (!await context.store.saveProposalDelivery(project, id, event)) return conflict('The implementation history changed. Reload before saving.');
        wake?.();
        return reply(operation, await deliveryView(context, id));
      }, true);
    }),
    plain('PUT', proposals + '{proposalId}/delivery', 'receiveProposalDelivery', async (request, params, context) => {
      const operation = 'receiveProposalDelivery';
      if (!config || !('publisherDigest' in config)) return missing();
      if (!access.publisher(request)) return unauthorized('publisher-credential');
      const id = params.proposalId;
      const parsed = ProposalMilestoneSchema.safeParse(input(operation, request));
      if (!id || !uuid.test(id) || !parsed.success || (parsed.data.state === 'delivered') !== !!parsed.data.release ||
          (parsed.data.phase && (parsed.data.state !== 'in-progress' || parsed.data.phaseAt !== parsed.data.at)) ||
          (!parsed.data.phase && parsed.data.phaseAt) ||
          (parsed.data.release?.kind === 'rehearsal' && config?.rehearsal !== true)) return badRequest('Supply a valid public delivery milestone.');
      if (!await context.store.saveProposalMilestone(project, id, parsed.data)) return conflict('This milestone does not follow the recorded proposal history.');
      wake?.();
      return reply(operation, parsed.data);
    }),
    plain('PUT', proposals + '{proposalId}/delivery/recipients', 'relayProposalRecipients', async (request, params, context) => {
      const operation = 'relayProposalRecipients';
      if (!config || !('publisherDigest' in config)) return missing();
      if (!access.publisher(request)) return unauthorized('publisher-credential');
      const id = params.proposalId;
      const supplied = input(operation, request);
      if (!id || !uuid.test(id) || !supplied) return badRequest('Supply a confirmed release milestone and its feedback recipients.');
      const milestone = await context.store.latestProposalMilestone(project, id);
      if (milestone?.state !== 'delivered' || supplied.milestoneId !== milestone.id) return missing();
      const accepted: string[] = [];
      for (const alias of new Set(supplied.aliases)) {
        const contact = await context.store.getSupportContact(project, alias);
        if (!contact) continue;
        await queueNotice(context, contact.personId, id, milestone, config!.hubOrigin);
        accepted.push(alias);
      }
      wake?.();
      return reply(operation, { accepted });
    }),
  ];

  async function reconcile(context: KernelContext) {
    if (config && 'publisherKey' in config) {
      for (const id of await context.store.listTrackedFeedbackCredits(project)) {
        const report = await access.report(context, id);
        if (report?.priorityIntentId) await syncTeamCredit(context, report);
        else if (report) await syncCredit(context, report);
      }
      for (const { proposalId, event } of await context.store.listPendingProposalDelivery(project)) {
        await publicDelivery(context, proposalId, event);
      }
    } else {
      for (const { proposalId, milestone } of await context.store.listProposalMilestones(project)) {
        for (const voter of await context.store.listProposalVoters(project, proposalId)) {
          await queueNotice(context, voter, proposalId, milestone, config!.hubOrigin);
        }
        await context.store.confirmProposalNotices(project, milestone.id);
      }
    }
    if (access.directory) await deliverProposalNotices(context, access.directory, now());
  }

  return {
    routes,
    onBoot(context: KernelContext) {
      if (!config) return;
      let working: Promise<void> | undefined;
      const observe = () => {
        working ??= reconcile(context).catch(() => {
          context.logger.warn('Could not reconcile feedback credits or proposal delivery. Will retry.');
        }).finally(() => { working = undefined; });
      };
      wake = observe;
      const timer = setInterval(observe, 15_000);
      timer.unref();
      return async () => { wake = undefined; clearInterval(timer); await working; };
    },
  };
}
