import { parse } from 'yaml';
import { z } from 'zod';
import type { RuntimeInstallationRole } from '../../contracts/src/installation-runtime.ts';

const pluginName = z.enum([
  'accounts', 'notifications', 'marketplace-hub', 'workspace-launch', 'public-team-profile',
  'account-email-addresses', 'support-intake', 'marketplace-spoke', 'app-hosting', 'local-connections',
  'workspace-setup', 'hub-federation', 'domain-sign-in', 'workspace-recovery', 'support-publishing',
]);
export type GatewayPlugin = z.infer<typeof pluginName>;

const id = z.string().regex(/^[a-z][a-z0-9-]*$/);
const row = z.object({ id, name: pluginName }).strict();
const patch = z.union([
  z.object({ insert: z.array(row).min(1) }).strict(),
  z.object({ id, name: pluginName.optional(), disabled: z.boolean().optional() }).strict(),
]);

export const gatewayProfiles = { hub: 'hub', private: 'spoke' } as const;
export type GatewayRole = (typeof gatewayProfiles)[RuntimeInstallationRole];

export function gatewayRole(role?: RuntimeInstallationRole): GatewayRole {
  return gatewayProfiles[role ?? 'private'];
}

export function composeGatewayProfile(runtimeRole: RuntimeInstallationRole, source: string, ...patches: string[]) {
  const entries = new Map<string, { name: GatewayPlugin; disabled?: boolean }>();
  const insert = ({ id, name }: z.infer<typeof row>) => {
    if (entries.has(id)) throw new Error('Duplicate gateway plugin entry ' + id);
    entries.set(id, { name });
  };
  z.array(row).parse(parse(source)).forEach(insert);
  for (const layer of patches) {
    for (const change of z.array(patch).parse(parse(layer))) {
      if ('insert' in change) {
        change.insert.forEach(insert);
        continue;
      }
      const previous = entries.get(change.id);
      if (!previous) throw new Error('Unknown gateway plugin entry ' + change.id);
      entries.set(change.id, {
        name: change.name ?? previous.name,
        disabled: change.disabled ?? previous.disabled ?? false,
      });
    }
  }
  const active = [...entries.values()].filter(({ disabled }) => !disabled).map(({ name }) => name);
  const plugins = new Set(active);
  if (plugins.size !== active.length) throw new Error('A gateway plugin is installed more than once');
  const role = gatewayRole(runtimeRole);
  return {
    role,
    has: (plugin: GatewayPlugin) => plugins.has(plugin),
    bind: <T>(plugin: GatewayPlugin, create: () => T) => plugins.has(plugin) ? create() : undefined,
    permits: (scope: string) => scope === 'both' || scope === role,
  };
}

export type GatewayProfile = ReturnType<typeof composeGatewayProfile>;
