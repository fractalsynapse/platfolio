import { platformDeploymentDependencies } from '@platfolio/deployments/hosting/platform-dependencies';
import { privateIntegrationNpm } from './integration-npm.ts';
import { installationIntegrationWorker } from './runtime-integrations.ts';
import { runWorker, type KernelOptions } from '@platfolio/kernel';
import { loadPlugins } from '../../../packages/kernel/src/plugin-loader.ts';
import { installationCommands } from './commands.ts';
import { registerHosting } from './commands/hosting.ts';
import { registerIdentity } from './commands/identity.ts';
import { registerMarketplace } from './commands/marketplace.ts';
import { registerRegistry } from './commands/registry.ts';
import { registerSetup } from './commands/setup.ts';
import { registerSource } from './commands/source.ts';
import { registerWorkspace } from './commands/workspace.ts';
import { installationRuntime, spokeHosting } from './runtime.ts';
import { installationRegistry, installationTransport } from './transport.ts';

async function configureInstallationWorker(env: NodeJS.ProcessEnv): Promise<KernelOptions> {
  const plugins = await loadPlugins('spoke', 'installation-worker');
  const runtime = installationRuntime(env);
  const { provider } = runtime;
  const commands = installationCommands();
  const integrations = env.PLATFOLIO_INTEGRATION_MARKETPLACE === 'on' ? installationIntegrationWorker(runtime) : undefined;
  return {
    provider: provider.hosting.describe().provider,
    infrastructure: [{ ...provider.hosting, capabilities: new Map([spokeHosting.bind(provider)]) }, ...plugins.hosting],
    deploymentDependencies: [...platformDeploymentDependencies, ...plugins.deploymentDependencies],
    requiredServices: ['infra', 'server', 'extensions'],
    server: { host: runtime.listenHost, port: runtime.port, requestTimeoutMs: 10_000, socketTimeoutMs: 0 },
    extensions: [
      ...plugins.extensions,
      commands.group('spoke-source', (register) => registerSource(register, runtime)),
      commands.group('spoke-registry', (register) => registerRegistry(register, runtime)),
      commands.group('spoke-marketplace', (register) => registerMarketplace(register, runtime)),
      commands.group('spoke-identity', (register, { infra }) =>
        registerIdentity(register, { ...runtime, ...spokeHosting.require(infra) }), ['infra']),
      commands.group('spoke-setup', (register, { infra }) =>
        registerSetup(register, { ...runtime, ...spokeHosting.require(infra) }, Boolean(integrations)), ['infra']),
      commands.group('spoke-workspace', (register, { infra }) =>
        registerWorkspace(register, { ...runtime, ...spokeHosting.require(infra) }), ['infra']),
      commands.group('spoke-hosting', (register, { infra, deploymentDependencies }) => registerHosting(register, { ...runtime, ...spokeHosting.require(infra), deploymentDependencies },
        target => infra.forInstance(target)), ['infra', 'deploymentDependencies']),
      ...installationRegistry(runtime),
      ...(integrations ? [integrations, privateIntegrationNpm(runtime)] : []),
      installationTransport(runtime, commands, plugins.digest, integrations),
    ],
  };
}

runWorker('installation worker', () => configureInstallationWorker(process.env));
