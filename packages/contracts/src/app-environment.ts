import { z } from 'zod';
import { AppDeploymentServiceSchema } from './app-deployment.ts';
import { dependencySelections } from './deployment-dependency.ts';

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/);
const namedInput = z.string().min(1).max(128);
const nonsecretValue = z.strictObject({ name: namedInput, value: z.string().min(1).max(4096) });
const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const serviceName = z.string().min(1).max(128).regex(/^[a-zA-Z0-9_.-]+$/);
const runtime = z.enum(['container', 'managed_postgres', 'managed_redis']);
export const readinessPathSchema = z.string().max(256).regex(/^(?!.*\/\.{1,2}(?:\/|$))\/(?:[A-Za-z0-9._~-]+\/)*[A-Za-z0-9._~-]*$(?![\s\S])/);

export const AppHostingMappingsSchema = z.strictObject({
  definitionDigest: digest,
  connectionId: id.optional(),
  dependencies: dependencySelections.optional(),
  services: z.array(z.strictObject({
    service: serviceName, runtime, exposure: z.enum(['private', 'https']),
    containerPort: z.number().int().min(1).max(65535).optional(),
    healthPath: readinessPathSchema.optional(),
    sharedIdentity: z.literal(true).optional(),
    placement: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('omit') }),
      z.strictObject({ kind: z.literal('pre_deploy'), consumerService: serviceName }),
    ]).optional(),
    omitDevelopmentSettings: z.array(z.enum(['extra_hosts', 'memswap_limit', 'tmpfs', 'develop', 'working_dir'])).max(5).optional(),
    imageSource: z.strictObject({
      kind: z.enum(['build', 'compose_image', 'publisher_release']),
      registryConnectionId: id.optional(),
    }).optional(),
    buildTarget: z.string().regex(/^[a-zA-Z0-9_.-]{1,128}$/).optional(),
    useImageStartup: z.literal(true).optional(),
    bindMounts: z.array(z.discriminatedUnion('action', [
      z.strictObject({ target: z.string().max(4096).startsWith('/'), action: z.literal('omit') }),
      z.strictObject({ target: z.string().max(4096).startsWith('/'), action: z.literal('named_volume'), volume: serviceName }),
    ])).max(50).optional(),
    inputs: z.array(z.union([
      z.strictObject({ input: namedInput, source: z.enum(['secret', 'variable']), name: namedInput }),
      z.strictObject({ input: namedInput, source: z.literal('resource'), service: serviceName,
        output: z.enum(['connection_url', 'host', 'port', 'database', 'username', 'password']) }),
    ])).max(100),
    volumes: z.array(z.union([
      z.strictObject({ volume: serviceName, storage: z.literal('new') }),
      z.strictObject({ volume: serviceName, storage: z.literal('existing'), resourceId: id }),
    ])).max(100),
  })).max(100),
});
export type AppHostingMappings = z.infer<typeof AppHostingMappingsSchema>;

export const OpenAppDestinationSchema = z.strictObject({ service: serviceName, path: readinessPathSchema });

export const AppEnvironmentDraftSchema = z.strictObject({
  teamId: id, appId: z.uuid(),
  name: z.string().min(1).max(63).regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  revision: z.string().min(1).max(180),
  mappings: AppHostingMappingsSchema,
  openAppDestination: OpenAppDestinationSchema.optional(),
  nonsecretValues: z.array(nonsecretValue).max(100).optional(),
  secretPlacements: z.array(z.strictObject({
    name: namedInput, key: z.string().length(64), requestHash: z.string().length(64),
    requestedAt: z.iso.datetime(), confirmedAt: z.iso.datetime().optional(),
    previousDeployments: AppDeploymentServiceSchema.pick({ service: true, deploymentId: true }).array().max(100),
  })).max(100).optional(),
});
export type AppEnvironmentDraft = z.infer<typeof AppEnvironmentDraftSchema>;
export type AppEnvironmentCreate = {
  draft: AppEnvironmentDraft;
  actorId: string;
  key: string;
  requestHash: string;
};
export type AppEnvironmentWrite = AppEnvironmentCreate & { previousRevision: string; change?: 'open_app_destination' };

export function mergeAppEnvironmentWrite(candidate: AppEnvironmentDraft, current: AppEnvironmentDraft, change?: AppEnvironmentWrite['change']) {
  const linkOnly = change === 'open_app_destination';
  const { openAppDestination: _old, ...base } = linkOnly ? current : candidate;
  const destination = linkOnly ? candidate.openAppDestination : current.openAppDestination;
  return { ...base, ...(destination ? { openAppDestination: destination } : {}) };
}
export type AppEnvironmentWriteResult =
  | { status: 'saved'; draft: AppEnvironmentDraft }
  | { status: 'missing' | 'forbidden' | 'conflict' | 'stale' | 'limit' };

export function appEnvironmentReplay(
  prior: Pick<AppEnvironmentCreate, 'requestHash' | 'draft'>, requestHash: string,
): AppEnvironmentWriteResult {
  return prior.requestHash === requestHash ? { status: 'saved', draft: prior.draft } : { status: 'conflict' };
}
