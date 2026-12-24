import { Context } from 'cordis';
import { FakeInfraProvider } from '../../contracts/src/fake-provider.ts';
import { InfraService, ProviderConfigSchema, type HostingPlugin } from './infra-provider.ts';
import type { InstallationDeploymentPlugins } from './installation-deployment.ts';
import { DeploymentDependencyService, type DeploymentDependencyRegistration } from './deployment-dependencies.ts';

export interface HostingOptions {
  provider?: string;
  contract?: string;
  providerAliases?: Readonly<Record<string, string>>;
  infrastructure?: readonly HostingPlugin[];
  installationDeployment?: InstallationDeploymentPlugins;
  deploymentDependencies?: readonly DeploymentDependencyRegistration[];
}

/** Common Cordis registration for API, workers and deployment jobs. */
export async function installHosting(ctx: Context, options: HostingOptions) {
  const config = ProviderConfigSchema.parse({ provider: options.provider ?? 'fake', contract: options.contract });
  const development = options.infrastructure === undefined && config.provider === 'fake';
  const providers = options.infrastructure ?? (development ? [new FakeInfraProvider()] : []);
  if (options.infrastructure === undefined && !providers.length) {
    throw new Error('Infrastructure provider "' + config.provider + '" is not configured');
  }
  await ctx.plugin(InfraService, { ...config, providers,
    ...(options.providerAliases ? { aliases: options.providerAliases } : {}),
    ...(options.installationDeployment ? { installationDeployment: options.installationDeployment } : {}) });
  await ctx.plugin(DeploymentDependencyService, options.deploymentDependencies ?? []);
}

/** CLI jobs can use hosting without loading the web server, SCM, or the database driver. */
export async function withHosting<T>(options: HostingOptions, run: (ctx: Context) => Promise<T>): Promise<T> {
  const ctx = new Context();
  try {
    await installHosting(ctx, options);
    return await run(ctx);
  } finally {
    await ctx.fiber.dispose();
  }
}
