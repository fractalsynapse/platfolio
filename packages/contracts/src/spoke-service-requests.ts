import type { z } from 'zod';
import { sameServiceEnvironment, type ServiceEnvironment } from './service-drafts.ts';
import type { PreparedServiceRelaySchema, ServiceConsumerScopeSchema } from './service-relay-crypto.ts';
import type { ServiceRelayKey, ServiceRelayReceipt } from './service-relay.ts';
import type { ServiceBindingAccess, ServiceBindingSuccessorResult } from './service-binding-peer.ts';

export type ConsumerScope = z.infer<typeof ServiceConsumerScopeSchema>;
export type PreparedServiceMessage = z.infer<typeof PreparedServiceRelaySchema>;
export type ConsumerBindingAction = 'bind' | 'revoke';
export type ConsumerBindingWork = { planId: string; actorId: string; approvalId: string; state: 'queued' | 'uncertain' | 'succeeded';
  startedAt: string; observedAt?: string };
export type ConsumerSuccessorWork = ConsumerBindingWork & { successorId: string; proof?: ServiceBindingSuccessorResult; restoring?: boolean };
export type SpokeServiceRequest = {
  id: string;
  requestId: string;
  key: string;
  direction: 'incoming' | 'outgoing';
  scope: ServiceEnvironment;
  consumer: ConsumerScope;
  serviceId: string;
  contractVersion: string;
  peerId: string;
  peerKey?: ServiceRelayKey;
  bindingAccess?: ServiceBindingAccess;
  bindingCallback?: string;
  placement?: 'placing' | 'placed' | 'revoking' | 'revoked';
  placementKeys?: { place?: string; revoke?: string };
  consumerWork?: Partial<Record<ConsumerBindingAction, ConsumerBindingWork>>;
  successorWork?: ConsumerSuccessorWork;
  successorCutover?: ConsumerSuccessorWork;
  cancelledCutovers?: Record<string, ConsumerSuccessorWork>;
  acceptedMessage?: string;
  appName: string;
  teamName: string;
  workspaceName?: string;
  startedAt: string;
  outbox?: PreparedServiceMessage;
  receipt?: ServiceRelayReceipt;
  deliveryFailedAt?: string;
  retryAt?: string;
  decision?: { choice: 'approve' | 'deny'; messageId: string; at: string; digest?: string; providerApiOrigin?: string;
    providerDeployment?: { id: string; revision: number }; providerPublicationId?: string };
};

type Select = { installationId: string; id: string };
type Scope = ServiceEnvironment & { direction: SpokeServiceRequest['direction']; serviceId?: string };
export type CompletedServiceCutover = Select & { successorId: string; planId: string; proof: ServiceBindingSuccessorResult; observedAt: string };

export function completeConsumerCutover(previous: SpokeServiceRequest | undefined, successor: SpokeServiceRequest | undefined,
  intent: CompletedServiceCutover): [SpokeServiceRequest, SpokeServiceRequest] | undefined {
  const work = previous?.successorCutover;
  if (!previous || !successor || previous.scope.installationId !== intent.installationId || previous.id !== intent.id ||
      previous.id === successor.id || successor.id !== intent.successorId || !sameServiceEnvironment(previous.scope, successor.scope) ||
      previous.direction !== 'outgoing' || successor.direction !== 'outgoing' || work?.state !== 'queued' || work.planId !== intent.planId ||
      work.restoring || work.successorId !== successor.id || previous.placement !== 'placed' || successor.placement || intent.proof.state !== 'retired') return;
  const { planId, actorId, approvalId, startedAt } = work;
  const completed = { planId, actorId, approvalId, startedAt, state: 'succeeded', observedAt: intent.observedAt } as const;
  return [
    { ...previous, placement: 'revoked', consumerWork: { ...previous.consumerWork, revoke: completed },
      successorCutover: { ...work, ...completed, proof: intent.proof } },
    { ...successor, placement: 'placed', consumerWork: { bind: completed } },
  ];
}

export interface SpokeServiceRequests {
  get(selector: Select): Promise<SpokeServiceRequest | undefined>;
  byKey(installationId: string, key: string): Promise<SpokeServiceRequest | undefined>;
  list(scope: Scope): Promise<SpokeServiceRequest[]>;
  pending(installationId: string, time: string, limit: number): Promise<SpokeServiceRequest[]>;
  pendingBindings(installationId: string, limit: number): Promise<SpokeServiceRequest[]>;
  hasPlacement(appId: string, environment: string): Promise<boolean>;
  reserve(record: SpokeServiceRequest, owner?: string): Promise<SpokeServiceRequest | undefined>;
  update(selector: Select, owner: string | undefined, write: (record: SpokeServiceRequest) => SpokeServiceRequest | undefined): Promise<SpokeServiceRequest | undefined>;
  completeCutover(intent: CompletedServiceCutover): Promise<boolean>;
}
