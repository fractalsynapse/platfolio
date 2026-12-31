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
export const marketplaceCatalogCapability = 'marketplace-catalog';
export const marketplaceCatalogId = z.string().regex(/^[a-z][a-z0-9-]{0,62}$/)
  .refine(id => id !== 'platforms' && id !== 'integrations');
export const integrationCapability = z.enum([
  'hosting', 'installation', 'volume-backup', 'source-control', 'workflow', 'workload-identity',
  'registry', 'app-identity', 'dns', 'object-storage', 'agent-runtime', 'support-issues', marketplaceCatalogCapability,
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
  appExecutionProfiles: z.array(z.literal('server-app-private-registry-v1')).max(1).optional(),
  managedPostgres: z.literal(true).optional(),
  appRemoval: z.literal(true).optional(),
  workspaceFeatures: z.array(z.enum(['attested_workspace_manifest', 'shared_workspace_ingress', 'floating_workspace_ingress'])).max(2)
    .refine(values => new Set(values).size === values.length).optional(),
  proxyImage: z.string().regex(/^docker[.]io\/library\/caddy@sha256:[a-f0-9]{64}$/).optional(),
  targets: z.array(z.strictObject({
    platform: nativePlatform, launcher: nativeUrl, launcherDigest: nativeDigest,
    artifact: nativeUrl, artifactDigest: nativeDigest, protocol: z.enum(['server-runner-profile-v1', 'server-runner-discovery-v1']),
  })).min(1).max(4),
}).refine(({ targets }) => new Set(targets.map(target => target.platform)).size === targets.length, 'Native targets must be unique');

const contributionNames = z.array(z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/)).max(100)
  .refine(items => new Set(items).size === items.length, 'Contribution names must be unique');
export const runtimeProductContribution = z.strictObject({
  namespace: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  sdk: z.string().min(1).max(80),
  schemaDigest: nativeDigest,
  routeIds: contributionNames,
  operationIds: contributionNames,
  tools: contributionNames,
  cliCommands: z.array(z.string().max(120).regex(/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/)).max(100)
    .refine(ids => new Set(ids).size === ids.length, 'CLI commands must be unique').optional(),
});
export type RuntimeProductContribution = z.infer<typeof runtimeProductContribution>;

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
    productContribution: runtimeProductContribution.optional(),
    marketplaceCatalog: z.strictObject({ kind: marketplaceCatalogId, title: z.string().trim().min(1).max(80) }).optional(),
  }),
}).superRefine(({ name, platfolioIntegration }, context) => {
  const product = platfolioIntegration.productContribution;
  const catalog = platfolioIntegration.capabilities.find(({ name }) => name === marketplaceCatalogCapability);
  if (catalog || platfolioIntegration.marketplaceCatalog) {
    const namespace = name.slice('@platfolio/'.length);
    if (!name.startsWith('@platfolio/') || !marketplaceCatalogId.safeParse(namespace).success ||
        !catalog || !platfolioIntegration.marketplaceCatalog || catalog.targets.length !== 1 ||
        !catalog.targets.some(({ role, process }) => role === 'hub' && process === 'api') ||
        platfolioIntegration.capabilities.length !== 1 || platfolioIntegration.nativeDistribution || product) {
      context.addIssue({ code: 'custom', path: ['platfolioIntegration', 'marketplaceCatalog'],
        message: 'A catalog must be an official, hub-only integration with its own namespace' });
    }
  }
  if (product && name !== '@platfolio/' + product.namespace) context.addIssue({
    code: 'custom', path: ['platfolioIntegration', 'productContribution'], message: 'Product contributions require their official package namespace',
  });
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
