import { createHash } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';

type Types = components['schemas'];
export const serviceRelayPaths = {
  key: '/api/v2/bridge/service-relay/key',
  target: '/api/v2/bridge/shared-services/:serviceId/relay-target',
  inbox: '/api/v2/bridge/service-relay/messages',
  message: '/api/v2/bridge/service-relay/messages/:messageId',
  acknowledgment: '/api/v2/bridge/service-relay/messages/:messageId/acknowledgment',
} as const;

export type ServiceRelayOperation =
  | { kind: 'key'; key: Types['ServiceRelayKey']; requestKey: string }
  | { kind: 'target'; serviceId: string; contractVersion: string }
  | { kind: 'inbox'; cursor?: string; limit?: number }
  | { kind: 'message'; messageId: string; envelope: Types['ServiceRelayEnvelope']; requestKey: string }
  | { kind: 'acknowledgment'; messageId: string; requestKey: string };

export function serviceRelayTarget(operation: ServiceRelayOperation) {
  const path = serviceRelayPaths[operation.kind];
  const id = 'serviceId' in operation ? operation.serviceId : 'messageId' in operation ? operation.messageId : undefined;
  return {
    path: id === undefined ? path : path.replace(/:[A-Za-z]+/, encodeURIComponent(id)),
    purpose: 'service-relay-' + operation.kind,
    digest: createHash('sha256').update(JSON.stringify(relayFields(operation))).digest('hex'),
  };
}

function relayFields(operation: ServiceRelayOperation): readonly (string | number | null)[] {
  switch (operation.kind) {
    case 'key': {
      const { id, algorithm, publicKey } = operation.key;
      return [operation.requestKey, id, algorithm, publicKey];
    }
    case 'target': return [operation.contractVersion];
    case 'inbox': return [operation.cursor ?? null, operation.limit ?? null];
    case 'acknowledgment': return [operation.requestKey];
    case 'message': {
      const { purpose, requestId, serviceId, contractVersion, recipientInstallationId, recipientKeyId, expiresAt, ciphertext } = operation.envelope;
      return [operation.requestKey, purpose, requestId, serviceId, contractVersion, recipientInstallationId, recipientKeyId, expiresAt, ciphertext];
    }
  }
}
