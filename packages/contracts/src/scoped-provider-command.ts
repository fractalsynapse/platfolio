import { appBucketInputs } from './app-provider-integrations.ts';
import type { CustomerHostingCommand } from './customer-hosting-commands.ts';
import type { RuntimeIntegrationCapability } from './runtime-integration.ts';
import type { IdentityClientRequest } from './shared-identity-execution.ts';

export const providerBindingHeader = 'x-platfolio-provider-binding';
export const objectStorageBindingHeader = 'x-platfolio-object-storage-binding';
export const registryBindingHeader = 'x-platfolio-registry-binding';
export function isProviderRevocation(action: ProviderCommand['action']) {
  return action === 'github-disconnect' || action === 'github-disconnect-target' ||
    action === 'railway-disconnect' || action === 'railway-disconnect-target';
}

export type ProviderCommand = CustomerHostingCommand | { action: 'hosting-identity'; body: IdentityClientRequest };
export function scopedProviderCommand(command: ProviderCommand): {
  package: '@platfolio/railway' | '@platfolio/github' | '@platfolio/server' | '@platfolio/cloudflare';
  capability: RuntimeIntegrationCapability;
  target?: { id: string; teamId: string };
} | undefined {
  const { action, body } = command;
  if (action === 'hosting-identity') {
    return { package: '@platfolio/railway', capability: 'hosting',
      target: { id: command.body.target.consumerInstanceId, teamId: command.body.target.teamId } };
  }
  if (action === 'hosting-app-provider') {
    const adapter = command.body.adapter;
    return { package: `@platfolio/${adapter}`, capability: adapter === 'cloudflare' ? 'object-storage' : 'hosting',
      target: command.body.target };
  }
  if (action.startsWith('hosting-') && action !== 'hosting-draft-secret-save' && action !== 'hosting-draft-secret-presence') {
    const target = action === 'hosting-observe' ? command.body : body && 'target' in body ? body.target : undefined;
    if (!target || typeof target !== 'object' || !('id' in target) || !('teamId' in target)) return;
    return { package: 'provider' in target && target.provider === 'server' ? '@platfolio/server' : '@platfolio/railway', target, capability:
      action === 'hosting-app-backups' || action.startsWith('hosting-recovery-') ? 'volume-backup' : 'hosting' };
  }
  if (action === 'github-build-dispatch' || action === 'github-build-observe') {
    return { package: '@platfolio/github', capability: 'workflow' };
  }
  if (action === 'github-release-image' || action === 'registry-upstream-attach' && command.body.origin === 'https://ghcr.io' ||
      (action === 'registry-check-public-image' || action === 'registry-resolve-source-image' || action === 'registry-collect-source-image') &&
        /^(?:https:\/\/)?ghcr\.io\//i.test(command.body.image)) {
    return { package: '@platfolio/github', capability: 'registry' };
  }
  if (action.startsWith('github-')) {
    return { package: '@platfolio/github', capability: 'source-control' };
  }
  if (action === 'app-sign-in-recovery') {
    return { package: '@platfolio/railway', capability: 'hosting', target: command.body.binding.target };
  }
  if (action === 'service-binding-consumer' || action === 'service-binding-successor' ||
      action === 'read-app-access-authority' || action === 'app-access-grants' ||
      action === 'read-provisioned-app-access' || action === 'provisioned-app-access-grants') {
    return { package: '@platfolio/railway', capability: 'hosting', target: command.body.target };
  }
  if (['authorize', 'callback', 'railway-workspace-token', 'railway-token-review-prepare', 'railway-token-review-decide',
    'railway-token-status', 'railway-disconnect', 'railway-disconnect-target',
    'start', 'remove', 'redeploy', 'template-start', 'template-restore', 'template-remove', 'template-redeploy',
    'domains-list', 'domain-attach', 'domain-detach', 'brand-apply'].includes(action)) {
    return { package: '@platfolio/railway', capability: 'installation' };
  }
}

export function scopedBucketCommand(command: ProviderCommand) {
  if (command.action === 'hosting-apply' || command.action === 'hosting-redeploy-reviewed') {
    const { target, plan } = command.body;
    if (plan && appBucketInputs(plan).length) return { target, plan };
  }
}
