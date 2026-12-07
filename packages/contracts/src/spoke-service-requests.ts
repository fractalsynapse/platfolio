import type { z } from 'zod';
import type { ServiceEnvironment } from './service-drafts.ts';
import type { PreparedServiceRelaySchema, ServiceConsumerScopeSchema } from './service-relay-crypto.ts';
import type { ServiceRelayKey, ServiceRelayReceipt } from './service-relay.ts';

export type ConsumerScope = z.infer<typeof ServiceConsumerScopeSchema>;
export type PreparedServiceMessage = z.infer<typeof PreparedServiceRelaySchema>;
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
  acceptedMessage?: string;
  appName: string;
  teamName: string;
  workspaceName?: string;
  startedAt: string;
  outbox?: PreparedServiceMessage;
  receipt?: ServiceRelayReceipt;
  deliveryFailedAt?: string;
  retryAt?: string;
  decision?: { choice: 'approve' | 'deny'; messageId: string; at: string; digest?: string };
};

type Select = { installationId: string; id: string };
type Scope = ServiceEnvironment & { direction: SpokeServiceRequest['direction']; serviceId?: string };

export interface SpokeServiceRequests {
  get(selector: Select): Promise<SpokeServiceRequest | undefined>;
  byKey(installationId: string, key: string): Promise<SpokeServiceRequest | undefined>;
  list(scope: Scope): Promise<SpokeServiceRequest[]>;
  pending(installationId: string, time: string, limit: number): Promise<SpokeServiceRequest[]>;
  reserve(record: SpokeServiceRequest, owner?: string): Promise<SpokeServiceRequest | undefined>;
  update(selector: Select, owner: string | undefined, write: (record: SpokeServiceRequest) => SpokeServiceRequest | undefined): Promise<SpokeServiceRequest | undefined>;
}
