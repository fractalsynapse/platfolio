import { z } from 'zod';
import { runnerDnsConnectionId, runnerDnsOwner, runnerDnsZone } from './runner-dns-challenge.ts';

const cloudflareId = z.string().regex(/^[a-f0-9]{32}$/);
const connection = z.strictObject({
  teamId: runnerDnsConnectionId, id: runnerDnsConnectionId, revision: z.number().int().positive(),
  releaseId: runnerDnsConnectionId, bundleDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  clientId: z.string().regex(/^[A-Za-z0-9._~-]{1,255}$/), accountId: cloudflareId,
  zone: runnerDnsZone.extend({ id: cloudflareId }), delegatedOwners: z.record(runnerDnsOwner, runnerDnsOwner).optional(),
});
export const cloudflareOAuthAccess = z.object({
  access_token: z.string().regex(/^[\x21-\x7e]{1,8192}$/),
  token_type: z.string().refine(value => value.toLowerCase() === 'bearer'),
  expires_in: z.number().int().positive(), scope: z.string(),
});
export const cloudflareOAuthZone = z.object({
  success: z.literal(true),
  result: z.object({ id: cloudflareId, name: z.string(), status: z.literal('active'), account: z.object({ id: cloudflareId }) }),
});
export const cloudflareOAuthTxtRecords = z.object({ success: z.literal(true), result: z.array(z.object({
  name: z.string(), type: z.literal('TXT'),
})).max(99) });

export const cloudflareRunnerOAuthConnections = z.array(connection).max(100);
