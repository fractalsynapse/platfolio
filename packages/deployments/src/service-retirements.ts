import { createHash, randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import { sameServiceEnvironment, type ServiceAddress, type ServiceDraft } from '../../contracts/src/service-drafts.ts';
import type { SpokeServiceRequest } from '../../contracts/src/spoke-service-requests.ts';
import type { StoredWorkspaceReview } from '../../contracts/src/workspace-review.ts';

type DTO = components['schemas'];
type Plan = DTO['Plan'];
export type ServiceRetirementReview = { kind: 'service-retirement'; serviceId: string; publicationPlanId: string; plan: Plan };
type Reviews = Pick<Store, 'serviceDrafts' | 'serviceRequests' | 'getTeamMember' | 'readTeamDirectory' | 'findAppDraft' |
  'findWorkspaceReviewByRequest' | 'readWorkspaceReview' | 'reserveWorkspaceReview' | 'withAppDeploymentExecution' | 'latestAppDeployment'>;
type Withdraw = (teamId: string, serviceId: string, requestKey: string) => Promise<boolean>;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const stale = { status: 409, reason: 'The service or its consumers changed. Review retirement again.' } as const;
const unavailable = { code: 'integration_unverified', message: 'The hub has not confirmed withdrawal. Check the marketplace connection and retry retirement.' } as const;
const requiresService = ({ placement, decision, bindingAccess }: SpokeServiceRequest) => placement === 'placing' || placement === 'placed' ||
  placement === 'revoking' || placement === undefined && decision?.choice === 'approve' && !bindingAccess;

export function serviceRetirements(store: Reviews, installationId: string, siteOrigin: string, withdraw?: Withdraw, now = Date.now) {
  async function owner({ teamId, personId }: ServiceAddress) {
    const member = await store.getTeamMember(teamId, personId);
    return !member.ok ? 404 : member.value.role === 'owner' ? 200 : 403;
  }

  const clients = (draft: ServiceDraft) => store.serviceRequests.list({ ...draft, direction: 'incoming', serviceId: draft.id });

  async function dispositions(draft: ServiceDraft, records: SpokeServiceRequest[]) {
    const required = records.filter(requiresService);
    const checked = await Promise.all(required.map(async record => {
      const { consumer, placement } = record;
      if (placement || consumer.installationId !== draft.installationId || consumer.teamId !== draft.teamId) return;
      const deployment = await store.latestAppDeployment(consumer);
      return deployment?.action === 'remove' && deployment.state === 'succeeded' ? record.id : undefined;
    }));
    const removed = new Set(checked.filter(id => id !== undefined));
    return { consumers: required.filter(record => !removed.has(record.id)),
      removed: required.filter(record => removed.has(record.id)) };
  }

  function operation(review: ServiceRetirementReview, draft: ServiceDraft) {
    const { plan } = review;
    const { planId: id, startedAt, retiredAt } = draft.retirement!;
    const link = { rel: 'operation', href: new URL('/dashboard/operations/' + id, siteOrigin).href };
    const complete = Boolean(retiredAt);
    const source = draft.input.audience === 'workspace' ? 'platfolio' : 'worker';
    const evidence: DTO['Observation'][] = complete ? [
      { source, freshness: 'current', observedAt: retiredAt!, result: 'verified', reference: 'Closed discovery and future access' },
      { source: 'platfolio', freshness: 'current', observedAt: retiredAt!, result: 'verified', reference: 'Previous access records retained' },
      ...(plan.evidence ?? []),
    ] : [];
    const body: DTO['Operation'] = { id, planId: id, action: plan.action, scope: plan.scope, state: complete ? 'succeeded' : 'uncertain',
      createdAt: startedAt, ...(retiredAt ? { updatedAt: retiredAt } : {}), blockers: complete ? [] : [unavailable], evidence, link, retryable: !complete };
    return { status: 202, body, location: link.href } as const;
  }

  async function read(address: ServiceAddress, review: ServiceRetirementReview) {
    if (address.installationId !== installationId || await owner(address) !== 200) return;
    const draft = await store.serviceDrafts.publishedService(installationId, review.serviceId);
    if (draft && sameServiceEnvironment(draft, address) && draft.publication?.planId === review.publicationPlanId) return draft;
  }

  return {
    async plan(address: ServiceAddress, serviceId: string, key: string) {
      if (address.installationId !== installationId) return { status: 404 } as const;
      const allowed = await owner(address);
      if (allowed !== 200) return { status: allowed } as const;
      const draft = await store.serviceDrafts.publishedService(installationId, serviceId);
      if (!draft?.publication || !sameServiceEnvironment(draft, address)) return { status: 404 } as const;
      const { personId, ...scope } = address;
      const requestKey = hash(['retire-service', key]);
      const intentDigest = hash([scope, serviceId, draft.publication.planId]);
      const respond = (plan: Plan) => ({ status: 201, body: plan, location: plan.review!.href } as const);
      const prior = await store.findWorkspaceReviewByRequest(scope.teamId, personId, requestKey);
      if (prior) return prior.intentDigest === intentDigest ? respond((prior.document as ServiceRetirementReview).plan) : stale;
      if (draft.retirement) {
        const original = await store.readWorkspaceReview(draft.retirement.planId, personId);
        return original ? respond((original.document as ServiceRetirementReview).plan) : stale;
      }
      const [records, app, teams] = await Promise.all([clients(draft), store.findAppDraft(scope.teamId, { id: scope.appId }), store.readTeamDirectory(personId)]);
      const team = teams.find((entry) => entry.team.id === scope.teamId)?.team;
      if (!app || !team) return { status: 404 } as const;
      const { consumers, removed } = await dispositions(draft, records);
      const revoked = records.filter(({ placement }) => placement === 'revoked');
      const display = (prefix: string, { appName, consumer }: SpokeServiceRequest) => prefix + ' · ' + appName + ' · ' + consumer.environment;
      const blockers: Plan['blockers'] = [];
      if (consumers.length) blockers.push({ code: 'precondition_failed', message: 'A required consumer still needs this service.' });
      if (draft.input.audience !== 'workspace' && !withdraw) blockers.push({ code: 'integration_unverified', message: 'Hub withdrawal is unavailable for this workspace.' });
      const id = randomUUID();
      const expiresAt = new Date(now() + 30 * 60_000).toISOString();
      const deps = '/dashboard/teams/' + encodeURIComponent(team.name) + '/apps/' + encodeURIComponent(app.slug) +
        '/environments/' + encodeURIComponent(scope.environment) + '/dependencies';
      const observedAt = new Date(now()).toISOString();
      const changes = ['Service · ' + draft.input.name, 'Contract · ' + draft.input.capability + ' ' + draft.input.version,
        'Required consumers · ' + consumers.length, ...[...consumers.map((record) => display('Consumer', record)).sort(),
          ...revoked.map((record) => display('Revoked consumer', record)).sort(),
          ...removed.map((record) => display('Removed consumer', record)).sort()].slice(0, 97)];
      const plan: Plan = { id, scope, action: 'retire_service', approval: 'human', expiresAt, blockers, changes,
        evidence: [{ source: 'platfolio', freshness: 'current', observedAt, result: 'verified',
          link: { rel: 'dependencies', href: new URL(deps, siteOrigin).href } },
        ...(consumers.length && draft.input.audience !== 'workspace' ? [{ source: 'platfolio' as const, freshness: 'current' as const,
          observedAt, result: 'verified' as const, link: { rel: 'access_requests', href: new URL(deps + '?requests=' + serviceId, siteOrigin).href } }] : [])],
        digest: 'sha256:' + hash([id, intentDigest, expiresAt, consumers.map(({ id: bindingId }) => bindingId).sort(), changes, blockers]),
        review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href } };
      const review: ServiceRetirementReview = { kind: 'service-retirement', serviceId, publicationPlanId: draft.publication.planId, plan };
      const saved = await store.reserveWorkspaceReview({ id, teamId: scope.teamId, actorId: personId, requestKey, intentDigest, expiresAt,
        digest: plan.digest, document: review });
      return saved ? respond((saved.document as ServiceRetirementReview).plan) : stale;
    },
    async apply(review: ServiceRetirementReview, saved: StoredWorkspaceReview, approvalId: string, retry = false) {
      const { installationId: target, teamId, appId, environment } = review.plan.scope;
      if (target !== installationId || !appId || !environment || teamId !== saved.teamId || saved.approvalId !== approvalId) return { status: 404 } as const;
      const address = { installationId, teamId, appId, environment, personId: saved.actorId };
      const allowed = await owner(address);
      if (allowed !== 200) return { status: allowed } as const;
      return await store.withAppDeploymentExecution(appId, async () => {
        const draft = await read(address, review);
        if (!draft || retry && !draft.retirement) return { status: 404 } as const;
        if (draft.retirement && draft.retirement.planId !== saved.id) return stale;
        if (draft.retirement?.retiredAt) return operation(review, draft);
        if (review.plan.blockers.length || (await dispositions(draft, await clients(draft))).consumers.length) return stale;
        const external = draft.input.audience !== 'workspace';
        if (external && !withdraw) return { status: 503 } as const;
        const proof = { ...address, serviceId: draft.id, publicationPlanId: review.publicationPlanId, planId: saved.id, approvalId, digest: saved.digest };
        const started = await store.serviceDrafts.retire(proof, 'start');
        if (!started) return stale;
        if (external && !await withdraw!(teamId, draft.id, saved.id).catch(() => false)) return operation(review, started);
        const retired = await store.serviceDrafts.retire(proof, 'finish');
        return retired ? operation(review, retired) : stale;
      }) ?? stale;
    },
    async operation(review: ServiceRetirementReview, saved: StoredWorkspaceReview) {
      const { teamId, appId, environment, installationId: target } = review.plan.scope;
      if (target !== installationId || !appId || !environment || teamId !== saved.teamId) return;
      const draft = await read({ teamId, appId, environment, installationId, personId: saved.actorId }, review);
      if (draft?.retirement?.planId === saved.id) return operation(review, draft);
    },
  };
}
