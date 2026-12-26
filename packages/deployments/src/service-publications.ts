import { createHash, randomUUID } from 'node:crypto';
import { InvalidCursor, paginateById, scopedCursor } from '@platfolio/api-contract';
import { isDeepStrictEqual } from 'node:util';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import { ServiceDraftInputSchema, type ServiceAddress, type ServiceDraft } from '../../contracts/src/service-drafts.ts';
import { projectServiceAdvertisement, ServiceAdvertisementSchema, type ServiceAdvertisement } from '../../contracts/src/service-advertisements.ts';
import type { StoredWorkspaceReview } from '../../contracts/src/workspace-review.ts';
import { verifiedDeployment } from './image-rollback.ts';
import { serviceContract } from './service-drafts.ts';

type Types = components['schemas'];
function visibleService(draft: ServiceDraft): Types['ServiceContract'] {
  const { installationId, teamId, appId, environment } = draft;
  return { ...serviceContract(draft), ...(draft.input.audience === 'workspace'
    ? { workspaceProvider: { installationId, teamId, appId, environment } } : {}) };
}
type Plan = Types['Plan'];
type Reviews = Pick<Store, 'serviceDrafts' | 'teamsForPerson' | 'getTeamMember' | 'latestAppDeployment' | 'hasAppRemovalFence' |
  'readAppDeploymentEvidence' | 'readAppBuild' | 'readSpokeAcquisition' | 'findWorkspaceReviewByRequest' |
  'readWorkspaceReview' | 'reserveWorkspaceReview' | 'withAppDeploymentExecution'>;
type Input = Types['ServicePublish'];
type Filters = { teamId?: string; capability?: string | undefined; contractVersion?: string | undefined; cursor?: string; limit?: number };
export type RemoteServiceDirectory = {
  teamId: string;
  read(query: Omit<Filters, 'teamId'> & { serviceId?: string }): Promise<
    { status: 200; body: Types['ServiceContractPage'] } | { status: 400 | 404 | 503 }>;
  target(): Promise<string | undefined>;
  publish(hubTeamId: string, requestKey: string, advertisement: ServiceAdvertisement): Promise<unknown>;
};
export type ServicePublicationReview = { kind: 'service-publication'; serviceId: string; draftDigest: string;
  deploymentId?: string; deploymentRevision?: number; releaseId?: string; hubTeamId?: string; plan: Plan };

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const draftDigest = (draft: ServiceDraft) => hash(ServiceDraftInputSchema.parse(draft.input));
const stale = { status: 409, reason: 'The draft, approval, or applied deployment changed. Review the service again.' } as const;

function advertisement(draft: ServiceDraft, releaseId?: string) {
  const { publicDescription, ...fields } = draft.input;
  return ServiceAdvertisementSchema.safeParse({ ...fields, serviceId: draft.id, description: publicDescription, releaseId }).data;
}

function reviewLines(draft: ServiceDraft, releaseId?: string) {
  const { name, capability, version, publicDescription, audience, availability, allowedHubTeamIds } = draft.input;
  const audienceLabel = audience === 'workspace' ? 'Members of this private workspace' : audience === 'public' ? 'Public discovery'
    : 'Selected hub teams';
  const use = availability === 'connect_running' ? 'Connect to a running service' : availability === 'deploy_release' ? 'Deploy the selected release' : 'Runs independently';
  const teams = allowedHubTeamIds ?? [];
  const groups = teams.flatMap((id, at) => at % 2 === 0 ? [teams[at + 1] ? `${id}, ${teams[at + 1]}` : id] : []);
  return [`Service name · ${name}`, `Contract · ${capability} ${version}`, `Availability · ${use}`, `Audience · ${audienceLabel}`,
    ...(publicDescription?.match(/[\s\S]{1,480}/gu) ?? []).map((text) => 'Description · ' + text),
    ...(releaseId ? ['Release · ' + releaseId] : []),
    ...groups.map((group) => `Eligible hub teams · ${group}`)];
}

export function servicePublications(store: Reviews, installationId: string, siteOrigin: string, now = Date.now, remote?: RemoteServiceDirectory) {
  function present(row: ServiceDraft) {
    const { planId: id, startedAt } = row.publicationAttempt!;
    const { publication } = row;
    const { teamId, appId, environment } = row;
    const href = new URL('/dashboard/operations/' + id, siteOrigin).href;
    const body: Types['Operation'] = { id, action: 'publish_service', scope: { teamId, appId, environment, installationId },
      state: publication ? 'succeeded' : 'uncertain', createdAt: startedAt, planId: id, link: { href, rel: 'operation' }, retryable: !publication,
      blockers: publication ? [] : [{ code: 'integration_unverified', message: 'The hub has not confirmed the advertisement. Check the marketplace connection and retry this publication.' }],
      evidence: publication ? [{ source: row.input.audience === 'workspace' ? 'platfolio' : 'worker', freshness: 'current',
        observedAt: publication.publishedAt, result: 'verified', reference: row.id }] : [] };
    return { status: 202, body, location: href } as const;
  }

  async function live(target: ServiceAddress, draft: ServiceDraft) {
    const applied = await store.latestAppDeployment(target);
    if (!applied || !applied.observed?.length || applied.action === 'stop_keep_data' || applied.action === 'remove' ||
        await store.hasAppRemovalFence(target.appId, target.environment)) return;
    const matched = await verifiedDeployment(store, target, applied.id);
    if (!matched || matched.record.revision !== applied.revision) return;
    const { audience, availability } = draft.input;
    const pin = matched.review.plan.proposed;
    if (!pin && !(audience === 'workspace' && availability === 'connect_running')) return;
    const releaseId = availability === 'deploy_release' && pin?.kind === 'release' ? pin.releaseId : undefined;
    if (draft.input.availability === 'deploy_release' && !releaseId) return;
    return { deploymentId: applied.id, deploymentRevision: applied.revision, ...(releaseId ? { releaseId } : {}) };
  }

  async function allowed(personId: string, teamId?: string) {
    const teams = await store.teamsForPerson(personId);
    return !!teams.length && (!teamId || teams.includes(teamId));
  }

  async function available(draft: ServiceDraft) {
    if (draft.input.availability === 'deploy_release') return true;
    const applied = await store.latestAppDeployment(draft);
    return !!applied?.observed?.length && applied.action !== 'stop_keep_data' && applied.action !== 'remove' &&
      !await store.hasAppRemovalFence(draft.appId, draft.environment);
  }

  return {
    async plan(address: ServiceAddress, input: Input, key: string) {
      const { teamId, appId, environment, personId } = address;
      const membership = await store.getTeamMember(teamId, personId);
      if (!membership.ok) return { status: 404 } as const;
      if (membership.value.role !== 'owner') return { status: 403 } as const;
      const draft = (await store.serviceDrafts.list(address))?.find(({ id, input: saved }) => id === input.serviceId && saved.version === input.contractVersion);
      if (!draft) return { status: 404 } as const;
      const scope = { installationId, teamId, appId, environment };
      const digest = draftDigest(draft);
      const requestKey = hash(key);
      const intentDigest = hash(['service-publication', scope, input.serviceId, input.contractVersion, digest]);
      const prior = await store.findWorkspaceReviewByRequest(teamId, personId, requestKey);
      const respond = (plan: Plan) => ({ status: 201, body: plan, location: plan.review!.href } as const);
      if (prior) {
        const review = prior.document as ServicePublicationReview;
        return review.kind === 'service-publication' && prior.intentDigest === intentDigest ? respond(review.plan) : stale;
      }
      if (draft.publication) return { status: 409, reason: 'This service contract is already published. Open Provided services to see the record.' } as const;
      if (draft.publicationAttempt) {
        const attempt = await store.readWorkspaceReview(draft.publicationAttempt.planId, personId);
        return attempt ? respond((attempt.document as ServicePublicationReview).plan)
          : { status: 409, reason: 'The owner who approved this publication can resume it.' } as const;
      }
      const deployment = await live(address, draft);
      const blockers: Plan['blockers'] = [];
      if (!deployment) blockers.push({ code: 'precondition_failed', message: 'Verify the current deployment and contract availability before publishing.' });
      const external = draft.input.audience !== 'workspace';
      const hubTeamId = external && remote?.teamId === teamId ? await remote.target() : undefined;
      if (external && !hubTeamId) blockers.push({ code: 'integration_unverified', message: 'Cross-workspace publication requires a verified hub discovery connection.' });
      if (external && !advertisement(draft, deployment?.releaseId)) {
        blockers.push({ code: 'precondition_failed', message: 'Add a discovery description and verify a running service or a marketplace release.' });
      }
      const id = randomUUID();
      const expiresAt = new Date(now() + 30 * 60_000).toISOString();
      const plan: Plan = { id, digest: 'sha256:' + hash([id, intentDigest, expiresAt, deployment, hubTeamId, blockers]), scope,
        action: 'publish_service', approval: 'human', expiresAt, blockers, changes: reviewLines(draft, deployment?.releaseId),
        review: { rel: 'review', href: new URL('/dashboard/changes/' + id, siteOrigin).href } };
      const document: ServicePublicationReview = { kind: 'service-publication', serviceId: draft.id, draftDigest: digest, ...deployment,
        ...(hubTeamId ? { hubTeamId } : {}), plan };
      const saved = await store.reserveWorkspaceReview({ id, actorId: personId, teamId, requestKey, intentDigest,
        digest: plan.digest, expiresAt, document });
      return saved ? respond((saved.document as ServicePublicationReview).plan) : stale;
    },
    async apply(review: ServicePublicationReview, saved: StoredWorkspaceReview, approvalId: string, resume = false) {
      const { teamId, appId, environment, installationId: target } = review.plan.scope;
      if (target !== installationId || !teamId || !appId || !environment || teamId !== saved.teamId) return { status: 404 } as const;
      const address = { teamId, appId, environment, installationId, personId: saved.actorId };
      const prior = await store.serviceDrafts.publication(installationId, address.personId, saved.id);
      if (prior?.publication) return present(prior);
      if (resume && !prior) return { status: 404 } as const;
      if (review.plan.blockers.length || !review.deploymentId || review.deploymentRevision === undefined ||
          !prior && Date.parse(saved.expiresAt) <= now()) return stale;
      return await store.withAppDeploymentExecution(appId, async () => {
        const member = await store.getTeamMember(teamId, address.personId);
        if (!member.ok) return { status: 404 } as const;
        if (member.value.role !== 'owner') return { status: 403 } as const;
        const draft = (await store.serviceDrafts.list(address))?.find(({ id }) => id === review.serviceId);
        if (!draft || draftDigest(draft) !== review.draftDigest) return stale;
        const current = await live(address, draft);
        if (!current || current.deploymentId !== review.deploymentId || current.deploymentRevision !== review.deploymentRevision ||
            current.releaseId !== review.releaseId) return stale;
        const proof = { ...address, ...current, serviceId: draft.id, planId: saved.id, approvalId, digest: saved.digest };
        if (draft.input.audience === 'workspace') {
          const published = await store.serviceDrafts.publish(proof);
          return published ? present(published) : stale;
        }
        const { hubTeamId } = review;
        const ad = advertisement(draft, current.releaseId);
        if (!hubTeamId || !ad || remote?.teamId !== teamId) return stale;
        const externalProof = { ...proof, hubTeamId };
        const started = await store.serviceDrafts.publish(externalProof, 'start_hub');
        if (!started) return stale;
        if (started.publication) return present(started);
        const verified = await remote.publish(hubTeamId, saved.id, ad);
        if (!isDeepStrictEqual(verified, projectServiceAdvertisement(ad))) return present(started);
        const published = await store.serviceDrafts.publish(externalProof, 'verify_hub');
        return published ? present(published) : stale;
      }) ?? { status: 409, reason: 'A change is already running in this app. Retry after it finishes.' } as const;
    },
    async operation(personId: string, id: string) {
      const row = await store.serviceDrafts.publication(installationId, personId, id);
      if (row) return present(row);
    },
    async discover(personId: string, { teamId, capability, contractVersion, cursor, limit = 30 }: Filters) {
      if (!await allowed(personId, teamId)) return { status: 404 } as const;
      const teams = new Set(teamId ? [teamId] : await store.teamsForPerson(personId));
      const scope = ['local-service-discovery', installationId, personId, teamId, capability, contractVersion, limit];
      const paging = scopedCursor(scope);
      const continuation = cursor ? paging.decode(cursor) : undefined;
      if (continuation !== undefined && !/^[lh]:/.test(continuation)) throw new InvalidCursor();
      const external = remote && (!teamId || teamId === remote.teamId) && await allowed(personId, remote.teamId) ? remote : undefined;
      const hubCursor = continuation?.startsWith('h:') ? continuation.slice(2) : undefined;
      if (hubCursor !== undefined) {
        if (!external) return { status: 404 } as const;
        const result = await external.read({ capability, contractVersion, ...(hubCursor ? { cursor: hubCursor } : {}), limit });
        if (result.status !== 200) return result;
        const { items, nextCursor } = result.body;
        return { status: 200, body: { items, ...(nextCursor ? { nextCursor: paging.encode('h:' + nextCursor) } : {}) } } as const;
      }
      const candidates = (await store.serviceDrafts.discover(installationId)).filter((draft) =>
        (draft.input.audience !== 'workspace' || teams.has(draft.teamId)) &&
        (!capability || draft.input.capability === capability) && (!contractVersion || draft.input.version === contractVersion));
      const verified = await Promise.all(candidates.map(async (row) => await available(row) ? row : undefined));
      const list = verified.filter((row) => row !== undefined).sort((a, b) => a.id.localeCompare(b.id));
      const page = paginateById(list, limit, continuation?.slice(2), scope);
      const items = page.items.map(visibleService);
      if (page.nextCursor) return { status: 200, body: { items, nextCursor: paging.encode('l:' + page.nextCursor) } } as const;
      if (!external) return { status: 200, body: { items } } as const;
      const result = await external.read({ capability, contractVersion, limit });
      if (result.status !== 200) return result.status === 503 && items.length === 0 ? result : { status: 200, body: { items } } as const;
      if (items.length + result.body.items.length > limit || items.length && result.body.nextCursor) {
        return { status: 200, body: { items, nextCursor: paging.encode('h:') } } as const;
      }
      return { status: 200, body: { items: [...items, ...result.body.items],
        ...(result.body.nextCursor ? { nextCursor: paging.encode('h:' + result.body.nextCursor) } : {}) } } as const;
    },
    async read(personId: string, id: string) {
      if (!await allowed(personId)) return { status: 404 } as const;
      const row = (await store.serviceDrafts.discover(installationId)).find((candidate) => candidate.id === id);
      if (row?.input.audience === 'workspace' && !await allowed(personId, row.teamId)) return { status: 404 } as const;
      if (row && await available(row)) return { status: 200, body: visibleService(row) } as const;
      const result = remote && await allowed(personId, remote.teamId) ? await remote.read({ serviceId: id }) : undefined;
      if (result?.status === 503) return result;
      const known = result?.status === 200 ? result.body.items.find((item) => item.id === id) : undefined;
      return known ? { status: 200, body: known } as const : { status: 404 } as const;
    },
  };
}
