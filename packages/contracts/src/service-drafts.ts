import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { Store } from './persistence.ts';

export const ServiceDraftInputSchema = z.strictObject({
  name: z.string().min(1).max(120),
  version: z.string().min(1).max(64),
  capability: z.string().min(1).max(120),
  audience: z.enum(['workspace', 'allowed_teams', 'public']),
  availability: z.enum(['deploy_release', 'connect_running', 'independent']),
  allowedHubTeamIds: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/).array().max(100).optional(),
  publicDescription: z.string().min(1).max(2000).optional(),
});
type ServiceDraftInput = z.infer<typeof ServiceDraftInputSchema>;
export type ServiceEnvironment = { installationId: string; teamId: string; appId: string; environment: string };
export type ServiceAddress = ServiceEnvironment & { personId: string };
export type PublishedService = { planId: string; publishedAt: string; releaseId?: string };
export type ServicePublicationAttempt = { planId: string; startedAt: string };
export type ServiceRetirement = { planId: string; startedAt: string; retiredAt?: string };
export type ServiceDraft = ServiceEnvironment & { id: string; input: ServiceDraftInput; publication?: PublishedService;
  publicationAttempt?: ServicePublicationAttempt; retirement?: ServiceRetirement };
export type ServicePublicationProof = ServiceAddress & { serviceId: string; planId: string; approvalId: string; digest: string;
  deploymentId: string; deploymentRevision: number; releaseId?: string; hubTeamId?: string };
export type ServicePublicationStep = 'workspace' | 'start_hub' | 'verify_hub';
export type ServiceRetirementProof = ServiceAddress & { serviceId: string; publicationPlanId: string; planId: string; digest: string; approvalId: string };
export type ServiceDraftIntent = ServiceAddress & { id: string; input: ServiceDraftInput; requestKey: string };
type SaveResult = { status: 'saved'; draft: ServiceDraft } | { status: 'hidden' | 'forbidden' | 'conflict' };

export interface ServiceDrafts {
  list(address: ServiceAddress): Promise<ServiceDraft[] | undefined>;
  save(intent: ServiceDraftIntent): Promise<SaveResult>;
  publish(proof: ServicePublicationProof, step?: ServicePublicationStep): Promise<ServiceDraft | undefined>;
  publication(installationId: string, personId: string, planId: string): Promise<ServiceDraft | undefined>;
  retire(proof: ServiceRetirementProof, step: 'start' | 'finish'): Promise<ServiceDraft | undefined>;
  publishedService(installationId: string, serviceId: string): Promise<ServiceDraft | undefined>;
  discover(installationId: string): Promise<ServiceDraft[]>;
}

export function sameServiceEnvironment(left: ServiceEnvironment, right: ServiceEnvironment) {
  return left.installationId === right.installationId && left.teamId === right.teamId &&
    left.appId === right.appId && left.environment === right.environment;
}

export function replayServiceDraft(previous: ServiceDraft, intent: ServiceDraftIntent): SaveResult {
  if (!sameServiceEnvironment(previous, intent) || !isDeepStrictEqual(previous.input, intent.input)) return { status: 'conflict' };
  return { status: 'saved', draft: structuredClone(previous) };
}

export function memoryServiceDrafts(store: Pick<Store, 'getTeamMember' | 'listAppEnvironments' | 'readWorkspaceReview' |
  'latestAppDeployment' | 'hasAppRemovalFence'>, now: () => string): ServiceDrafts {
  const rows = new Map<string, ServiceDraft>();
  async function admission({ teamId, appId, environment, personId }: ServiceAddress) {
    const result = await store.getTeamMember(teamId, personId);
    if (result.ok && (await store.listAppEnvironments(teamId, appId)).some(({ name }) => name === environment)) return result.value.role;
  }
  return {
    async publishedService(installationId, serviceId) {
      return structuredClone([...rows.values()].find((row) => row.installationId === installationId && row.id === serviceId && row.publication));
    },
    async discover(installationId) {
      return structuredClone([...rows.values()].filter((row) => row.installationId === installationId && row.publication && !row.retirement && row.input.audience === 'workspace'));
    },
    async publication(installationId, personId, planId) {
      const draft = [...rows.values()].find((row) => row.installationId === installationId && row.publicationAttempt?.planId === planId);
      if (draft && await admission({ ...draft, personId }) === 'owner') return structuredClone(draft);
    },
    async list(address) {
      if (await admission(address)) return structuredClone([...rows.values()].filter((row) => sameServiceEnvironment(address, row)));
    },
    async retire(proof, step) {
      const { planId, personId, serviceId, approvalId, digest, publicationPlanId } = proof;
      const draft = [...rows.values()].find((row) => row.id === serviceId && sameServiceEnvironment(row, proof));
      if (!draft || draft.publication?.planId !== publicationPlanId || await admission(proof) !== 'owner') return;
      const saved = await store.readWorkspaceReview(planId, personId);
      const review = saved?.document as { kind?: string; serviceId?: string; publicationPlanId?: string; plan?: { scope: ServiceEnvironment } } | undefined;
      if (saved?.approvalId !== approvalId || saved.digest !== digest || review?.kind !== 'service-retirement' ||
          review.serviceId !== serviceId || review.publicationPlanId !== publicationPlanId || !review.plan || !sameServiceEnvironment(review.plan.scope, proof)) return;
      if (draft.retirement ? draft.retirement.planId !== planId : step === 'finish' || Date.parse(saved.expiresAt) <= Date.parse(now())) return;
      draft.retirement ??= { planId, startedAt: now() };
      if (step === 'finish') draft.retirement.retiredAt ??= now();
      return structuredClone(draft);
    },
    async save(intent) {
      const role = await admission(intent);
      if (!role) return { status: 'hidden' };
      if (role !== 'owner') return { status: 'forbidden' };
      const { teamId, installationId, appId, environment, personId, id, input, requestKey } = intent;
      const key = JSON.stringify([installationId, teamId, personId, requestKey]);
      const previous = rows.get(key);
      if (previous) return replayServiceDraft(previous, intent);
      const draft = { id, teamId, installationId, appId, environment, input: ServiceDraftInputSchema.parse(input) };
      rows.set(key, structuredClone(draft));
      return { status: 'saved', draft: structuredClone(draft) };
    },
    async publish(proof, step = 'workspace') {
      const { planId, approvalId, personId, digest, deploymentId, deploymentRevision, serviceId, releaseId } = proof;
      const draft = [...rows.values()].find((row) => row.id === serviceId && sameServiceEnvironment(row, proof));
      if (!draft || (draft.input.audience === 'workspace') !== (step === 'workspace') ||
          Boolean(proof.hubTeamId) !== (step !== 'workspace') || await admission(proof) !== 'owner') return;
      const review = await store.readWorkspaceReview(planId, personId);
      if (!review || review.approvalId !== approvalId || review.digest !== digest || review.teamId !== proof.teamId ||
          !matchesServicePublication(review.document, proof)) return;
      if (draft.publication?.planId === planId) return structuredClone(draft);
      const current = await store.latestAppDeployment(proof);
      if (!current || current.id !== deploymentId || current.revision !== deploymentRevision || !current.observed?.length ||
          current.action === 'stop_keep_data' || current.action === 'remove' || await store.hasAppRemovalFence(proof.appId, proof.environment)) return;
      const attempt = draft.publicationAttempt;
      if (attempt ? attempt.planId !== planId : step === 'verify_hub' || Date.parse(review.expiresAt) <= Date.parse(now())) return;
      draft.publicationAttempt ??= { planId, startedAt: now() };
      if (step !== 'start_hub') draft.publication ??= { planId, publishedAt: now(), ...(releaseId ? { releaseId } : {}) };
      return structuredClone(draft);
    },
  };
}

function matchesServicePublication(document: object, proof: ServicePublicationProof) {
  const data = document as Partial<Pick<ServicePublicationProof, 'serviceId' | 'deploymentId' | 'deploymentRevision' | 'releaseId' | 'hubTeamId'>> &
    { kind?: string; plan?: { scope?: ServiceEnvironment } };
  return data.kind === 'service-publication' && data.serviceId === proof.serviceId && data.deploymentId === proof.deploymentId &&
    data.deploymentRevision === proof.deploymentRevision && data.releaseId === proof.releaseId && data.hubTeamId === proof.hubTeamId && data.plan?.scope &&
    sameServiceEnvironment(data.plan.scope, proof);
}
