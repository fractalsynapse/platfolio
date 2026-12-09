import { createHash } from 'node:crypto';
import type { CustomerHostingCommand } from '../packages/contracts/src/customer-hosting-commands.ts';
import { openServiceRelayMessage, sealServiceRelayMessage, ServiceRelayMessagePageSchema, ServiceRelayReceiptSchema,
  ServiceRelayTargetSchema } from '../packages/contracts/src/service-relay-crypto.ts';
import type { customerMarketplaceConnection } from './customer-marketplace-connection.ts';

export type ServiceRelayCommand = Extract<CustomerHostingCommand, { action: 'marketplace-prepare-service-message' |
  'marketplace-send-service-message' | 'marketplace-read-service-messages' | 'marketplace-acknowledge-service-message' }>;

export function customerServiceRelay(marketplace: ReturnType<typeof customerMarketplaceConnection>) {
  return async (command: ServiceRelayCommand): Promise<{ status: number; body?: unknown }> => {
    if (command.action === 'marketplace-prepare-service-message' && !await marketplace.registerServiceRelay()) return { status: 503 };
    const identity = await marketplace.serviceRelayIdentity();
    if (!identity) return { status: 404 };
    const { installationId, credential, keys } = identity;
    switch (command.action) {
      case 'marketplace-prepare-service-message': {
        const { id, requestId, serviceId, contractVersion, bindingCallback, recipient } = command.body;
        let { payload } = command.body;
        let destination = recipient;
        if (payload.purpose === 'request') {
          if (recipient) return { status: 422 };
          const result = await marketplace.serviceRelay({ kind: 'target', serviceId, contractVersion }, credential);
          if (result.status !== 200) return { status: result.status === 404 ? 404 : 503 };
          const target = ServiceRelayTargetSchema.safeParse(result.body).data;
          if (target?.serviceId !== serviceId || target.contractVersion !== contractVersion) return { status: 503 };
          destination = target;
          if (bindingCallback) {
            const service = await marketplace.sharedServices({ serviceId, contractVersion });
            if (service.status !== 200 || !service.body || typeof service.body !== 'object' ||
                !('items' in service.body) || !Array.isArray(service.body.items)) return { status: 503 };
            if (service.body.items.some((item) => item?.id === serviceId && ['identity', 'oidc'].includes(item.capability))) {
              const key = await marketplace.serviceBindingSigningKey(credential);
              if (!key) return { status: 503 };
              payload = { ...payload, bindingAccess: { callback: bindingCallback, publicKey: key.publicKey } };
            }
          }
        }
        if (!destination || destination.installationId === installationId) return { status: 422 };
        const envelope = await sealServiceRelayMessage(id, installationId, { requestId, serviceId, contractVersion, purpose: payload.purpose,
          recipientInstallationId: destination.installationId, recipientKeyId: destination.key.id,
          expiresAt: new Date(Date.now() + 23 * 60 * 60_000).toISOString() }, destination.key, payload);
        return { status: 200, body: { id, senderKeyId: keys.public.id, envelope } };
      }
      case 'marketplace-send-service-message': {
        const { id, senderKeyId, envelope } = command.body;
        if (keys.public.id !== senderKeyId) return { status: 409 };
        const result = await marketplace.serviceRelay({ kind: 'message', messageId: id, requestKey: id, envelope }, credential);
        if (result.status !== 200) return { status: result.status };
        const receipt = ServiceRelayReceiptSchema.safeParse(result.body).data;
        return receipt?.id === id ? { status: 200, body: receipt } : { status: 503 };
      }
      case 'marketplace-read-service-messages': {
        const { cursor, limit } = command.body;
        const result = await marketplace.serviceRelay({ kind: 'inbox', ...(cursor ? { cursor } : {}), ...(limit ? { limit } : {}) }, credential);
        if (result.status !== 200) return { status: result.status };
        const page = ServiceRelayMessagePageSchema.safeParse(result.body).data;
        if (!page) return { status: 503 };
        const received = await Promise.all(page.items.map(async ({ envelope, ...message }) => {
          const payload = await openServiceRelayMessage(message.id, message.senderInstallationId, installationId, envelope, keys);
          if (!payload) return;
          const { ciphertext: _, ...route } = envelope;
          return { ...message, route, payload };
        }));
        return { status: 200, body: { items: received.filter((item) => item !== undefined), ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}) } };
      }
      case 'marketplace-acknowledge-service-message': {
        const { id } = command.body;
        const requestKey = createHash('sha256').update('relay-acknowledgment:' + id).digest('hex');
        return { status: (await marketplace.serviceRelay({ kind: 'acknowledgment', messageId: id, requestKey }, credential)).status };
      }
    }
  };
}
