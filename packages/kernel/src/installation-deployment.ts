import { CONTRACT_VERSION, HostingProviderIdSchema, satisfiesRange } from '../../contracts/src/infra.ts';
import { reconcileInstallation, type InstallationDeploymentProvider, type InstallationDeploymentProviderFactory,
  type InstallationReconciler } from '@platfolio/contracts/installation-deployment';

export interface InstallationDeploymentPlugins {
  reconciler?: InstallationReconciler;
  providers?: readonly InstallationDeploymentProviderFactory[];
}

export function installationProviders(plugins: InstallationDeploymentPlugins = {}) {
  const providers = new Map<string, InstallationDeploymentProvider>();
  for (const make of plugins.providers ?? []) {
    const provider = make(plugins.reconciler ?? reconcileInstallation);
    const id = HostingProviderIdSchema.parse(provider.id);
    if (providers.has(id)) throw new Error('Installation provider registered twice: ' + id);
    if (!satisfiesRange(provider.contract, `^${CONTRACT_VERSION}`)) {
      throw new Error('Installation provider has an incompatible contract version: ' + id);
    }
    if (provider.workspace?.id !== undefined && provider.workspace.id !== id) {
      throw new Error('Installation authorization provider does not match: ' + id);
    }
    if (!provider.workspace && !provider.bindWorkspace && !provider.deployHub) throw new Error('Installation provider exposes no deployment operation: ' + id);
    providers.set(id, provider);
  }
  return providers;
}
