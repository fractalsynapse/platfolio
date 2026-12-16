import type { ProviderCommand } from '../../../packages/contracts/src/scoped-provider-command.ts';
import type { RuntimeIntegrationCapability } from '../../../packages/contracts/src/runtime-integration.ts';
import { customerRegistryUpstream, type GithubRegistryPull } from '@platfolio/deployments/artifacts/customer-registry-upstream';
import { installationCommands, type Reply } from './commands.ts';
import { registerHosting } from './commands/hosting.ts';
import { registerIdentity } from './commands/identity.ts';
import { registerSource } from './commands/source.ts';
import { registerRegistry } from './commands/registry.ts';
import { registerSetup } from './commands/setup.ts';
import { registerWorkspace } from './commands/workspace.ts';
import type { InstallationRuntime, SpokeHosting } from './runtime.ts';

export function scopedProviderDispatch(worker: InstallationRuntime) {
  const dispatchers = new WeakMap<object, { commands: ReturnType<typeof installationCommands>; provider?: SpokeHosting }>();
  return async (bindings: Readonly<Partial<Record<RuntimeIntegrationCapability, object>>>, release: string, capability: RuntimeIntegrationCapability,
    command: ProviderCommand, reply: Reply) => {
    const binding = bindings[capability];
    if (!binding) {
      reply(503, { message: 'Enable a release that provides the required capability.' });
      return;
    }
    let dispatcher = dispatchers.get(binding);
    if (!dispatcher) {
      const picked = binding as {
        createSpoke?: (options: InstallationRuntime['providerOptions']) => SpokeHosting;
        createConnection?: (vault: InstallationRuntime['bao']) => InstallationRuntime['github'];
      };
      const commands = installationCommands();
      let provider: SpokeHosting | undefined;
      if (typeof picked?.createSpoke === 'function') {
        const selected = picked.createSpoke({ ...worker.providerOptions, connection: { ...worker.providerOptions.connection, release } });
        provider = selected;
        commands.register(on => registerHosting(on, { ...worker, hosting: selected.hosting }, target => selected.hosting.bindInstance?.(target)));
        commands.register(on => registerIdentity(on, selected));
        commands.register(on => registerSetup(on, { ...worker, oauth: selected.oauth }));
        commands.register(on => registerWorkspace(on, { ...worker, oauth: selected.oauth, sourceHosting: selected.sourceHosting,
          launch: worker.provider.launch, privateRun: worker.provider.privateRun }));
      } else if (typeof picked?.createConnection === 'function') {
        const github = picked.createConnection(worker.bao);
        const registry = bindings.registry as { pull?: GithubRegistryPull } | undefined;
        commands.register(on => registerSource(on, { github, imagePreparation: worker.sourceCommands(github, registry?.pull) }));
        if (registry?.pull) commands.register(on => registerRegistry(on, {
          ...worker, upstreamRegistry: customerRegistryUpstream(worker.bao.registry, undefined, registry.pull),
        }));
      } else {
        reply(503, { message: 'The enabled release cannot perform this task. Review an updated release in Marketplace.' });
        return;
      }
      dispatcher = { commands, ...(provider ? { provider } : {}) };
      dispatchers.set(binding, dispatcher);
    }
    const { commands, provider } = dispatcher;
    if (command.action === 'hosting-identity') {
      if (provider) await provider.identityCommands.direct(command.body, reply);
      else reply(503, null);
      return;
    }
    if (provider) await worker.runWithWorkspaceProvider(provider, () => commands.dispatch(command, reply));
    else await commands.dispatch(command, reply);
  };
}
