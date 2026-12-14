import { Context, Service } from 'cordis';
import { CONTRACT_VERSION, HostingProviderIdSchema, satisfiesRange } from '@platfolio/contracts';
import { reconcileInstallation, type InstallationDeploymentProvider, type InstallationDeploymentProviderFactory,
  type InstallationReconciler } from '@platfolio/contracts/installation-deployment';

export interface InstallationDeploymentPlugins {
  reconciler?: InstallationReconciler;
  providers?: readonly InstallationDeploymentProviderFactory[];
}

export class InstallationDeploymentService extends Service<InstallationDeploymentPlugins> {
  static inject = [] as const;
  static provide = 'installationDeployment' as const;

  private readonly providers = new Map<string, InstallationDeploymentProvider>();

  constructor(ctx: Context, plugins: InstallationDeploymentPlugins = {}) {
    super(ctx, 'installationDeployment');
    for (const make of plugins.providers ?? []) {
      const provider = make(plugins.reconciler ?? reconcileInstallation);
      const id = HostingProviderIdSchema.parse(provider.id);
      if (this.providers.has(id)) throw new Error('Installation provider registered twice: ' + id);
      if (!satisfiesRange(provider.contract, `^${CONTRACT_VERSION}`)) {
        throw new Error('Installation provider has an incompatible contract version: ' + id);
      }
      if (provider.workspace?.id !== undefined && provider.workspace.id !== id) {
        throw new Error('Installation authorization provider does not match: ' + id);
      }
      if (!provider.workspace && !provider.bindWorkspace && !provider.deployHub) throw new Error('Installation provider exposes no deployment operation: ' + id);
      this.providers.set(id, provider);
    }
  }

  forProvider(id: string) { return this.providers.get(id); }
}

declare module 'cordis' {
  interface Context { installationDeployment: InstallationDeploymentService }
}
