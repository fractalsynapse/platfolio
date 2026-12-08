import { randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import {
  handoverDigest, HandoverDocumentNameSchema, HandoverDocumentsSchema, HandoverSelectionSchema,
  type HandoverSelection,
} from '../../contracts/src/handover-evidence.ts';
import type { HandoverAddress, RegistryHandover } from '../../contracts/src/registry-handover-store.ts';
import type { StoredWorkspaceReview } from '../../contracts/src/workspace-review.ts';
import type { DeploymentAddress } from './deployment-reviews.ts';
import type { prepareHandoverSubject } from './handover-subject.ts';

type Schema = components['schemas'];
type ReviewStore = Pick<Store, 'registryHandovers' | 'getTeamMember' | 'findWorkspaceReviewByRequest' | 'reserveWorkspaceReview'>;
type HandoverInput = Schema['AppHandoverInput'];
const reviewLifetime = 30 * 60_000;
const changed = { status: 409, reason: 'The release, access or recovery point changed. Review the handover again.' } as const;

function scope(teamId: string, { installationId, appId, environment }: HandoverSelection) {
  return { teamId, installationId, appId, environment };
}

function presentDetails(details: HandoverSelection['details']): Schema['AppHandoverDetails'] {
  const { source, recipientId, destination, images, restorePointId, cutoff } = details;
  return { source, recipientId, destination, images: images.map(({ service, digest, sourceReference }) =>
    ({ service, digest, ...(sourceReference ? { sourceReference } : {}) })),
    ...(restorePointId ? { restorePointId } : {}), ...(cutoff ? { cutoff } : {}) };
}

export function presentRegistryHandoverPlan(row: StoredWorkspaceReview, selection: HandoverSelection, siteOrigin: string): Schema['Plan'] {
  const { id, digest, expiresAt, teamId } = row;
  const { details } = selection;
  return { id, digest, expiresAt, scope: scope(teamId, selection), action: 'handover_app', handover: presentDetails(details),
    approval: 'human', blockers: [],
    changes: [
      details.source.kind === 'release' ? 'Acquire the exact release and retain its images in the destination workspace registry.'
        : 'Grant the next operator pull-only access to the exact images in the source workspace registry.',
      'Keep the source environment online while the next operator verifies the destination.',
    ],
    review: { rel: 'review', label: 'Review handover', href: new URL('/dashboard/changes/' + id, siteOrigin).href },
  };
}

function operation(record: RegistryHandover, siteOrigin: string): Schema['Operation'] {
  const { id, selection, teamId, publishedAt, verification } = record;
  return { id, scope: scope(teamId, selection), action: 'handover_app', state: 'succeeded', createdAt: publishedAt, planId: id,
    updatedAt: verification?.recordedAt ?? publishedAt,
    link: { rel: 'operation', label: 'Open handover', href: new URL('/dashboard/operations/' + id, siteOrigin).href },
    evidence: [{ source: 'platfolio', freshness: 'current', result: 'verified', observedAt: publishedAt,
      reference: 'Approved OCI digests and destination checklist' }, ...(verification ? [{ source: 'platfolio' as const,
        freshness: 'current' as const, result: 'verified' as const, observedAt: verification.recordedAt,
        reference: 'Destination checks recorded by the recipient' }] : [])], blockers: [] };
}

export function registryHandover(store: ReviewStore, prepare: ReturnType<typeof prepareHandoverSubject>,
  installationId: string, siteOrigin: string, now = Date.now) {
  const address = (id: string, personId: string): HandoverAddress => ({ id, personId, installationId });
  const reviewResponse = (row: StoredWorkspaceReview, selection: HandoverSelection) => {
    const body = presentRegistryHandoverPlan(row, selection, siteOrigin);
    return { status: 201, body, location: body.review!.href } as const;
  };
  const ready = (record: RegistryHandover) => {
    const body = operation(record, siteOrigin);
    return { status: 202, body, location: body.link.href } as const;
  };

  async function collect(target: DeploymentAddress, input: HandoverInput) {
    const prepared = await prepare(target, input);
    if (prepared.status !== 200) return prepared;
    const { published, images, deliveryImages, contents, pin, deploymentId, deploymentRevision } = prepared;
    const source = pin.kind === 'release' && published ? {
      kind: 'release', platformId: published.platformId, releaseId: pin.releaseId, version: published.version,
    } : { kind: 'source', commit: pin.sourceCommit };
    const documents = HandoverDocumentsSchema.safeParse(HandoverDocumentNameSchema.options.flatMap((name) =>
      name in contents.files ? [{ name, text: contents.files[name as keyof typeof contents.files] }] : []));
    const selection = documents.success && HandoverSelectionSchema.safeParse({
      kind: 'registry-handover', installationId, appId: target.appId, environment: target.environment,
      deploymentId, deploymentRevision, appliedDigest: pin.digest, documentsDigest: handoverDigest(documents.data),
      details: { recipientId: input.recipientId, destination: input.destination, source, cutoff: contents.cutoff,
        restorePointId: input.restorePointId, images: images.map((image) => source.kind === 'release' ? image :
          { ...image, sourceReference: deliveryImages[image.service]?.replace(/:[^/:@]+@sha256:/, '@sha256:') }) },
    });
    if (!documents.success || !selection || !selection.success) {
      return { status: 422, reason: 'Check the source release and every pinned registry reference before handing over the app.' } as const;
    }
    return { status: 200, selection: selection.data, documents: documents.data } as const;
  }

  return {
    async plan(target: DeploymentAddress, input: HandoverInput, requestKey: string) {
      const { teamId, personId: actorId, appId, environment } = target;
      const selectionInput = { ...input, destination: input.destination.trim() };
      const key = handoverDigest(requestKey);
      const { recipientId, destination, expectedAppliedDigest, restorePointId } = selectionInput;
      const intentDigest = handoverDigest(['registry-handover', appId, environment, recipientId, destination, expectedAppliedDigest, restorePointId]);
      const prior = await store.findWorkspaceReviewByRequest(teamId, actorId, key);
      if (prior) {
        const selection = HandoverSelectionSchema.safeParse(prior.document);
        return selection.success && selection.data.installationId === installationId && prior.intentDigest === intentDigest &&
          Date.parse(prior.expiresAt) > now() ? reviewResponse(prior, selection.data) : changed;
      }
      const collected = await collect(target, selectionInput);
      if (collected.status !== 200) return collected;
      const { selection } = collected;
      const id = randomUUID();
      const expiresAt = new Date(now() + reviewLifetime).toISOString();
      const digest = handoverDigest([id, teamId, actorId, expiresAt, selection]);
      const saved = await store.reserveWorkspaceReview({ id, teamId, actorId, digest, expiresAt,
        requestKey: key, intentDigest, document: selection });
      const actual = HandoverSelectionSchema.safeParse(saved?.document);
      return saved && actual.success ? reviewResponse(saved, actual.data) : changed;
    },
    async apply(selection: HandoverSelection, row: StoredWorkspaceReview, approvalId: string) {
      if (selection.installationId !== installationId) return { status: 404 } as const;
      if (row.approvalId !== approvalId) return changed;
      const { actorId, teamId, id, digest } = row;
      const { details, appId, environment } = selection;
      if (!(await store.getTeamMember(teamId, details.recipientId)).ok) return changed;
      const prior = await store.registryHandovers.read({ ...address(id, actorId), teamId, appId, environment });
      if (prior?.digest === digest) return ready(prior);
      if (Date.parse(row.expiresAt) <= now()) return changed;
      const collected = await collect({ teamId, appId, environment, personId: actorId }, {
        recipientId: details.recipientId, destination: details.destination, expectedAppliedDigest: selection.appliedDigest,
        ...(details.restorePointId ? { restorePointId: details.restorePointId } : {}),
      });
      if (collected.status !== 200) return collected;
      if (handoverDigest(collected.selection) !== handoverDigest(selection)) return changed;
      const saved = await store.registryHandovers.publish({ id, actorId, teamId, approvalId, digest, documents: collected.documents });
      return saved ? ready(saved) : changed;
    },
    async read(input: HandoverAddress) {
      const record = await store.registryHandovers.read(input, true);
      if (!record) return { status: 404 } as const;
      const { id, teamId, digest, selection, documents, publishedAt, verification } = record;
      const body: Schema['AppHandover'] = { id, scope: scope(teamId, selection), digest, documents, publishedAt,
        details: presentDetails(selection.details), canRecordVerification: selection.details.recipientId === input.personId,
        ...(verification ? { verification } : {}) };
      return { status: 200, body } as const;
    },
    async confirm(input: HandoverAddress, confirmation: Schema['AppHandoverVerificationInput']) {
      const visible = await store.registryHandovers.read(input);
      if (visible?.selection.details.recipientId !== input.personId) return { status: 404 } as const;
      const body = await store.registryHandovers.record(input, confirmation);
      return body ? { status: 200, body } as const : { status: 409, reason: 'Compare the exact image digests and approved target before recording verification.' } as const;
    },
    async readOperation(personId: string, id: string) {
      const record = await store.registryHandovers.read(address(id, personId));
      if (record) return ready(record);
    },
  };
}
