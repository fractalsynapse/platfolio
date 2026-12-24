import { z } from 'zod';

const id = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const packageName = z.string().regex(/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/);
export const pluginDigest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
export const pluginRole = z.enum(['hub', 'spoke']);
export const pluginProcess = z.enum(['api', 'installation-worker', 'support-worker', 'ci', 'managed-action']);
const targets = { roles: z.array(pluginRole).min(1), processes: z.array(pluginProcess).min(1) };
const settings = z.record(id, z.union([z.string(), z.number(), z.boolean(), z.strictObject({ credentialRef: id })]));

export const pluginSelection = z.strictObject({
  package: packageName,
  source: z.string().min(1).max(512),
  ...targets,
  config: settings.default({}),
});
export const pluginManifest = z.strictObject({
  name: packageName,
  version: z.string().min(1),
  platfolio: z.strictObject({
    id,
    sdk: z.string().min(1),
    entry: z.string().regex(/^\.\/(?:[\w.-]+\/)*[\w.-]+\.(?:js|mjs)$/),
    capabilities: z.array(z.enum(['hosting', 'installation', 'runner', 'extension', 'deployment-dependencies'])).min(1),
    config: z.record(id, z.enum(['string', 'number', 'boolean', 'credentialRef'])).default({}),
    ...targets,
  }),
});
export const pluginProfile = z.strictObject({ schemaVersion: z.literal(1), plugins: z.array(pluginSelection) });
export const pluginLock = z.strictObject({
  schemaVersion: z.literal(1),
  selectionDigest: pluginDigest,
  dependencyDigest: pluginDigest,
  plugins: z.array(z.strictObject({
    selection: pluginSelection,
    manifest: pluginManifest,
    moduleDigest: pluginDigest,
    sourceCommit: z.string().regex(/^[a-f0-9]{40}$/).optional(),
  })),
});

export type PluginSelection = z.infer<typeof pluginSelection>;
export type PluginLock = z.infer<typeof pluginLock>;
export type PluginRole = z.infer<typeof pluginRole>;
export type PluginProcess = z.infer<typeof pluginProcess>;
