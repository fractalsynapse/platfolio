import { z } from 'zod';
import { cloudflareDnsHostname, cloudflareReview, cloudflareTarget, cloudflareWorkerOwnership } from './cloudflare-domain-integration.ts';
import { integrationCapability, runtimeIntegrationManifest } from './runtime-integration.ts';

const teamId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const handle = z.uuid();

export const installationIntegrationCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('status'), teamId }),
  z.strictObject({
    action: z.literal('prepare'), teamId, releaseId: z.string().regex(/^integration-[a-f0-9]{64}$/),
    manifest: runtimeIntegrationManifest.refine(manifest => manifest.name.startsWith('@platfolio/')),
    digest: z.string().regex(/^sha256:[a-f0-9]{64}$/), bundle: z.base64().min(1).max(11_184_812),
    platformId: teamId.optional(),
  }),
  z.strictObject({ action: z.literal('close'), handle, teamId }),
  z.strictObject({ action: z.literal('preview'), handle, scope: cloudflareTarget }),
  z.strictObject({
    action: z.literal('apply'), handle, scope: cloudflareTarget, review: cloudflareReview,
    canonicalTarget: cloudflareDnsHostname, ownership: cloudflareWorkerOwnership.optional(),
  }),
]);
export type InstallationIntegrationCommand = z.infer<typeof installationIntegrationCommand>;
export const installationIntegrationHandle = z.object({
  handle, capabilities: z.array(integrationCapability).min(1).max(16),
});
