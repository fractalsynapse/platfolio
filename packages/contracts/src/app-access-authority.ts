import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { bindingCallback } from './service-binding-peer.ts';

export const appAccessAuthorityPath = '/api/platfolio/app-access';
export const appAccessProofHeader = 'Platfolio-App-Access-Proof';
export const appAccessWindowMs = 60_000;
const keyPattern = /^[A-Za-z0-9_-]{43}$/;
export const AppAccessRoleSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(100);
const roles = z.array(AppAccessRoleSchema).max(50).refine((values) => new Set(values).size === values.length);

export const AppAccessReadSchema = z.strictObject({
  action: z.literal('read'),
  nonce: z.string().regex(keyPattern),
  expiresAt: z.iso.datetime(),
});
export type AppAccessRead = z.infer<typeof AppAccessReadSchema>;
export const AppAccessAuthorityStateSchema = z.strictObject({
  mode: z.enum(['closed', 'invite_only', 'public']),
  roles,
  enrollment: z.enum(['unsupported', 'unverified', 'verified']),
  defaultRole: AppAccessRoleSchema.optional(),
}).refine(({ mode, defaultRole, roles: choices }) =>
  (mode !== 'public' || defaultRole !== undefined) && (!defaultRole || choices.includes(defaultRole)));
export type AppAccessAuthorityState = z.infer<typeof AppAccessAuthorityStateSchema>;

export const AppAccessWorkerReadSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('unsupported'), issuer: z.url() }),
  z.strictObject({ state: z.literal('observed'), issuer: z.url(), policy: AppAccessAuthorityStateSchema }),
]);

export type AppAccessAuthorityBinding = { issuer: string; clientId: string; callback: string };

export function appAccessAuthoritySignature(secret: string, binding: AppAccessAuthorityBinding, attempt: AppAccessRead,
  direction: 'request' | 'response', payload: string) {
  const key = createHmac('sha256', secret).update('platfolio-app-access-key-v1').digest();
  return createHmac('sha256', key).update(JSON.stringify(['platfolio-app-access-v1', direction, appAccessAuthorityPath,
    binding.issuer, binding.clientId, binding.callback, attempt.nonce, attempt.expiresAt, payload])).digest('base64url');
}

export function verifyAppAccessAuthoritySignature(secret: string, binding: AppAccessAuthorityBinding, attempt: AppAccessRead,
  direction: 'request' | 'response', payload: string, supplied: string | null, at = Date.now()) {
  const deadline = Date.parse(attempt.expiresAt);
  if (!supplied || !keyPattern.test(supplied) || !bindingCallback(binding.callback) ||
      !(deadline > at && deadline - at <= appAccessWindowMs)) return false;
  const expected = appAccessAuthoritySignature(secret, binding, attempt, direction, payload);
  return timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
}
