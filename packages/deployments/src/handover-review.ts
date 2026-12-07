import { randomUUID } from 'node:crypto';
import type { Store } from '@platfolio/contracts';
import type { StoredWorkspaceReview } from '../../contracts/src/workspace-review.ts';
import { AppHandoverReviewSchema } from '../../contracts/src/app-handover-archive.ts';
import type { DeploymentAddress } from './deployment-reviews.ts';
import type { AppHandoverSelection, prepareAppHandover } from './handover-subject.ts';
import { handoverSha256, verifyAppHandoverArchive } from './handover-archive.ts';

type Prepared = Extract<Awaited<ReturnType<ReturnType<typeof prepareAppHandover>>>, { status: 200 }>;
type ReviewStore = Pick<Store, 'findWorkspaceReviewByRequest' | 'reserveWorkspaceReview' | 'readWorkspaceReview' | 'appHandoverArchives'>;
const reviewLifetime = 30 * 60_000;
const changed = { status: 409, reason: 'The handover changed. Review the current deployment and prepare a fresh package.' } as const;

function handoverReview(row: StoredWorkspaceReview | undefined, address: DeploymentAddress) {
  if (!row || row.teamId !== address.teamId || row.actorId !== address.personId) return;
  const decoded = AppHandoverReviewSchema.safeParse(row.document);
  if (!decoded.success || decoded.data.appId !== address.appId || decoded.data.environment !== address.environment) return;
  return { id: row.id, digest: row.digest, expiresAt: row.expiresAt, approvalId: row.approvalId, selection: decoded.data };
}

function reviewSelection(address: DeploymentAddress, selection: AppHandoverSelection, prepared: Prepared) {
  return AppHandoverReviewSchema.safeParse({
    kind: 'app-handover', appId: address.appId, environment: address.environment,
    destination: selection.destination, recipientId: selection.recipientId, restorePointId: selection.restorePointId,
    deploymentId: prepared.deploymentId, deploymentRevision: prepared.deploymentRevision, appliedDigest: prepared.pin.digest,
    archiveDigest: prepared.bundle.digest, filename: prepared.bundle.filename, cutoff: prepared.bundle.cutoff,
    source: prepared.source, images: prepared.images, backupSchema: prepared.backupSchema,
  });
}

/** Keep the approved review and exact archive selection in one spoke-local operation. */
export function appHandoverReviews(store: ReviewStore, prepare: ReturnType<typeof prepareAppHandover>, now = Date.now) {
  return {
    async preview(address: DeploymentAddress, selection: AppHandoverSelection, requestKey: string) {
      const { teamId, personId, appId, environment } = address;
      const intentDigest = handoverSha256(JSON.stringify(['app-handover', appId, environment,
        selection.destination, selection.recipientId, selection.restorePointId, selection.expectedAppliedDigest]));
      const previous = await store.findWorkspaceReviewByRequest(teamId, personId, requestKey);
      if (previous) {
        const review = handoverReview(previous, address);
        return review && previous.intentDigest === intentDigest && Date.parse(review.expiresAt) > now()
          ? { status: 200, review } as const : changed;
      }
      const candidate = await prepare(address, selection);
      if (candidate.status !== 200) return candidate;
      const document = reviewSelection(address, selection, candidate);
      if (!document.success) return { status: 422, reason: 'Choose a valid recipient, destination, and restore point for this app.' } as const;
      const id = randomUUID();
      const expiresAt = new Date(now() + reviewLifetime).toISOString();
      const digest = 'sha256:' + handoverSha256(JSON.stringify([id, teamId, personId, expiresAt, document.data]));
      const saved = await store.reserveWorkspaceReview({ id, teamId, actorId: personId, requestKey, digest, expiresAt, intentDigest, document: document.data });
      const review = handoverReview(saved, address);
      return review ? { status: 200, review } as const : changed;
    },
    async publish(address: DeploymentAddress, id: string, approvalId: string) {
      const review = handoverReview(await store.readWorkspaceReview(id, address.personId), address);
      if (!review) return { status: 404 } as const;
      if (review.approvalId !== approvalId) return { status: 409, reason: 'Approve the exact handover review before sharing the package.' } as const;
      const { archiveDigest, deploymentId, deploymentRevision, appliedDigest, recipientId, destination, restorePointId } = review.selection;
      const approval = { id, teamId: address.teamId, actorId: address.personId, approvalId, archiveDigest };
      const ready = { status: 200, id, selection: review.selection } as const;
      if (await store.appHandoverArchives.published(approval)) return ready;
      if (Date.parse(review.expiresAt) <= now()) return changed;
      const candidate = await prepare(address, { recipientId, destination, expectedAppliedDigest: appliedDigest,
        ...(restorePointId ? { restorePointId } : {}) });
      if (candidate.status !== 200) return candidate;
      if (candidate.bundle.digest !== archiveDigest || candidate.deploymentId !== deploymentId || candidate.deploymentRevision !== deploymentRevision) return changed;
      try {
        verifyAppHandoverArchive(candidate.bundle.archive, archiveDigest);
      } catch {
        return { status: 422, reason: 'The handover package could not be verified. Prepare a fresh copy before sharing it.' } as const;
      }
      return await store.appHandoverArchives.publish({ ...approval, archive: candidate.bundle.archive }) ? ready : changed;
    },
  };
}
