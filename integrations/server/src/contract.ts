import { z } from 'zod';

const pinnedImage = z.string().regex(/^\S+@sha256:[a-f0-9]{64}$/);
export const serverConnection = z.strictObject({
  host: z.string().max(253).regex(/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/),
  port: z.number().int().min(1).max(65535),
  user: z.string().regex(/^[a-z_][a-z0-9_-]{0,31}$/),
  hostKeyFingerprint: z.string().regex(/^SHA256:[A-Za-z0-9+/]{43}$/),
  credentialRef: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
});
export const serverDeployment = z.strictObject({
  project: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  images: z.array(pinnedImage).min(1).max(128),
  planDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
});
export const observedDeployment = serverDeployment.extend({ state: z.enum(['healthy', 'degraded', 'stopped']) });
export type ServerConnection = z.infer<typeof serverConnection>;
export type ServerDeployment = z.infer<typeof serverDeployment>;
