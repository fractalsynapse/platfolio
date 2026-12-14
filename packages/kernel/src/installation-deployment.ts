import { Context, Service } from 'cordis';
import { reconcileInstallation, type InstallationReconciler } from '@platfolio/contracts/installation-deployment';

import { writeRailwayInstallation, type RailwayInstallationWriter } from '@platfolio/contracts/railway-installation-write';

export interface InstallationDeploymentPlugins {
  reconciler?: InstallationReconciler;
  railwayWriter?: RailwayInstallationWriter;
}

export class InstallationDeploymentService extends Service<InstallationDeploymentPlugins> {
  static inject = [] as const;
  static provide = 'installationDeployment' as const;

  readonly reconciler: InstallationReconciler;

  readonly railwayWriter: RailwayInstallationWriter;

  constructor(ctx: Context, plugins: InstallationDeploymentPlugins = {}) {
    super(ctx, 'installationDeployment');
    this.reconciler = plugins.reconciler ?? reconcileInstallation;
    this.railwayWriter = plugins.railwayWriter ?? writeRailwayInstallation;
  }
}

declare module 'cordis' {
  interface Context { installationDeployment: InstallationDeploymentService }
}
