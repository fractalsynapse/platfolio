import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Store } from './persistence.ts';

const sha256 = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const address = z.strictObject({ id: z.uuid(), teamId: z.string().min(1).max(160), appId: z.uuid(),
  environment: z.enum(['production', 'staging']), personId: z.string().min(1).max(160) });
const publication = address.omit({ appId: true, environment: true, personId: true }).extend({
  actorId: z.string().min(1).max(160), approvalId: z.uuid(), archiveDigest: sha256,
});

export const AppHandoverReviewSchema = address.omit({ id: true, teamId: true, personId: true }).extend({
  kind: z.literal('app-handover'), recipientId: z.string().min(1).max(160), destination: z.string().min(1).max(160),
  deploymentId: z.uuid(), deploymentRevision: z.number().int().nonnegative(), archiveDigest: sha256,
});

type ArchiveRead = z.infer<typeof address>;
type ArchivePublication = z.infer<typeof publication> & { archive: Uint8Array };
export type AppHandoverArchive = { archive: Uint8Array; digest: string; createdAt: string };

export interface AppHandoverArchives {
  publish(input: ArchivePublication): Promise<boolean>;
  read(input: ArchiveRead): Promise<AppHandoverArchive | undefined>;
}

export const appHandoverReadAddress = (input: ArchiveRead) => address.safeParse(input);

function digest(archive: Uint8Array) {
  return 'sha256:' + createHash('sha256').update(archive).digest('hex');
}

export function appHandoverPublication({ archive, ...scope }: ArchivePublication) {
  const parsed = publication.safeParse(scope);
  if (!parsed.success || !archive.byteLength || archive.byteLength > 4 * 1024 * 1024) return;
  // Snapshot the bytes before authorization or database calls can yield to a caller.
  const bytes = Uint8Array.from(archive);
  if (digest(bytes) === parsed.data.archiveDigest) return { ...parsed.data, archive: bytes };
}

export function verifiedHandoverArchive(archive: Uint8Array, expectedDigest: string, createdAt: string) {
  if (digest(archive) === expectedDigest) return { archive: Uint8Array.from(archive), digest: expectedDigest, createdAt };
}

export function memoryAppHandoverArchives(store: Pick<Store, 'readWorkspaceReview' | 'latestAppDeployment' | 'getTeamMember'>,
  now: () => string): AppHandoverArchives {
  const archives = new Map<string, AppHandoverArchive & { scope: Omit<ArchiveRead, 'personId'>; recipientId: string }>();
  return {
    async publish(input) {
      const candidate = appHandoverPublication(input);
      if (!candidate) return false;
      const { id, teamId, actorId, approvalId, archive, archiveDigest } = candidate;
      const review = await store.readWorkspaceReview(id, actorId);
      const approved = AppHandoverReviewSchema.safeParse(review?.document);
      if (!approved.success || review?.teamId !== teamId || review.approvalId !== approvalId || approved.data.archiveDigest !== archiveDigest) return false;
      const { appId, environment, recipientId, deploymentId, deploymentRevision } = approved.data;
      const scope = { id, teamId, appId, environment };
      const [owner, recipient, active] = await Promise.all([
        store.getTeamMember(teamId, actorId), store.getTeamMember(teamId, recipientId), store.latestAppDeployment(scope),
      ]);
      if (!owner.ok || owner.value.role !== 'owner' || !recipient.ok) return false;
      const previous = archives.get(id);
      if (previous) return previous.digest === archiveDigest;
      const createdAt = now();
      if (Date.parse(review.expiresAt) <= Date.parse(createdAt) || active?.id !== deploymentId || active.revision !== deploymentRevision) return false;
      archives.set(id, { archive, digest: archiveDigest, createdAt, scope, recipientId });
      return true;
    },
    async read(input) {
      const parsed = appHandoverReadAddress(input);
      if (!parsed.success) return;
      const { id, teamId, appId, environment, personId } = parsed.data;
      const row = archives.get(id);
      if (row?.scope.teamId !== teamId || row.scope.appId !== appId || row.scope.environment !== environment || row.recipientId !== personId) return;
      if ((await store.getTeamMember(teamId, personId)).ok) return verifiedHandoverArchive(row.archive, row.digest, row.createdAt);
    },
  };
}
