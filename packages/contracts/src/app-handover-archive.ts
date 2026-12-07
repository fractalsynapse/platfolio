import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Store } from './persistence.ts';
import { appHandoverVerificationInput, sameHandoverVerification,
  type AppHandoverVerification, type AppHandoverVerificationInput } from './app-handover-verification.ts';

const sha256 = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const address = z.strictObject({ id: z.uuid(), teamId: z.string().min(1).max(160), appId: z.uuid(),
  environment: z.enum(['production', 'staging']), personId: z.string().min(1).max(160) });
const publication = address.omit({ appId: true, environment: true, personId: true }).extend({
  actorId: z.string().min(1).max(160), approvalId: z.uuid(), archiveDigest: sha256,
});

export const AppHandoverReviewSchema = address.omit({ id: true, teamId: true, personId: true }).extend({
  kind: z.literal('app-handover'), recipientId: z.string().min(1).max(160), destination: z.string().min(1).max(160),
  deploymentId: z.uuid(), deploymentRevision: z.number().int().nonnegative(), archiveDigest: sha256,
  appliedDigest: sha256, filename: z.string().regex(/^[a-z0-9-]+-(production|staging)-handover\.zip$/).max(128),
  restorePointId: z.uuid().optional(), cutoff: z.iso.datetime().optional(),
});

type ArchiveRead = z.infer<typeof address>;
type ArchiveApproval = z.infer<typeof publication>;
type ArchivePublication = ArchiveApproval & { archive: Uint8Array };
export type AppHandoverArchive = { archive: Uint8Array; digest: string; createdAt: string };

export interface AppHandoverArchives {
  publish(input: ArchivePublication): Promise<boolean>;
  published(input: ArchiveApproval): Promise<boolean>;
  read(input: ArchiveRead): Promise<AppHandoverArchive | undefined>;
  recordDestination(input: ArchiveRead, verification: AppHandoverVerificationInput): Promise<AppHandoverVerification | undefined>;
  readDestination(input: ArchiveRead): Promise<AppHandoverVerification | undefined>;
}

export const appHandoverReadAddress = (input: ArchiveRead) => address.safeParse(input);
export const appHandoverApproval = (input: ArchiveApproval) => publication.safeParse(input);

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
  const archives = new Map<string, AppHandoverArchive & { scope: Omit<ArchiveRead, 'personId'>; recipientId: string; ownerId: string;
    destination: string; hasRestorePoint: boolean; verification?: AppHandoverVerification }>();

  async function approval({ id, teamId, actorId, approvalId, archiveDigest }: ArchiveApproval) {
    const review = await store.readWorkspaceReview(id, actorId);
    const approved = AppHandoverReviewSchema.safeParse(review?.document);
    if (!approved.success || review?.teamId !== teamId || review.approvalId !== approvalId || approved.data.archiveDigest !== archiveDigest) return;
    return { review, approved: approved.data };
  }

  async function authorized(teamId: string, actorId: string, recipientId: string) {
    const [owner, recipient] = await Promise.all([
      store.getTeamMember(teamId, actorId), store.getTeamMember(teamId, recipientId),
    ]);
    return owner.ok && owner.value.role === 'owner' && recipient.ok;
  }

  async function scopedArchive(input: ArchiveRead, ownerMayRead: boolean) {
    const parsed = appHandoverReadAddress(input);
    if (!parsed.success) return;
    const { id, teamId, appId, environment, personId } = parsed.data;
    const row = archives.get(id);
    if (row?.scope.teamId !== teamId || row.scope.appId !== appId || row.scope.environment !== environment) return;
    const member = await store.getTeamMember(teamId, personId);
    if (member.ok && (personId === row.recipientId || ownerMayRead && personId === row.ownerId && member.value.role === 'owner')) return row;
  }

  return {
    async publish(input) {
      const candidate = appHandoverPublication(input);
      if (!candidate) return false;
      const { id, teamId, actorId, archive, archiveDigest } = candidate;
      const granted = await approval(candidate);
      if (!granted) return false;
      const { review, approved } = granted;
      const { appId, environment, recipientId, deploymentId, deploymentRevision, destination, restorePointId } = approved;
      const scope = { id, teamId, appId, environment };
      const [allowed, active] = await Promise.all([authorized(teamId, actorId, recipientId), store.latestAppDeployment(scope)]);
      if (!allowed) return false;
      const previous = archives.get(id);
      if (previous) return previous.digest === archiveDigest;
      const createdAt = now();
      if (Date.parse(review.expiresAt) <= Date.parse(createdAt) || active?.id !== deploymentId || active.revision !== deploymentRevision) return false;
      archives.set(id, { archive, digest: archiveDigest, createdAt, scope, recipientId, ownerId: actorId,
        destination, hasRestorePoint: Boolean(restorePointId) });
      return true;
    },
    async published(input) {
      const parsed = appHandoverApproval(input);
      if (!parsed.success) return false;
      const granted = await approval(parsed.data);
      if (!granted || !await authorized(parsed.data.teamId, parsed.data.actorId, granted.approved.recipientId)) return false;
      return archives.get(parsed.data.id)?.digest === parsed.data.archiveDigest;
    },
    async read(input) {
      const row = await scopedArchive(input, false);
      if (row) return verifiedHandoverArchive(row.archive, row.digest, row.createdAt);
    },
    async recordDestination(input, confirmation) {
      const parsed = appHandoverVerificationInput(confirmation);
      if (!parsed.success) return;
      const row = await scopedArchive(input, false);
      const { archiveDigest, destination, checks } = parsed.data;
      if (!row || row.digest !== archiveDigest || row.destination !== destination ||
          row.hasRestorePoint !== (checks.data === 'confirmed')) return;
      row.verification ??= { ...parsed.data, recipientId: row.recipientId, recordedAt: now() };
      if (sameHandoverVerification(row.verification, parsed.data)) return structuredClone(row.verification);
    },
    async readDestination(input) {
      return structuredClone((await scopedArchive(input, true))?.verification);
    },
  };
}
