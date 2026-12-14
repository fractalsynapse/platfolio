import { Context, Service } from 'cordis';
import { reconcileInstallation, type InstallationReconciler } from '@platfolio/contracts/installation-deployment';

export class InstallationDeploymentService extends Service<InstallationReconciler> {
  static inject = [] as const;
  static provide = 'installationDeployment' as const;

  readonly reconciler: InstallationReconciler;

  constructor(ctx: Context, reconciler: InstallationReconciler = reconcileInstallation) {
    super(ctx, 'installationDeployment');
    this.reconciler = reconciler;
  }
}

declare module 'cordis' {
  interface Context { installationDeployment: InstallationDeploymentService }
}
