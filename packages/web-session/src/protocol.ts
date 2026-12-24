import { createHmac, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { runnerContinuation, sessionSubject, type SessionSubject } from './runner-continuation.ts';
export { runnerAction, runnerOperations, type RunnerAction } from './runner-continuation.ts';

export const webSessionPath = '/internal/web-session';
export const webSessionRequestLimit = 48 * 1024;
export const runnerAttachmentRequestLimit = 256 * 1024;
export const runnerAttachmentHeader = 'x-platfolio-runner-attachment';
export const webHandoffSeconds = 15 * 60;
export { webSessionIdleSeconds } from './policy.ts';
const opaquePattern = /^[a-zA-Z0-9_-]{43}$/;
const opaque = z.string().regex(opaquePattern);
const domainBinding = z.string().regex(/^[a-f0-9]{64}$/);
const hub = z.object({ issuer: z.url().max(512), clientId: z.string().regex(/^[\w.-]{1,128}$/) });
const runnerAttachment = z.strictObject({
  teamId: z.string().min(1).max(256),
  filename: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}\.sh$/),
  content: z.string().min(1).max(160_000).optional(),
  download: z.url().max(2048).optional(),
}).refine(value => Boolean(value.content) !== Boolean(value.download));
const handoff = z.strictObject({ verifier: opaque, destination: z.string().min(1).max(4096),
  hub: hub.optional(), runnerContinuation: runnerContinuation.optional(), runnerAttachment: runnerAttachment.optional(),
}).refine(value => !value.runnerAttachment || !value.runnerContinuation && !value.hub);
const credentials = z.object({
  access: z.string().min(1).max(16_384), refresh: z.string().min(1).max(16_384),
  refreshAt: z.number().int().positive(), hub: hub.optional(),
});
const recent = z.object({
  teamId: z.string().min(1).max(256), appId: z.string().min(1).max(256), environment: z.string().min(1).max(256),
});

export type HubBrowserClient = z.infer<typeof hub>;
export type Authorization = z.infer<typeof handoff>;
export type Credentials = z.infer<typeof credentials>;
export type RecentEnvironment = z.infer<typeof recent>;

export const webSessionCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('begin'), state: opaque, browser: opaque, handoff }),
  z.strictObject({ action: z.literal('take'), state: opaque, browser: opaque }),
  z.strictObject({ action: z.literal('create'), credentials, domainBinding: domainBinding.optional(), subject: sessionSubject.optional() }),
  z.strictObject({ action: z.literal('active'), handle: opaque }),
  z.strictObject({ action: z.literal('touch'), handle: opaque, subject: sessionSubject.optional() }),
  z.strictObject({ action: z.literal('expired-subject'), handle: opaque }),
  z.strictObject({ action: z.literal('revoke'), handle: opaque, endIdentity: z.boolean() }),
  z.strictObject({ action: z.literal('remember'), handle: opaque, destination: recent }),
  z.strictObject({ action: z.literal('verify-domain'), binding: domainBinding }),
]);
export type WebSessionCommand = z.infer<typeof webSessionCommand>;
export type WebSessionResults = {
  begin: null;
  take: Authorization | null;
  create: string;
  active: { access: string; recentEnvironments?: RecentEnvironment[] } | null;
  touch: boolean;
  'expired-subject': SessionSubject | null;
  revoke: boolean;
  remember: null;
  'verify-domain': boolean;
};

export const opaqueCredential = () => randomBytes(32).toString('base64url');
export const isOpaqueCredential = (value: string | undefined): value is string =>
  typeof value === 'string' && opaquePattern.test(value);

export function webSessionAuthorization(key: string) {
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Configure a 32-byte installation session key');
  return 'Bearer ' + createHmac('sha256', Buffer.from(key, 'hex')).update('platfolio internal web session v1').digest('base64url');
}
