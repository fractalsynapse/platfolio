import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { ServiceRelayEnvelope, ServiceRelayKey } from './service-relay.ts';
import { ServiceBindingAccessSchema, ServiceBindingApiOriginSchema } from './service-binding-peer.ts';

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/);
export const ServiceConsumerScopeSchema = z.strictObject({ installationId: id, teamId: id, appId: id, environment: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/) });
export const ServiceRequestPayloadSchema = z.strictObject({ purpose: z.literal('request'), consumer: ServiceConsumerScopeSchema,
  appName: z.string().min(1).max(120), teamName: z.string().min(1).max(120), workspaceName: z.string().min(1).max(100).optional(),
  bindingAccess: ServiceBindingAccessSchema.optional() });
export const ServiceDecisionPayloadSchema = z.strictObject({ purpose: z.literal('decision'), consumer: ServiceConsumerScopeSchema,
  decision: z.enum(['approve', 'deny']), note: z.string().min(1).max(500).optional(),
  providerApiOrigin: ServiceBindingApiOriginSchema.optional() });
const payload = z.discriminatedUnion('purpose', [ServiceRequestPayloadSchema, ServiceDecisionPayloadSchema]);
const message = z.strictObject({ context: z.string().max(3000), payload });

export type ServiceRelayPayload = z.infer<typeof payload>;
export type ServiceRelayKeyPair = { public: ServiceRelayKey; privateKey: string };
export type ServiceRelayRoute = Omit<ServiceRelayEnvelope, 'ciphertext'>;
export const ServiceRelayKeySchema = z.strictObject({ id, algorithm: z.literal('x25519-sealed-box-v1'), publicKey: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
export const ServiceRelayEnvelopeSchema = z.strictObject({ purpose: z.enum(['request', 'decision']), requestId: id,
  serviceId: id, contractVersion: z.string().min(1).max(64), recipientInstallationId: id, recipientKeyId: id,
  expiresAt: z.iso.datetime({ offset: true }), ciphertext: z.string().min(64).max(32768).regex(/^[A-Za-z0-9_-]+$/) });
export const ServiceRelayReceiptSchema = z.strictObject({ id, acceptedAt: z.iso.datetime({ offset: true }) });
export const ServiceRelayMessageSchema = ServiceRelayReceiptSchema.extend({ senderInstallationId: id, senderKey: ServiceRelayKeySchema, envelope: ServiceRelayEnvelopeSchema });
export const ServiceRelayMessagePageSchema = z.strictObject({
  items: ServiceRelayMessageSchema.array().max(100), nextCursor: z.string().max(2048).optional(),
});
export const ServiceRelayTargetSchema = z.strictObject({ serviceId: id, contractVersion: z.string().min(1).max(64), installationId: id, key: ServiceRelayKeySchema });
export const ServiceRelayPrepareSchema = z.strictObject({ id, requestId: id, serviceId: id, contractVersion: z.string().min(1).max(64),
  payload, bindingCallback: ServiceBindingAccessSchema.shape.callback.optional(),
  recipient: z.strictObject({ installationId: id, key: ServiceRelayKeySchema }).optional() });
export const PreparedServiceRelaySchema = z.strictObject({ id, senderKeyId: id, envelope: ServiceRelayEnvelopeSchema });
export const ReceivedServiceRelaySchema = ServiceRelayMessageSchema.omit({ envelope: true }).extend({
  route: ServiceRelayEnvelopeSchema.omit({ ciphertext: true }), payload,
});
export const ReceivedServiceRelayPageSchema = z.strictObject({ items: ReceivedServiceRelaySchema.array().max(100), nextCursor: z.string().max(2048).optional() });
export const ServiceRelayPollSchema = z.strictObject({ limit: z.number().int().min(1).max(100).optional(), cursor: z.string().min(1).max(2048).optional() });
export const ServiceRelayAckSchema = z.strictObject({ id });

async function sodium() {
  const library = (await import('libsodium-wrappers-sumo')).default;
  await library.ready;
  return library;
}

export async function createServiceRelayKey(): Promise<ServiceRelayKeyPair> {
  const library = await sodium();
  const { publicKey, privateKey } = library.crypto_box_keypair();
  try {
    return { public: { id: randomUUID(), algorithm: 'x25519-sealed-box-v1', publicKey: Buffer.from(publicKey).toString('base64url') },
      privateKey: Buffer.from(privateKey).toString('base64url') };
  } finally { library.memzero(privateKey); }
}

function context(id: string, sender: string, route: ServiceRelayRoute) {
  const { purpose, requestId, serviceId, contractVersion, recipientInstallationId, recipientKeyId, expiresAt } = route;
  return JSON.stringify(['platfolio-service-relay-v1', id, sender, purpose, requestId, serviceId, contractVersion,
    recipientInstallationId, recipientKeyId, expiresAt]);
}

function scoped(value: ServiceRelayPayload, sender: string, route: ServiceRelayRoute) {
  const consumer = route.purpose === 'request' ? sender : route.recipientInstallationId;
  return value.purpose === route.purpose && value.consumer.installationId === consumer;
}

export async function sealServiceRelayMessage(id: string, sender: string, route: ServiceRelayRoute,
  recipient: ServiceRelayKey, value: ServiceRelayPayload): Promise<ServiceRelayEnvelope> {
  const checked = payload.parse(value);
  if (recipient.id !== route.recipientKeyId || !scoped(checked, sender, route)) throw new Error('Relay destination does not match the message');
  const library = await sodium();
  const body = new TextEncoder().encode(JSON.stringify({ context: context(id, sender, route), payload: checked }));
  try {
    const encrypted = library.crypto_box_seal(body, Buffer.from(recipient.publicKey, 'base64url'));
    return { ...route, ciphertext: Buffer.from(encrypted).toString('base64url') };
  } finally { library.memzero(body); }
}

export async function sealServiceBindingCredential(recipient: ServiceRelayKey, value: object) {
  const { publicKey } = ServiceRelayKeySchema.parse(recipient);
  const library = await sodium();
  const contents = new TextEncoder().encode(JSON.stringify(value));
  try {
    return Buffer.from(library.crypto_box_seal(contents, Buffer.from(publicKey, 'base64url'))).toString('base64url');
  } finally { library.memzero(contents); }
}

export async function openServiceBindingCredential(ciphertext: string, recipient: ServiceRelayKeyPair): Promise<unknown> {
  const library = await sodium();
  const secret = Buffer.from(recipient.privateKey, 'base64url');
  try {
    const decoded = library.crypto_box_seal_open(Buffer.from(ciphertext, 'base64url'), Buffer.from(recipient.public.publicKey, 'base64url'), secret);
    try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decoded)); }
    finally { library.memzero(decoded); }
  } catch { return undefined; }
  finally { library.memzero(secret); }
}

export async function openServiceRelayMessage(id: string, sender: string, installation: string, envelope: ServiceRelayEnvelope,
  recipient: ServiceRelayKeyPair, now = Date.now()): Promise<ServiceRelayPayload | undefined> {
  if (envelope.recipientInstallationId !== installation || envelope.recipientKeyId !== recipient.public.id || Date.parse(envelope.expiresAt) <= now) return;
  const library = await sodium();
  const privateKey = Buffer.from(recipient.privateKey, 'base64url');
  try {
    const decoded = library.crypto_box_seal_open(Buffer.from(envelope.ciphertext, 'base64url'),
      Buffer.from(recipient.public.publicKey, 'base64url'), privateKey);
    try {
      const parsed = message.safeParse(JSON.parse(new TextDecoder().decode(decoded)));
      if (parsed.success && parsed.data.context === context(id, sender, envelope) && scoped(parsed.data.payload, sender, envelope)) return parsed.data.payload;
    } finally { library.memzero(decoded); }
  } catch { return; }
  finally { library.memzero(privateKey); }
}
