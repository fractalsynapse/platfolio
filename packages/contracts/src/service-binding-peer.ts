import { createHash, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from 'node:crypto';
import { z } from 'zod';

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/);
const publicKey = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const clientSecretInput = 'OIDC_CLIENT_SECRET';
const maxClockWindow = 120_000;

export function bindingCallback(raw: string) {
  try {
    const url = new URL(raw);
    if ((url.protocol === 'https:' && !url.port || url.protocol === 'http:' && url.hostname === '127.0.0.1') &&
        !url.username && !url.password && !url.search && !url.hash && url.pathname === '/auth/callback' && url.href === raw) return url;
  } catch { /* Invalid callback. */ }
}

export const ServiceBindingAccessSchema = z.strictObject({
  callback: z.string().max(1024).refine((raw) => Boolean(bindingCallback(raw))),
  publicKey,
});
export const ServiceBindingApiOriginSchema = z.string().max(512).refine((raw) => {
  const url = URL.parse(raw);
  return Boolean(url && url.origin === raw &&
    (url.protocol === 'https:' && !url.port || url.protocol === 'http:' && url.hostname === '127.0.0.1'));
});
export const ServiceBindingPeerIntentSchema = z.strictObject({
  action: z.enum(['check', 'place', 'revoke']), approvalId: id, consumerInstallationId: id,
  callback: ServiceBindingAccessSchema.shape.callback, expiresAt: z.iso.datetime({ offset: true }),
});
export const ServiceBindingPeerResultSchema = z.strictObject({
  state: z.enum(['unconfigured', 'pending', 'placed', 'revoked']), clientId: id.optional(),
  credentialEnvelope: z.string().min(64).max(16_384).regex(/^[A-Za-z0-9_-]+$/).optional(),
});
export const ServiceBindingConsumerResultSchema = ServiceBindingPeerResultSchema.omit({ credentialEnvelope: true }).extend({
  deploymentId: z.string().min(1).max(160).optional(),
});
export type ServiceBindingConsumerResult = z.infer<typeof ServiceBindingConsumerResultSchema>;
export const ServiceBindingSuccessorResultSchema = z.strictObject({
  state: z.enum(['pending', 'verified', 'account_mismatch', 'role_mismatch', 'expired', 'retired', 'restored', 'irreversible']),
  observedAt: z.iso.datetime({ offset: true }).optional(),
  expiresAt: z.iso.datetime({ offset: true }),
  deploymentId: z.string().min(1).max(160).optional(),
}).refine(({ state, expiresAt, observedAt, deploymentId }) => {
  if (state === 'retired' || state === 'restored') return observedAt !== undefined && deploymentId !== undefined;
  if (deploymentId !== undefined) return false;
  return state === 'expired' || state === 'irreversible' ||
    observedAt !== undefined && Date.parse(observedAt) <= Date.parse(expiresAt);
});
export type ServiceBindingSuccessorResult = z.infer<typeof ServiceBindingSuccessorResultSchema>;
export const activeIdentityInputs = ['OIDC_ISSUER', 'OIDC_JWKS_URI', 'OIDC_CLIENT_ID', 'OIDC_REDIRECT_URI', 'OIDC_CLIENT_SECRET'] as const;
export const successorIdentityInputs = ['OIDC_SUCCESSOR_CLIENT', 'OIDC_SUCCESSOR_CHECK'] as const;
export type SuccessorIdentityInputs = Readonly<Record<typeof successorIdentityInputs[number], string>>;
export type IdentityActivationInputs = SuccessorIdentityInputs & Readonly<Record<typeof activeIdentityInputs[number], string>>;
export type ServiceBindingPeerIntent = z.infer<typeof ServiceBindingPeerIntentSchema>;
export type ServiceBindingPeerResult = z.infer<typeof ServiceBindingPeerResultSchema>;
export type ServiceBindingAccess = z.infer<typeof ServiceBindingAccessSchema>;
export const ServiceBindingConsumerPeerSchema = z.strictObject({
  providerApiOrigin: ServiceBindingApiOriginSchema,
  action: ServiceBindingPeerIntentSchema.shape.action,
  approvalId: id, installationId: id, requestId: id, operationKey: z.string().min(16).max(160),
  callback: ServiceBindingAccessSchema.shape.callback,
  controlPlaneIssuer: z.string().min(1).max(1024),
  environment: z.enum(['production', 'staging']),
});
export const ServiceBindingProviderCommandSchema = z.strictObject({
  action: ServiceBindingPeerIntentSchema.shape.action,
  teamId: id, bindingId: id, requestId: id, approvalId: id, providerAppId: id,
  providerEnvironment: z.enum(['production', 'staging']), consumerEnvironment: z.enum(['production', 'staging']),
  approvedAt: z.iso.datetime({ offset: true }), callback: ServiceBindingAccessSchema.shape.callback,
  controlPlaneIssuer: z.string().min(1).max(1024),
  recipient: z.strictObject({ id, algorithm: z.literal('x25519-sealed-box-v1'), publicKey }),
});
export type ServiceBindingProviderCommand = z.infer<typeof ServiceBindingProviderCommandSchema>;
const realmProviderScope = z.strictObject({
  teamId: id, appId: z.uuid(), environment: ServiceBindingProviderCommandSchema.shape.providerEnvironment,
  deploymentId: z.uuid(), origin: ServiceBindingApiOriginSchema, controlPlaneIssuer: z.string().min(1).max(1024),
});
export const ServiceIdentityProviderCommandSchema = z.discriminatedUnion('action', [
  realmProviderScope.extend({ action: z.literal('read') }),
  realmProviderScope.extend({ action: z.literal('configure'), realm: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
    requestKey: z.string().regex(/^[\x21-\x7e]{16,160}$/), encryptedHandoff: z.string().max(8192).regex(/^v1\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/) }),
]);
export type ServiceIdentityProviderCommand = z.infer<typeof ServiceIdentityProviderCommandSchema>;
export const ServiceRealmCredentialSchema = z.strictObject({ clientId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  clientSecret: z.string().min(24).max(180) });
export const ServiceBindingCredentialSchema = z.strictObject({
  requestId: id, approvalId: id, callback: ServiceBindingAccessSchema.shape.callback,
  configuration: z.strictObject({
    OIDC_ISSUER: z.url({ protocol: /^https?$/ }).max(1024),
    OIDC_JWKS_URI: z.url({ protocol: /^https?$/ }).max(1024),
    OIDC_CLIENT_ID: id, OIDC_REDIRECT_URI: ServiceBindingAccessSchema.shape.callback,
    [clientSecretInput]: z.string().min(1).max(1024),
  }),
});

type Scope = { origin: string; requestId: string; operationKey: string; intent: ServiceBindingPeerIntent };

export function incomingServiceRequestId(installationId: string, peerId: string, requestId: string) {
  return createHash('sha256').update(JSON.stringify(['incoming', installationId, peerId, requestId])).digest('hex');
}

function proofMessage({ origin, requestId, operationKey, intent }: Scope) {
  return Buffer.from(JSON.stringify(['platfolio-service-binding-peer-v1', origin, requestId, operationKey,
    intent.action, intent.approvalId, intent.consumerInstallationId, intent.callback, intent.expiresAt]));
}

export function createServiceBindingSigningKey() {
  const { privateKey, publicKey: key } = generateKeyPairSync('ed25519');
  return { privateKey: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(), publicKey: key.export({ format: 'jwk' }).x! };
}

export function signServiceBindingPeer(scope: Scope, key: KeyObject | string) {
  return sign(null, proofMessage(scope), key).toString('base64url');
}

export function verifyServiceBindingPeer(scope: Scope, proof: string | undefined, key: string, now = Date.now()) {
  if (!proof || !/^[A-Za-z0-9_-]{86}$/.test(proof) || !publicKey.safeParse(key).success) return false;
  const remaining = Date.parse(scope.intent.expiresAt) - now;
  if (!Number.isFinite(remaining) || remaining <= 0 || remaining > maxClockWindow) return false;
  try {
    const publicKey = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: key }, format: 'jwk' });
    return verify(null, proofMessage(scope), publicKey, Buffer.from(proof, 'base64url'));
  } catch { return false; }
}
