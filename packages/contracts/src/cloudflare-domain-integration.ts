import { z } from 'zod';
import { integrationVersion, runtimeIntegrationManifest } from './runtime-integration.ts';

const uuid = z.uuid();
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const hostname = z.string().max(253).regex(/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/);
const sha = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const zone = z.string().regex(/^[a-f0-9]{32}$/);

export const cloudflareTarget = z.strictObject({
  teamId: id, appId: id, environment: z.enum(['production', 'staging']), hostname,
});
export type CloudflareTarget = z.infer<typeof cloudflareTarget>;
export const cloudflareGrant = z.strictObject({
  zoneId: zone, zoneName: hostname, token: z.string().regex(/^[a-zA-Z0-9_-]{10,256}$/),
});
export type CloudflareGrant = z.infer<typeof cloudflareGrant>;

export const cloudflareReview = z.strictObject({
  zoneId: zone, zoneName: hostname, vaultRevision: z.number().int().positive(),
  recordId: zone.optional(), recordTarget: hostname.optional(),
});
export type CloudflareReview = z.infer<typeof cloudflareReview>;
const prepare = z.strictObject({
  action: z.literal('prepare'), teamId: id, releaseId: z.string().regex(/^integration-[a-f0-9]{64}$/),
  manifest: runtimeIntegrationManifest.refine(manifest => manifest.name === '@platfolio/cloudflare' && integrationVersion.safeParse(manifest.version).success),
  digest: sha, bundle: z.base64().min(1).max(11_184_812),
});
export const cloudflareWorkerCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('status'), teamId: id }),
  prepare,
  z.strictObject({ action: z.literal('close'), handle: uuid, teamId: id }),
  z.strictObject({ action: z.literal('preview'), handle: uuid, scope: cloudflareTarget }),
  z.strictObject({ action: z.literal('apply'), handle: uuid, scope: cloudflareTarget, review: cloudflareReview, canonicalTarget: hostname,
    ownership: z.array(z.string().regex(/^[a-zA-Z0-9._=:/+-]{1,255}$/)).max(5).optional() }),
]);
export type CloudflareWorkerCommand = z.infer<typeof cloudflareWorkerCommand>;
export const cloudflareZoneProjection = z.object({ success: z.literal(true), result: z.object({ id: z.string(), name: z.string() }) });
export const cloudflareWorkerHandle = z.object({ handle: uuid });
export const cloudflareWorkerBlocked = z.object({ blocker: z.string().max(300) });
export const cloudflareWorkerVerified = z.object({ verified: z.literal(true) });
