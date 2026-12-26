import { createHash } from 'node:crypto';
import { z } from 'zod';
import { MarketplaceSourceMaterialsSchema } from './marketplace-source.ts';
import { GithubAppProvider } from './scm-github.ts';

export const GITHUB_CONNECTION_CALLBACK = '/api/v2/callbacks/integrations/github';

const accountName = /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i;
const statePattern = /^[A-Za-z0-9_-]{43}$/;
const owner = z.object({ account: z.string().regex(accountName), kind: z.enum(['personal', 'organization']) }).strict();
export type GithubConnectionOwner = z.infer<typeof owner>;
const organizationIdentity = z.strictObject({ id: z.number().int().positive(), login: z.string().regex(accountName) });
const organizationConnection = organizationIdentity.extend({ repositoryCreation: z.boolean() });
export const GithubRegistrationSchema = owner.extend({
  code: z.string().regex(/^[0-9a-f]{20,256}$/i),
  state: z.string().regex(statePattern),
  siteOrigin: z.url(),
}).strict();
export const GithubConnectionStatusSchema = z.object({
  status: z.enum(['pending', 'verified', 'expired', 'failed', 'revoked']),
  slug: z.string().regex(accountName).optional(),
  repositories: z.array(z.string().min(1).max(256)).max(100).optional(),
  organization: organizationConnection.optional(),
}).strict();

const repositoryName = z.string().regex(/^[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+$/).max(256);
export const GithubTagNameSchema = z.string().min(1).max(160).refine((tag) =>
  tag !== '@' && !tag.startsWith('refs/') && !tag.includes('..') && !tag.includes('@{') && !tag.endsWith('.') &&
  !/[\x00-\x20\x7f~^:?*\[\\]/.test(tag) &&
  tag.split('/').every((part) => part && !part.startsWith('.') && !part.endsWith('.lock')));
export const GithubComposePathSchema = z.string().min(1).max(300).refine((path) =>
  !/[\u0000-\u001f\u007f\\]/.test(path) && path.split('/').every((part) => part && part !== '.' && part !== '..'));
export const GithubComposeSourceSchema = z.strictObject({
  repository: repositoryName,
  commit: z.string().regex(/^[a-f0-9]{40}([a-f0-9]{24})?$/),
  tag: GithubTagNameSchema.optional(),
  composePath: GithubComposePathSchema,
});
export const GithubTaggedComposeSourceSchema = GithubComposeSourceSchema.omit({ commit: true }).required({ tag: true }).extend({
  hostingDefaultsPath: GithubComposePathSchema.optional(),
});
export const GithubComposeReadSchema = z.union([GithubTaggedComposeSourceSchema, GithubComposeSourceSchema]);
export const GithubPublicSourceReleaseSchema = GithubComposeSourceSchema.required({ tag: true }).extend({
  overrides: GithubComposePathSchema.array().max(8),
  profiles: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/).array().max(20),
  inventory: GithubComposePathSchema.optional(),
  publicationWorkflow: z.string().max(300).regex(/^\.github\/workflows\/[A-Za-z0-9_.-]+\.ya?ml$/).optional(),
});
export type GithubPublicSourceRelease = z.infer<typeof GithubPublicSourceReleaseSchema>;
export const GithubTagRequestSchema = z.strictObject({
  repository: repositoryName, page: z.number().int().min(1).max(1000), limit: z.number().int().min(1).max(100),
});
export const GithubTagPageSchema = z.strictObject({ items: z.array(GithubTagNameSchema).max(100), hasNext: z.boolean() });
export const GithubComposeFilesRequestSchema = z.strictObject({
  repository: repositoryName, tag: GithubTagNameSchema, limit: z.number().int().min(1).max(100),
  offset: z.number().int().min(0).max(10000), commit: GithubComposeSourceSchema.shape.commit.optional(),
});
export const GithubComposeFilesPageSchema = z.strictObject({
  items: GithubComposePathSchema.array().max(100), complete: z.boolean(), hasNext: z.boolean(),
  commit: GithubComposeSourceSchema.shape.commit,
});

export const GithubComposeFileSchema = GithubComposeSourceSchema.extend({
  text: z.string().min(1).max(1048576),
  hostingDefaults: z.union([
    z.strictObject({ state: z.literal('read'), filename: GithubComposePathSchema, text: z.string().min(1).max(131072) }),
    z.strictObject({ state: z.enum(['missing', 'unreadable']), filename: GithubComposePathSchema }),
  ]).optional(),
});
export type GithubComposeSource = z.infer<typeof GithubComposeSourceSchema>;
export type GithubComposeRead = z.infer<typeof GithubComposeReadSchema>;
export type GithubComposeFile = z.infer<typeof GithubComposeFileSchema>;
export const GithubStarterSourceSchema = z.strictObject({
  sourceRepository: repositoryName,
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  composeDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  materials: MarketplaceSourceMaterialsSchema.optional(),
  repository: repositoryName,
  reviewedAt: z.iso.datetime(),
  createRepository: z.strictObject({ visibility: z.enum(['private', 'public']) }).optional(),
});
const existingStarterDestination = z.strictObject({
  repository: repositoryName,
  repositoryId: z.number().int().positive(),
  branch: z.string().min(1).max(160),
});
const newStarterDestination = z.strictObject({
  repository: repositoryName,
  organization: organizationIdentity,
  installationId: z.number().int().positive(),
  visibility: z.enum(['private', 'public']),
});
export const GithubStarterDestinationSchema = z.union([existingStarterDestination, newStarterDestination]);
export const GithubStarterPreviewSchema = z.strictObject({
  destination: GithubStarterDestinationSchema,
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  tree: z.string().regex(/^[a-f0-9]{40}$/),
  compose: z.string().min(1).max(1048576),
  overrides: z.strictObject({ filename: GithubComposePathSchema, text: z.string().min(1).max(1048576),
    digest: GithubStarterSourceSchema.shape.composeDigest }).array().max(8).optional(),
  workflows: z.array(z.string().min(1).max(300)).min(1).max(50),
});
export const GithubStarterPublishSchema = z.strictObject({
  source: GithubStarterSourceSchema,
  expected: GithubStarterPreviewSchema.omit({ compose: true, overrides: true, workflows: true }),
  creationKey: z.uuid().optional(),
});
export type GithubStarterSource = z.infer<typeof GithubStarterSourceSchema>;
export type GithubStarterDestination = z.infer<typeof GithubStarterDestinationSchema>;
export type GithubStarterPreview = z.infer<typeof GithubStarterPreviewSchema>;
export type GithubStarterPublish = z.infer<typeof GithubStarterPublishSchema>;
export const GithubDisconnectTargetSchema = z.object({
  resource: z.string().min(1).max(256),
  revision: z.number().int().positive(),
  installationId: z.number().int().positive().nullable(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  repositories: z.array(repositoryName).max(100),
}).strict();
export const GithubDisconnectSchema = GithubDisconnectTargetSchema.omit({ repositories: true }).extend({ planId: z.uuid() });

export type GithubRegistration = z.infer<typeof GithubRegistrationSchema>;
export type GithubConnectionStatus = z.infer<typeof GithubConnectionStatusSchema>;
export type GithubDisconnectTarget = z.infer<typeof GithubDisconnectTargetSchema>;
export type GithubDisconnect = z.infer<typeof GithubDisconnectSchema>;

export const GithubAccountSchema = z.object({ id: z.number().int().positive().optional(), login: z.string(),
  type: z.enum(['User', 'Organization']) });
export const GithubAppIdentitySchema = z.object({ id: z.number().int().positive(), slug: z.string(), name: z.string(),
  owner: GithubAccountSchema, external_url: z.string().url(), public: z.literal(false) });
export const GithubAppInstallationSchema = z.object({ id: z.number().int().positive(), account: GithubAccountSchema,
  app_id: z.number().int().positive(), repository_selection: z.enum(['all', 'selected']),
  suspended_at: z.string().nullable(), updated_at: z.string(),
  permissions: z.object({ repository_creation: z.enum(['read', 'write']).optional() }).optional() });
export const GithubAppInstallationsSchema = z.array(GithubAppInstallationSchema);
export const GithubInstallationRepositoriesSchema = z.object({ total_count: z.number().int().nonnegative(),
  repositories: z.array(z.object({ id: z.number().int().positive(), full_name: repositoryName })).max(100) });
export type GithubAccount = z.infer<typeof GithubAccountSchema>;
export type GithubAppInstallation = z.infer<typeof GithubAppInstallationSchema>;

const provider = new GithubAppProvider();

export function githubConnectionOwner(resource: string | undefined): GithubConnectionOwner | undefined {
  const [kind, account, extra] = resource?.split(':') ?? [];
  const result = owner.safeParse({ kind, account: account?.toLowerCase() });
  return extra === undefined && result.success ? result.data : undefined;
}

export function githubConnectionConfig(owner: GithubConnectionOwner, state: string, siteOrigin: string, callbackUrl: string, setupUrl: string) {
  return {
    name: githubConnectionName(siteOrigin, state), url: siteOrigin, callbackUrl, setupUrl,
    ...(owner.kind === 'organization' ? { org: owner.account } : {}),
    description: 'Connect approved source repositories to your private Platfolio workspace',
    permissions: { metadata: 'read', contents: 'write', workflows: 'write', actions: 'write',
      ...(owner.kind === 'organization' ? { repository_creation: 'write' } : {}) },
  };
}

export function githubConnectionName(siteOrigin: string, state: string): string {
  return 'Platfolio ' + createHash('sha256').update(siteOrigin + '\n' + state).digest('hex').slice(0, 16);
}

export function githubRegistrationTarget(config: ReturnType<typeof githubConnectionConfig>, state: string): string {
  return provider.registrationUrl(config, state);
}

export function githubRegistrationManifest(config: ReturnType<typeof githubConnectionConfig>) {
  return provider.appManifest(config);
}

export function githubInstallationTarget(slug: string): string {
  return provider.installUrl(slug);
}
