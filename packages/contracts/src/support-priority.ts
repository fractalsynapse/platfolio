import { createHash } from 'node:crypto';
import { developmentCycle } from './development-subscription.ts';
import { teamPriorityETag, type TeamPriorityBallot } from './team-priority.ts';

export type SupportIntentWrite = {
  projectId: string; reportAlias: string; reporterLinkId: string; credits: number;
  returnContinuationId: string; priorReservationId?: string;
};
export type SupportAllocation = 'reserved' | 'support_used' | 'converted' | 'released';
export type SupportReservation = {
  id: string; periodId: string; credits: number; activeCredits: number;
  state: SupportAllocation | 'expired' | 'funding_reversed'; revision: number; observedAt: string; reservedAt: string; proposalId?: string; supportUsedAt?: string;
};
export type SupportIntent = {
  id: string; projectId: string; publisherId: string; reporterId: string; reportAlias: string;
  payload: SupportIntentWrite; expiresAt: string; result?: { teamId: string; digest: string; key: string; reservationId: string };
};
export type SupportSettlement = {
  action: 'use_for_support' | 'convert' | 'release'; revision: number; responseEvidenceId?: string; proposalId?: string;
};
export type SupportPriorityError = { status: 404 | 409 | 422; reason?: string };
export type SupportPriorityClock = { teamId: string; at: string };
export type SupportPriorityApproval = { intentId: string; reporterId: string; teamId: string; digest: string; key: string; now: string; clock?: SupportPriorityClock };

export interface SupportPriorityStore {
  registerSupportIntent(publisherId: string, reporterId: string, key: string, input: SupportIntentWrite, now: string): Promise<SupportIntent | SupportPriorityError>;
  registerSupportIntent(publisherId: string, reporterId: string, key: string, input: SupportIntentWrite, now: string,
    clock?: SupportPriorityClock): Promise<SupportIntent | SupportPriorityError>;
  readSupportIntent(projectId: string, intentId: string): Promise<SupportIntent | undefined>;
  approveSupportIntent(command: SupportPriorityApproval, projectId: string): Promise<SupportIntent | SupportPriorityError>;
  readSupportReservation(projectId: string, publisherId: string, id: string, now: string): Promise<SupportReservation | undefined>;
  readSupportReservation(projectId: string, publisherId: string, id: string, now: string, clock?: SupportPriorityClock): Promise<SupportReservation | undefined>;
  supportReservationOwnedBy(projectId: string, publisherId: string, id: string, teamId: string, personId: string, now: string): Promise<boolean>;
  supportReservationOwnedBy(projectId: string, publisherId: string, id: string, teamId: string, personId: string, now: string,
    clock?: SupportPriorityClock): Promise<boolean>;
  settleSupportReservation(projectId: string, publisherId: string, id: string, key: string, input: SupportSettlement,
    now: string): Promise<SupportReservation | SupportPriorityError>;
  settleSupportReservation(projectId: string, publisherId: string, id: string, key: string, input: SupportSettlement,
    now: string, clock?: SupportPriorityClock): Promise<SupportReservation | SupportPriorityError>;
}

export function supportCreditDigest(intent: SupportIntent, teamId: string, budget: TeamPriorityBallot['budget']) {
  return 'sha256:' + createHash('sha256').update(JSON.stringify([
    intent.id, intent.projectId, intent.reporterId, intent.reportAlias, intent.payload.credits,
    intent.payload.priorReservationId ?? null, intent.expiresAt, teamPriorityETag(budget, teamId),
  ])).digest('hex');
}

export function supportReservationView(row: {
  id: string; cycleStart: Date; credits: number; state: SupportAllocation; revision: number; reservedAt: Date; reversedUnits?: number;
  proposalId?: string | null; supportUsedAt?: Date | null;
}, now: string, cycleTime = now): SupportReservation {
  const startsAt = row.cycleStart.toISOString();
  const active = startsAt === developmentCycle(new Date(cycleTime)).cycleStart;
  const liveUnits = row.credits - (row.reversedUnits ?? 0);
  const state = row.state === 'released' ? row.state : !active ? 'expired' : liveUnits === 0 ? 'funding_reversed' : row.state;
  return {
    id: row.id, periodId: startsAt.slice(0, 7), credits: row.credits,
    activeCredits: active && state !== 'released' ? liveUnits : 0, state,
    revision: row.revision, observedAt: now, reservedAt: row.reservedAt.toISOString(), ...(row.proposalId ? { proposalId: row.proposalId } : {}),
    ...(row.supportUsedAt ? { supportUsedAt: row.supportUsedAt.toISOString() } : {}),
  };
}
