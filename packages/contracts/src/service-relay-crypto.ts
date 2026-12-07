import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { ServiceRelayEnvelope, ServiceRelayKey } from './service-relay.ts';

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/);
const scope = z.strictObject({ installationId: id, teamId: id, appId: id, environment: id });
const payload = z.discriminatedUnion('purpose', [
  z.strictObject({ purpose: z.literal('request'), consumer: scope, appName: z.string().min(1).max(120), teamName: z.string().min(1).max(120) }),
  z.strictObject({ purpose: z.literal('decision'), consumer: scope, decision: z.enum(['approve', 'deny']), note: z.string().min(1).max(500).optional() }),
]);
const message = z.strictObject({ context: z.string().max(3000), payload });

export type ServiceRelayPayload = z.infer<typeof payload>;
export type ServiceRelayKeyPair = { public: ServiceRelayKey; privateKey: string };
export type ServiceRelayRoute = Omit<ServiceRelayEnvelope, 'ciphertext'>;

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
