import { randomUUID } from 'node:crypto';
import { scopedCursor } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import { bootstrapDisclosureExpiry } from '@platfolio/workspaces/bootstrap';
import { certificateSnapshotLifetime, certificateOperation as retainedOperation, type certificateOperation, type certificateSnapshot, type queueCertificateRenewals } from '../../../integrations/server/src/fleet/certificate-renewals.ts';
import { serverRunnerState, stamp } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import { runnerDocumentDigest, type RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import type { Operator } from './operator.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { bindRecordTool } from './record-tool.ts';
import { runnerIntegrationScope } from './server-native-release.ts';

type Scope = Model['ServerRunnerIssuerScope'];
type Input = Model['SharedServerFleetCertificateRenewalInput'];
type Handlers = { certificateSnapshot: typeof certificateSnapshot; certificateOperation: typeof certificateOperation; queueCertificateRenewals: typeof queueCertificateRenewals };
export type FleetCertificateReview = { kind: 'server-certificate-renewal'; plan: Model['Plan']; activationRevision: number; releaseId: string;
  targets: ReturnType<typeof certificateSnapshot>['targets']; createdAt: string };

const missing = { status: 404 } as const;
const stale = { status: 412, reason: 'Open a fresh certificate renewal review.' } as const;
const readName = 'listSharedServerFleetCertificates';
const planName = 'planSharedServerFleetCertificateRenewal';

export function bindFleetCertificateReviews(contract: ProductContract, context: KernelContext, runtime: ReturnType<typeof runtimeIntegrations>,
  issuer: Omit<Scope, 'teamId'>, api: string, site: string, dnsChoices?: (scope: Scope) => Promise<Model['ServerRunnerDnsChoice'][]>, clock = Date.now) {
  const { store } = context;
  const state = serverRunnerState(store.serverRunners, issuer.installationId, api, clock);
  const choices = (scope: Scope) => dnsChoices?.(scope).catch(() => []) ?? Promise.resolve([]);
  const scopeFor = (teamId: string) => ({ ...issuer, teamId });
  async function owner(teamId: string, person: string) {
    const membership = await store.getTeamMember(teamId, person);
    return !membership.ok ? 404 as const : membership.value.role !== 'owner' ? 403 as const : 200 as const;
  }
  async function use<T>(team: string, name: string, callback: (fleet: Handlers, pin: { releaseId: string; revision: number }) => Promise<T>) {
    return runtime.use(runnerIntegrationScope(scopeFor(team)), '@platfolio/server', 'api', 'installation', async (binding, pin) => {
      const evidence = await store.runtimeIntegrations.release(pin.releaseId);
      if (!evidence?.evidence.manifest.platfolioIntegration.productContribution?.operationIds.includes(name)) return;
      const fleet = (binding as { fleet?: Partial<Handlers> }).fleet;
      if (fleet?.certificateSnapshot && fleet?.queueCertificateRenewals && fleet?.certificateOperation) return callback(fleet as Handlers, pin);
    });
  }
  const read = bindOperatorReader(contract, context, readName, async (person, { path, query }, operator) => {
    if (operator && operator.claims.clientId !== 'platfolio-web' && !operator.claims.scope.includes('server-runners:read')) return { status: 403 };
    const team = String(path.teamId);
    const access = await owner(team, person);
    if (access !== 200) return { status: access };
    const view = query.view === 'all' ? 'all' : 'due';
    const scope = scopeFor(team);
    const cursor = scopedCursor([readName, scope, person, view]);
    const [cursorTime, cursorDigest, last] = typeof query.cursor === 'string' ? cursor.decode(query.cursor).split('|') : [];
    const now = clock();
    const asOf = cursorTime ? Date.parse(cursorTime) : now;
    if (!Number.isFinite(asOf) || asOf > now || now - asOf > certificateSnapshotLifetime) return stale;
    return await use(team, readName, async fleet => {
      const { managed } = await state.read(team);
      const snapshot = fleet.certificateSnapshot(managed, scope, await choices(scope), asOf, now);
      const { targets, items, ...meta } = snapshot;
      const rows = view === 'all' ? items : items.filter(row => row.status !== 'verified');
      const marker = last ? rows.findIndex(row => row.bindingId === last) : -1;
      if (cursorTime && (cursorDigest !== meta.snapshotDigest || Boolean(last) && marker < 0)) return stale;
      const end = marker + 1 + (typeof query.limit === 'number' ? query.limit : 30);
      const page = rows.slice(marker + 1, end);
      const next = page.at(-1);
      return { status: 200, body: { ...meta, eligibleCount: targets.length, items: page,
        ...(next && end < rows.length ? { nextCursor: cursor.encode([meta.asOf, meta.snapshotDigest, next.bindingId].join('|')) } : {}) } } as const;
    }) ?? missing;
  });

  async function preview(team: string, person: string, input: Input, requestKey: string) {
    if (issuer.installationRole !== 'spoke') return missing;
    const access = await owner(team, person);
    if (access !== 200) return { status: access };
    const scope = scopeFor(team);
    return await use(team, planName, async (fleet, pin) => {
      const request = runnerDocumentDigest([planName, requestKey]);
      const intentDigest = runnerDocumentDigest([scope, input]);
      const previous = await store.findWorkspaceReviewByRequest(team, person, request);
      if (previous) return previous.intentDigest === intentDigest && (previous.document as FleetCertificateReview).kind === 'server-certificate-renewal'
        ? { status: 201, body: (previous.document as FleetCertificateReview).plan } as const : { status: 409 } as const;
      const now = clock();
      const asOf = Date.parse(input.asOf);
      if (!Number.isFinite(asOf) || asOf > now || now - asOf > certificateSnapshotLifetime) return stale;
      const { managed } = await state.read(team);
      const snapshot = fleet.certificateSnapshot(managed, scope, await choices(scope), asOf, now);
      if (snapshot.snapshotDigest !== input.snapshotDigest) return stale;
      if (!snapshot.targets.length) return { status: 422, reason: 'No certificates are eligible. Review the first blocker on the certificate list.' } as const;
      const directory = await store.getTeam(team);
      if (!directory.ok) return missing;
      const id = randomUUID();
      const href = new URL('/dashboard/teams/' + encodeURIComponent(directory.value.name) + '/connections/server-runners/certificates', site);
      href.searchParams.set('plan', id);
      href.searchParams.set('cursor', scopedCursor([readName, scope, person, 'due'])
        .encode([snapshot.asOf, snapshot.snapshotDigest, ''].join('|')));
      const eligible = new Set(snapshot.targets.map(row => row.bindingId));
      const labels = snapshot.items.filter(row => eligible.has(row.bindingId)).map(row => 'Renew ' + row.hostname + ' · expires ' + row.validUntil);
      const changes = labels.length <= 100 ? labels : [labels.length + ' certificates in the reviewed 30-day set. Show the full reviewed inventory.', ...labels.slice(0, 99)];
      const data: Omit<Model['Plan'], 'digest'> = { id, scope: { installationId: scope.installationId, teamId: team },
        action: 'renew_server_certificates', approval: 'human_step_up', expiresAt: stamp(Math.min(asOf + certificateSnapshotLifetime, now + certificateSnapshotLifetime)),
        blockers: [], changes, review: { rel: 'review', href: href.href },
        integrationContribution: { namespace: 'server', integrationReleaseId: pin.releaseId, detailsDigest: snapshot.snapshotDigest,
          details: { rel: 'certificates', href: href.href } } };
      const plan = { ...data, digest: runnerDocumentDigest([data, pin.revision, snapshot.targets]) };
      const review: FleetCertificateReview = { kind: 'server-certificate-renewal', plan, createdAt: stamp(now),
        releaseId: pin.releaseId, activationRevision: pin.revision, targets: snapshot.targets };
      const saved = await store.reserveWorkspaceReview({ id, actorId: person, teamId: team, requestKey: request,
        intentDigest, digest: plan.digest, expiresAt: plan.expiresAt, document: review });
      return saved ? { status: 201, body: (saved.document as FleetCertificateReview).plan } as const : { status: 409 } as const;
    }) ?? missing;
  }

  const route = bindProtectedOperation(contract, context, planName, ({ operator, path, body, headers }) => {
    if (operator.claims.clientId !== 'platfolio-web' && !operator.claims.scope.includes('server-runners:plan')) return Promise.resolve({ status: 403 } as const);
    return preview(String(path.teamId), operator.person.id, body as Input, headers.get('Idempotency-Key')!);
  });
  const tool = bindRecordTool(contract, planName, (args, person) =>
    preview(String(args.teamId), person, args.input as Input, String(args.requestKey)), 'preview');

  async function readable(review: FleetCertificateReview, team: string, person: string) {
    return issuer.installationRole === 'spoke' && review.plan.scope.installationId === issuer.installationId &&
      review.plan.scope.teamId === team && await owner(team, person) === 200;
  }
  async function approve(review: FleetCertificateReview, operator: Operator) {
    const team = review.plan.scope.teamId!;
    if (!await readable(review, team, operator.person.id)) return missing;
    if (operator.claims.clientId !== 'platfolio-web' || !bootstrapDisclosureExpiry(operator.claims.authenticatedAt, clock())) {
      return { status: 403, code: 'verification_required', reason: 'Confirm your sign-in to authorize certificate renewal.' } as const;
    }
    if (Date.parse(review.plan.expiresAt) <= clock() || !await use(team, planName, async (_, pin) =>
      pin.revision === review.activationRevision && pin.releaseId === review.releaseId)) return stale;
  }

  function operation(review: FleetCertificateReview, rows: NonNullable<ReturnType<typeof certificateOperation>>) {
    const { plan } = review;
    const state = rows.every(row => row.state === 'renewed') ? 'succeeded' :
      rows.some(row => row.state === 'queued' || row.state === 'running') ? 'verifying' : 'failed';
    const href = new URL(plan.review!.href);
    href.search = '';
    href.searchParams.set('operation', plan.id);
    const body: Model['Operation'] = { id: plan.id, planId: plan.id, scope: plan.scope, action: plan.action, createdAt: review.createdAt,
      state, ...(plan.integrationContribution ? { integrationContribution: plan.integrationContribution } : {}),
      blockers: rows.flatMap(row => row.blocker ? [{ ...row.blocker, resource: row.runnerId }] : []).slice(0, 100),
      evidence: rows.slice(0, 100).map(row => ({ source: 'worker', freshness: 'current',
        result: row.state === 'renewed' ? 'verified' : row.state === 'blocked' ? 'failed' : 'pending', reference: row.runnerId })),
      link: { rel: 'operation', href: href.href } };
    return { status: 202, body, location: body.link.href } as const;
  }

  async function observe(review: FleetCertificateReview, person: string) {
    const team = review.plan.scope.teamId!;
    if (!await readable(review, team, person)) return;
    const { managed } = await state.read(team);
    const rows = retainedOperation(managed, review.plan.id, clock());
    if (rows) return operation(review, rows);
  }

  return { read, route, tool, readable, approve, observe,
    async apply(review: FleetCertificateReview, operator: Operator) {
      if (operator.claims.clientId !== 'platfolio-web') return { status: 403 } as const;
      const existing = await observe(review, operator.person.id);
      if (existing) return existing;
      const blocker = await approve(review, operator);
      if (blocker) return blocker;
      const team = review.plan.scope.teamId!;
      return await use(team, planName, async (fleet, pin) => {
        const available = await choices(scopeFor(team));
        return state.change(team, operator.person.id, ({ managed }, now) => {
          if (pin.revision !== review.activationRevision || pin.releaseId !== review.releaseId || Date.parse(review.plan.expiresAt) <= now) return stale;
          fleet.queueCertificateRenewals(managed, review.plan.id, review.targets, available, now);
          const rows = fleet.certificateOperation(managed, review.plan.id, now);
          return rows ? operation(review, rows) : stale;
        });
      }) ?? missing;
    },
  };
}
