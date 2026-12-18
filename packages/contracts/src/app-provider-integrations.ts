import { z } from 'zod';
import type { InfraPlan } from './infra.ts';
import { bucketInputs } from './app-bucket-inputs.ts';

const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const project = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/);
export const serverHostname = z.string().max(253).regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/);
export const appProviderScope = z.strictObject({
  teamId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
  appId: z.uuid(),
  environment: z.enum(['production', 'staging']),
});
export type AppProviderScope = z.infer<typeof appProviderScope>;
const serverIngress = z.object({
  service: project, hostname: serverHostname, port: z.number().int().min(1024).max(65535),
}).strict().optional();

export const r2Input = bucketInputs;
export type R2Input = keyof typeof r2Input;
export const isR2Input = (name: string): name is R2Input => Object.hasOwn(r2Input, name);

export const r2Grant = appProviderScope.extend({
  accountId: z.string().regex(/^[a-f0-9]{32}$/), bucket: z.string().regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/),
  service: project, credentialRef: project, accessKeyId: z.string().regex(/^[a-fA-F0-9]{32}$/),
  secretAccessKey: z.string().regex(/^[a-fA-F0-9]{64}$/),
});

export const appIntegrationEvidence = z.strictObject({
  server: z.object({
    targetId: project, project, vaultRevision: z.string().regex(/^[0-9]+:[0-9]+$/),
    planDigest: digest, bundleDigest: digest,
    ingress: serverIngress,
  }).strict().optional(),
  r2: z.object({
    bucket: r2Grant.shape.bucket, endpoint: z.string().regex(/^https:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/),
    service: project, vaultRevision: z.number().int().positive(), bundleDigest: digest,
  }).strict().optional(),
});
export type AppIntegrationEvidence = z.infer<typeof appIntegrationEvidence>;

export function appBucketInputs(plan: InfraPlan) {
  return plan.environments.flatMap(({ name, services }) => services.flatMap(service => {
    const names = service.secrets.map(secret => secret.name).filter(isR2Input);
    return names.length ? [{ environment: name, service: service.name, names }] : [];
  }));
}

export const serverOperation = z.strictObject({ id: z.uuid(), previous: digest.optional() });
export const serverConnectionInfo = z.strictObject({
  id: z.literal('server'), integrationId: z.literal('server'), label: z.string().min(1).max(120),
  teamId: appProviderScope.shape.teamId, status: z.enum(['verified', 'pending', 'failed']),
  allowedResources: z.tuple([project]),
});
export const appProviderProblem = z.object({ message: z.string().min(1).max(220) });
export const verifiedR2Bucket = z.strictObject({
  bucket: r2Grant.shape.bucket, endpoint: z.string(), region: z.literal('auto'), credentialRef: r2Grant.shape.credentialRef,
});
