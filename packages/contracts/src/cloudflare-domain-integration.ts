import { z } from 'zod';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const hostname = z.string().max(253).regex(/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/);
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
export const cloudflareWorkerOwnership = z.array(z.string().regex(/^[a-zA-Z0-9._=:/+-]{1,255}$/)).max(5);
export const cloudflareDnsHostname = hostname;
export const cloudflareZoneProjection = z.object({ success: z.literal(true), result: z.object({ id: z.string(), name: z.string() }) });
export const cloudflareWorkerBlocked = z.object({ blocker: z.string().max(300) });
export const cloudflareWorkerVerified = z.object({ verified: z.literal(true) });
