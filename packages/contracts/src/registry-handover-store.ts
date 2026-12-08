import type { Store } from './persistence.ts';
import { handoverDigest, HandoverDocumentsSchema, HandoverSelectionSchema, HandoverVerificationSchema,
  sameHandoverCheck, verifyHandoverChecks, type HandoverDocuments, type HandoverSelection, type HandoverVerification,
  type HandoverRecorded } from './handover-evidence.ts';

export type HandoverAddress = { id: string; personId: string; installationId: string;
  teamId?: string; appId?: string; environment?: string };
type Approval = { id: string; actorId: string; teamId: string; approvalId: string; digest: string };
export type HandoverPublication = Approval & { documents: HandoverDocuments };
export type RegistryHandover = { id: string; ownerId: string; teamId: string; digest: string; selection: HandoverSelection;
  documents: HandoverDocuments; publishedAt: string; verification?: HandoverRecorded };

export interface RegistryHandovers {
  publish(input: HandoverPublication): Promise<RegistryHandover | undefined>;
  read(input: HandoverAddress, withDocuments?: boolean): Promise<RegistryHandover | undefined>;
  record(input: HandoverAddress, verification: HandoverVerification): Promise<HandoverRecorded | undefined>;
}

export function matchHandover({ installationId, teamId, appId, environment }: HandoverAddress, row: RegistryHandover) {
  return row.selection.installationId === installationId && (!teamId || teamId === row.teamId) &&
    (!appId || appId === row.selection.appId) && (!environment || environment === row.selection.environment);
}

type ReadStore = Pick<Store, 'readWorkspaceReview' | 'latestAppDeployment' | 'getTeamMember'>;
export async function approvedHandover(store: Pick<ReadStore, 'readWorkspaceReview'>, input: Approval) {
  const row = await store.readWorkspaceReview(input.id, input.actorId);
  if (!row || row.teamId !== input.teamId || row.approvalId !== input.approvalId || row.digest !== input.digest) return;
  const selection = HandoverSelectionSchema.safeParse(row.document);
  if (selection.success) return { selection: selection.data, expiresAt: row.expiresAt };
}

export function scopedHandoverVerification(row: RegistryHandover, input: HandoverAddress, confirmation: HandoverVerification) {
  const parsed = HandoverVerificationSchema.safeParse(confirmation);
  if (parsed.success && row.selection.details.recipientId === input.personId && verifyHandoverChecks(row.selection, row.digest, parsed.data)) {
    return parsed.data;
  }
}

export function memoryRegistryHandovers(store: ReadStore, now: () => string): RegistryHandovers {
  const rows = new Map<string, RegistryHandover>();

  async function read(input: HandoverAddress, withDocuments = false) {
    const row = rows.get(input.id);
    if (!row || !matchHandover(input, row)) return;
    const membership = await store.getTeamMember(row.teamId, input.personId);
    if (membership.ok && (row.selection.details.recipientId === input.personId ||
        row.ownerId === input.personId && membership.value.role === 'owner')) {
      return structuredClone({ ...row, documents: withDocuments ? row.documents : [] });
    }
  }

  return {
    read,
    async publish(input) {
      const { actorId, id, teamId, digest } = input;
      const documents = HandoverDocumentsSchema.safeParse(input.documents);
      if (!documents.success) return;
      const approved = await approvedHandover(store, input);
      if (!approved || handoverDigest(documents.data) !== approved.selection.documentsDigest) return;
      const { selection, expiresAt } = approved;
      const { appId, environment, details, deploymentId, deploymentRevision } = selection;
      const [recipient, current] = await Promise.all([
        store.getTeamMember(teamId, details.recipientId), store.latestAppDeployment({ teamId, appId, environment }),
      ]);
      const owner = await store.getTeamMember(teamId, actorId);
      if (!recipient.ok || !owner.ok || owner.value.role !== 'owner') return;
      const prior = rows.get(id);
      if (prior) return structuredClone(prior);
      const publishedAt = now();
      if (Date.parse(expiresAt) <= Date.parse(publishedAt) || current?.id !== deploymentId || current.revision !== deploymentRevision) return;
      const row = { id, ownerId: actorId, teamId, digest, selection, documents: documents.data, publishedAt };
      rows.set(id, row);
      return structuredClone(row);
    },
    async record(input, confirmation) {
      const record = await read(input);
      const verified = record && scopedHandoverVerification(record, input, confirmation);
      const row = rows.get(input.id);
      if (!row || !verified) return;
      row.verification ??= { ...verified, recipientId: input.personId, recordedAt: now() };
      if (sameHandoverCheck(row.verification, verified)) return structuredClone(row.verification);
    },
  };
}
