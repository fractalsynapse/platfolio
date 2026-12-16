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
export const serverConnection = z.strictObject({
  host: z.string().max(253).regex(/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/), port: z.number().int().min(1).max(65535),
  user: z.string().regex(/^[a-z_][a-z0-9_-]{0,31}$/),
  hostKeyFingerprint: z.string().regex(/^SHA256:[A-Za-z0-9+/]{43}$/),
  credentialRef: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
});
export const serverDeployment = z.strictObject({
  project, images: z.array(z.string().regex(/^\S+@sha256:[a-f0-9]{64}$/)).min(1).max(128), planDigest: digest,
});
export const observedServerDeployment = serverDeployment.extend({
  state: z.enum(['healthy', 'degraded', 'stopped']),
  services: z.array(z.object({ name: project, image: serverDeployment.shape.images.element,
    containerId: z.string().regex(/^[a-f0-9]{12,64}$/) })).max(128).optional(),
});
export type ServerConnection = z.infer<typeof serverConnection>;
export type ServerDeployment = z.infer<typeof serverDeployment>;

export const serverPlacement = appProviderScope.extend({
  project, targetId: project,
  ingress: z.object({ service: project, hostname: serverHostname, port: z.number().int().min(1024).max(65535) }).strict().optional(),
});
export const serverGrant = z.strictObject({
  teamId: appProviderScope.shape.teamId, label: z.string().min(1).max(120), targetId: project,
  connection: serverConnection, privateKey: z.string().min(40).max(32768),
});
export const serverAuthGrant = z.union([
  serverGrant,
  serverGrant.omit({ privateKey: true }).extend({ password: z.string().min(1).max(1024).regex(/^[^\r\n\x00]+$/) }),
]);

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
    ingress: serverPlacement.shape.ingress,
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

const variable = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/);
const mount = z.string().regex(/^\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/)
  .refine(value => !value.split('/').some(part => part === '.' || part === '..'));
export const serverCompose = z.strictObject({
  services: z.record(project, z.strictObject({
    image: serverDeployment.shape.images.element.max(512),
    command: z.tuple([z.literal('/bin/sh'), z.literal('-c'), z.string().max(4096)]).optional(),
    cpus: z.number().positive().max(64), mem_limit: z.string().regex(/^[1-9][0-9]{0,6}m$/),
    restart: z.literal('unless-stopped'),
    environment: z.record(variable, z.string().max(16384)),
    ports: z.array(z.string().regex(/^127\.0\.0\.1:[0-9]{4,5}:[0-9]{1,5}$/)).max(1).optional(),
    volumes: z.array(z.strictObject({ type: z.literal('volume'), source: project, target: mount })).max(32).optional(),
  })),
  volumes: z.record(project, z.strictObject({})).optional(),
});
export const serverOperation = z.strictObject({ id: z.uuid(), previous: digest.optional() });
export const serverPayload = z.strictObject({
  operation: serverOperation.optional(),
  compose: serverCompose,
  secrets: z.record(z.string().regex(/^BOUND_INPUT_[A-F0-9]{64}$/), z.string().min(1).max(32768)),
});
export type ServerPayload = z.infer<typeof serverPayload>;

export const serverConnectionInfo = z.strictObject({
  id: z.literal('server'), integrationId: z.literal('server'), label: serverGrant.shape.label,
  teamId: appProviderScope.shape.teamId, status: z.enum(['verified', 'pending', 'failed']),
  allowedResources: z.tuple([project]),
});
export const appProviderProblem = z.object({ message: z.string().min(1).max(220) });
export const verifiedR2Bucket = z.strictObject({
  bucket: r2Grant.shape.bucket, endpoint: z.string(), region: z.literal('auto'), credentialRef: r2Grant.shape.credentialRef,
});
