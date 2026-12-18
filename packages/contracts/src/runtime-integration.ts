import { z } from 'zod';
import { pluginProcess, pluginRole } from './plugin-profile.ts';

const identifier = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const numeric = '(?:0|[1-9][0-9]*)';
const core = [numeric, numeric, numeric].join('\\.');
const prerelease = '(?:' + numeric + '|[0-9]*[A-Za-z-][0-9A-Za-z-]*)';
export const integrationVersion = z.string().max(80).regex(new RegExp(
  '^' + core + '(?:-' + prerelease + '(?:\\.' + prerelease + ')*)?(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?$',
));
export const integrationPackageName = z.string().max(214)
  .regex(/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/);
export const integrationCapability = z.enum([
  'hosting', 'installation', 'volume-backup', 'source-control', 'workflow', 'workload-identity',
  'registry', 'app-identity', 'dns', 'object-storage', 'agent-runtime', 'support-issues',
]);

const target = z.strictObject({ role: pluginRole, process: pluginProcess, optional: z.literal(true).optional() })
  .refine(({ role, process, optional }) => !optional || role === 'spoke' && process === 'support-worker',
    'Only the spoke support worker can be an optional target');
const permission = z.strictObject({
  operation: identifier,
  resource: identifier,
  access: z.enum(['read', 'write', 'execute']),
});
const capability = z.strictObject({
  name: integrationCapability,
  targets: z.array(target).min(1).max(12),
  permissions: z.array(permission).min(1).max(32),
}).superRefine((declaration, context) => {
  for (const [key, values] of [
    ['targets', declaration.targets.map(({ role, process }) => role + '/' + process)],
    ['permissions', declaration.permissions.map(({ operation }) => operation)],
  ] as const) {
    if (new Set(values).size !== values.length) context.addIssue({ code: 'custom', path: [key], message: 'Duplicate declaration' });
  }
});

const nativeDigest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const nativeUrl = z.url().max(2048).refine(value => {
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash;
});
const nativePlatform = z.enum(['debian-x86_64', 'debian-arm64', 'rhel-x86_64', 'rhel-arm64']);
export const serverNativeDistribution = z.strictObject({
  publisherKeyId: z.string().regex(/^ed25519-[A-Za-z0-9_-]{43}$/),
  targets: z.array(z.strictObject({
    platform: nativePlatform, launcher: nativeUrl, launcherDigest: nativeDigest,
    artifact: nativeUrl, artifactDigest: nativeDigest, protocol: z.enum(['server-runner-profile-v1', 'server-runner-discovery-v1']),
  })).min(1).max(4),
}).refine(({ targets }) => new Set(targets.map(target => target.platform)).size === targets.length, 'Native targets must be unique');

export const runtimeIntegrationManifest = z.object({
  name: integrationPackageName,
  version: integrationVersion,
  platfolioIntegration: z.strictObject({
    format: z.literal(1),
    sdk: z.string().max(32).regex(new RegExp('^\\^?' + core + '$')),
    entry: z.string().max(160).regex(/^\.\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.mjs$/),
    capabilities: z.array(capability).min(1).max(16),
    settings: z.record(identifier, z.enum(['string', 'boolean', 'number', 'credentialRef'])).default({}),
    nativeDistribution: serverNativeDistribution.optional(),
  }),
}).superRefine(({ platfolioIntegration }, context) => {
  const names = platfolioIntegration.capabilities.map(({ name }) => name);
  if (new Set(names).size !== names.length) context.addIssue({
    code: 'custom', path: ['platfolioIntegration', 'capabilities'], message: 'Duplicate capability',
  });
});

export type RuntimeIntegrationManifest = z.infer<typeof runtimeIntegrationManifest>;
export type RuntimeIntegrationCapability = z.infer<typeof integrationCapability>;

export interface IntegrationPackageEvidence {
  manifest: RuntimeIntegrationManifest;
  integrity: string;
  tarballDigest: string;
  bundleDigest: string;
  repository?: { url: string; directory?: string | undefined };
}

export interface IntegrationPackageArtifact {
  evidence: IntegrationPackageEvidence;
  tarball: Uint8Array;
  bundle: Uint8Array;
}
