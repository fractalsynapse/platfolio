import type { z } from 'zod';
import type { ServiceEnvironment } from './service-drafts.ts';
import type { PreparedServiceRelaySchema, ServiceConsumerScopeSchema } from './service-relay-crypto.ts';
import type { ServiceRelayKey, ServiceRelayReceipt } from './service-relay.ts';
import type { ServiceBindingAccess, ServiceBindingSuccessorResult } from './service-binding-peer.ts';

export type ConsumerScope = z.infer<typeof ServiceConsumerScopeSchema>;
export type PreparedServiceMessage = z.infer<typeof PreparedServiceRelaySchema>;
export type ConsumerBindingAction = 'bind' | 'revoke';
export type ConsumerBindingWork = { planId: string; actorId: string; approvalId: string; state: 'queued' | 'uncertain' | 'succeeded';
  startedAt: string; observedAt?: string };
export type ConsumerSuccessorWork = ConsumerBindingWork & { successorId: string; proof?: ServiceBindingSuccessorResult };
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
    providerDeployment?: { id: string; revision: number } };
};

type Select = { installationId: string; id: string };
type Scope = ServiceEnvironment & { direction: SpokeServiceRequest['direction']; serviceId?: string };

export interface SpokeServiceRequests {
  get(selector: Select): Promise<SpokeServiceRequest | undefined>;
  byKey(installationId: string, key: string): Promise<SpokeServiceRequest | undefined>;
  list(scope: Scope): Promise<SpokeServiceRequest[]>;
  pending(installationId: string, time: string, limit: number): Promise<SpokeServiceRequest[]>;
  pendingBindings(installationId: string, limit: number): Promise<SpokeServiceRequest[]>;
  hasPlacement(appId: string, environment: string): Promise<boolean>;
  reserve(record: SpokeServiceRequest, owner?: string): Promise<SpokeServiceRequest | undefined>;
  update(selector: Select, owner: string | undefined, write: (record: SpokeServiceRequest) => SpokeServiceRequest | undefined): Promise<SpokeServiceRequest | undefined>;
}
