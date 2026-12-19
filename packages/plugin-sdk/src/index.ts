import type { InfraProvider } from '../../contracts/src/infra.ts';
import type { HostingTarget } from '../../contracts/src/customer-hosting-commands.ts';
import type { InstallationDeploymentProviderFactory } from '../../contracts/src/installation-deployment.ts';
import type { PluginProcess, PluginRole, PluginSelection } from '../../contracts/src/plugin-profile.ts';

export type { CliCommand, CliContribution, CliExit, CliResult } from '../../contracts/src/cli.ts';
export type { ApplyResult, DeleteOptions, DeleteResult, InfraPlan, InfraProvider, StateSnapshot } from '../../contracts/src/infra.ts';
export type { InstallationDeploymentProviderFactory } from '../../contracts/src/installation-deployment.ts';
export type { PluginProcess, PluginRole } from '../../contracts/src/plugin-profile.ts';

export { CONTRACT_VERSION as providerContractVersion } from '../../contracts/src/generated/contract-version.ts';

export const pluginSdkVersion = '1.0.0';

export type HostingAdapter = InfraProvider & {
  bindInstance?(target: HostingTarget): InfraProvider | undefined;
};

export interface ManagedRunnerAdapter {
  id: string;
  missingCredentials(env: NodeJS.ProcessEnv): readonly string[];
  bind(env: NodeJS.ProcessEnv, dispatchId: string): {
    provider: InfraProvider;
    dispose(): Promise<unknown>;
  };
}

export interface PluginContext {
  role: PluginRole;
  process: PluginProcess;
  config: Readonly<PluginSelection['config']>;
}

export interface PluginContribution {
  hosting?: HostingAdapter;
  installation?: InstallationDeploymentProviderFactory;
  runner?: ManagedRunnerAdapter;
  start?(context: PluginContext, signal: AbortSignal): Promise<void | (() => void | Promise<void>)>;
}

export type PluginFactory = (context: PluginContext) => PluginContribution | Promise<PluginContribution>;

export function definePlugin(factory: PluginFactory): PluginFactory {
  return factory;
}
