import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { bindingCallback } from './service-binding-peer.ts';

export const appAccessAuthorityPath = '/api/platfolio/app-access';
export const appAccessProofHeader = 'Platfolio-App-Access-Proof';
export const appAccessWindowMs = 60_000;
const keyPattern = /^[A-Za-z0-9_-]{43}$/;
export const appAccessKeyOutput = 'app-access-key';
export const AppAccessDependencyCredentialSchema = z.strictObject({
  key: z.string().regex(keyPattern),
  issuer: z.url(),
  clientId: z.string().min(1).max(100),
  callback: z.url(),
});
export const AppAccessRoleSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(100);
const AppAccessModeSchema = z.enum(['closed', 'invite_only', 'public']);
const roles = z.array(AppAccessRoleSchema).max(50).refine((values) => new Set(values).size === values.length);

export const AppAccessReadSchema = z.strictObject({
  action: z.literal('read'),
  nonce: z.string().regex(keyPattern),
  expiresAt: z.iso.datetime(),
});
export type AppAccessRead = z.infer<typeof AppAccessReadSchema>;
type BindingProof = Pick<AppAccessRead, 'nonce' | 'expiresAt'>;
export const AppAccessGrantIntentSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('list'), after: z.uuid().optional(), limit: z.number().int().min(1).max(25) }),
  z.strictObject({ action: z.literal('invite'), idempotencyKey: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~:-]{15,159}$/),
    address: z.email().max(254), role: AppAccessRoleSchema }),
  z.strictObject({ action: z.literal('claim_delivery'), id: z.uuid(), attempt: z.uuid() }),
  z.strictObject({ action: z.literal('record_delivery'), id: z.uuid(), attempt: z.uuid(), delivery: z.enum(['sent', 'failed']) }),
  z.strictObject({ action: z.literal('inspect_grant'), id: z.uuid() }),
  z.strictObject({ action: z.literal('revoke_grant'), id: z.uuid(), revision: z.uuid(), operationId: z.uuid(), approvedUntil: z.iso.datetime() }),
  z.strictObject({ action: z.literal('inspect_enrollment') }),
  z.strictObject({ action: z.literal('change_enrollment'), mode: AppAccessModeSchema, defaultRole: AppAccessRoleSchema.optional(),
    revision: z.uuid(), operationId: z.uuid(), approvedUntil: z.iso.datetime() }),
]);
export type AppAccessGrantIntent = z.infer<typeof AppAccessGrantIntentSchema>;
export const AppAccessGrantSchema = z.strictObject({ id: z.uuid(), address: z.email().max(254), role: AppAccessRoleSchema,
  status: z.enum(['pending', 'active', 'expired', 'revoked']), delivery: z.enum(['queued', 'sent', 'failed', 'unknown']), expiresAt: z.iso.datetime() });
export const AppAccessGrantPageSchema = z.strictObject({ items: z.array(AppAccessGrantSchema).max(25), nextCursor: z.uuid().optional() });
export const AppAccessInviteResultSchema = z.strictObject({ grant: AppAccessGrantSchema });
export const AppAccessDeliveryClaimSchema = AppAccessInviteResultSchema.extend({ claimed: z.boolean() });
export const AppAccessGrantObservationSchema = AppAccessInviteResultSchema.extend({ revision: z.uuid(), revocationId: z.uuid().optional(),
  subject: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/).optional() });
export const AppAccessGrantInspectionSchema = AppAccessGrantObservationSchema.extend({ hostingDeploymentId: z.string().min(1).max(160) });
export const AppAccessGrantErrorSchema = z.strictObject({ error: z.enum(['invalid', 'conflict', 'unsupported', 'not_found']) });
export const AppRecoveryStateSchema = z.strictObject({
  state: z.enum(['ready', 'unconfigured', 'unavailable']),
  issuer: z.url(),
  revision: z.number().int().nonnegative(),
  deploymentId: z.uuid(),
  workerPublicKey: z.string().min(1).max(4096),
});
export const AppRecoveryDispatchSchema = z.strictObject({ outcome: z.enum(['sent', 'refused', 'unconfirmed']) });
export const AppAccessExecutionSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('started'), startedAt: z.iso.datetime() }),
  z.strictObject({ state: z.literal('verified'), startedAt: z.iso.datetime(), observedAt: z.iso.datetime() }),
  z.strictObject({ state: z.literal('blocked'), startedAt: z.iso.datetime(), observedAt: z.iso.datetime(),
    reason: z.enum(['grant_changed', 'policy_changed', 'registration_unsupported', 'deployment_changed', 'approval_expired',
      'recovery_unavailable', 'recovery_unconfirmed']) }),
]);
export type AppAccessExecution = z.infer<typeof AppAccessExecutionSchema>;
export const AppAccessAuthorityStateSchema = z.strictObject({
  mode: AppAccessModeSchema,
  roles,
  enrollment: z.enum(['unsupported', 'unverified', 'verified']),
  defaultRole: AppAccessRoleSchema.optional(),
  administratorRole: AppAccessRoleSchema.optional(),
}).refine(({ mode, defaultRole, administratorRole, roles: choices }) =>
  (mode !== 'public' || defaultRole !== undefined) && (!defaultRole || choices.includes(defaultRole)) &&
  (!administratorRole || choices.includes(administratorRole)));
export type AppAccessAuthorityState = z.infer<typeof AppAccessAuthorityStateSchema>;
export const AppAccessEnrollmentObservationSchema = z.strictObject({ policy: AppAccessAuthorityStateSchema, revision: z.uuid(),
  operationId: z.uuid().optional(), admission: z.literal('verified_email_scoped_role') });
export const AppAccessEnrollmentInspectionSchema = AppAccessEnrollmentObservationSchema.extend({ hostingDeploymentId: z.string().min(1).max(160),
  issuerSupportsRegistration: z.boolean(), clientId: z.string().min(1).max(256), callback: z.url() });

export const AppAccessWorkerReadSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('unsupported'), issuer: z.url() }),
  z.strictObject({ state: z.literal('observed'), issuer: z.url(), policy: AppAccessAuthorityStateSchema }),
]);

export type AppAccessAuthorityBinding = { issuer: string; clientId: string; callback: string };

export function appAccessAuthoritySignature(secret: string, binding: AppAccessAuthorityBinding, attempt: BindingProof,
  direction: 'request' | 'response', payload: string) {
  const key = createHmac('sha256', secret).update('platfolio-app-access-key-v1').digest();
  return createHmac('sha256', key).update(JSON.stringify(['platfolio-app-access-v1', direction, appAccessAuthorityPath,
    binding.issuer, binding.clientId, binding.callback, attempt.nonce, attempt.expiresAt, payload])).digest('base64url');
}

export function verifyAppAccessAuthoritySignature(secret: string, binding: AppAccessAuthorityBinding, attempt: BindingProof,
  direction: 'request' | 'response', payload: string, supplied: string | null, at = Date.now()) {
  const deadline = Date.parse(attempt.expiresAt);
  if (!supplied || !keyPattern.test(supplied) || !bindingCallback(binding.callback) ||
      !(deadline > at && deadline - at <= appAccessWindowMs)) return false;
  const expected = appAccessAuthoritySignature(secret, binding, attempt, direction, payload);
  return timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
}
