import type { DeploymentDependencyService } from '../../../packages/kernel/src/deployment-dependencies.ts';
import type { ProviderCommand } from '../../../packages/contracts/src/scoped-provider-command.ts';
import type { RuntimeIntegrationCapability } from '../../../packages/contracts/src/runtime-integration.ts';
import { customerRegistryUpstream, type GithubRegistryPull } from '@platfolio/deployments/artifacts/customer-registry-upstream';
import { checkedR2 } from './app-integration-hosting.ts';
import { installationCommands, type Reply } from './commands.ts';
import { registerHosting } from './commands/hosting.ts';
import { registerIdentity } from './commands/identity.ts';
import { registerSource } from './commands/source.ts';
import { registerRegistry } from './commands/registry.ts';
import { railwayTokenReview, registerSetup } from './commands/setup.ts';
import { registerWorkspace } from './commands/workspace.ts';
import type { InstallationRuntime, SpokeHosting } from './runtime.ts';

export function scopedProviderDispatch(worker: InstallationRuntime, deploymentDependencies: DeploymentDependencyService) {
  const dispatchers = new WeakMap<object, { workspaceId?: string; commands: ReturnType<typeof installationCommands>; provider?: SpokeHosting }>();
  return async (bindings: Readonly<Partial<Record<RuntimeIntegrationCapability, object>>>, release: string, capability: RuntimeIntegrationCapability, digest: string,
    command: ProviderCommand, reply: Reply) => {
    const binding = bindings[capability];
    if (!binding) {
      reply(503, { message: 'Enable a release that provides the required capability.' });
      return;
    }
    if (command.action === 'hosting-app-provider') {
      if (command.body.adapter === 'railway') return command.body.mode === 'preview' &&
        (binding as { reviewedAppBuckets?: unknown }).reviewedAppBuckets === 1 ? reply(204, null)
        : reply(422, { message: 'Enable a Railway release that supports reviewed R2 attachment.' });
      if (command.body.mode !== 'preview') return reply(404, null);
      const attachment = await checkedR2(worker, binding, digest, command.body.target, command.body.plan).catch(() => undefined);
      if (!attachment) return reply(422, { message: 'Authorize an existing R2 bucket in Vault and map all five R2 inputs to its designated container.' });
      return reply(200, { r2: attachment.evidence });
    }
    if (worker.attachedBucket() && (binding as { reviewedAppBuckets?: unknown }).reviewedAppBuckets !== 1) {
      return reply(422, { message: 'Enable a Railway release that supports reviewed R2 attachment.' });
    }
    const picked = binding as {
      createSpoke?: (options: InstallationRuntime['providerOptions']) => SpokeHosting;
      createConnection?: (vault: InstallationRuntime['bao']) => InstallationRuntime['github'];
    };
    const connection = worker.providerOptions?.connection;
    if (command.action === 'railway-token-review-prepare' || command.action === 'railway-token-review-decide' ||
        command.action === 'railway-token-status') {
      if (typeof picked.createSpoke !== 'function' || !connection) {
        reply(503, { message: 'Enable Railway to verify a workspace token.' });
        return;
      }
      await railwayTokenReview(worker, release + ':' + digest, command, reply);
      return;
    }
    let workspaceId: string | undefined = connection?.workspaceId;
    let initialWorkspace = false;
    if (typeof picked.createSpoke === 'function' && connection && !connection.projectId) {
      if (await worker.bao.status() !== 'ready') {
        reply(503, { message: 'Unlock the Vault before connecting Railway.' });
        return;
      }
      const { grant } = await worker.bao.readGrant();
      const pinned = grant && 'kind' in grant ? grant.workspaceId : undefined;
      if (command.action === 'railway-workspace-token') {
        if ((pinned || workspaceId) && (pinned || workspaceId) !== command.body.workspaceId) {
          reply(200, 'refused');
          return;
        }
        workspaceId = command.body.workspaceId;
        initialWorkspace = !pinned;
      } else {
        workspaceId = pinned ?? workspaceId;
        if (!workspaceId) {
          reply(503, { message: 'Connect a Railway workspace in Connections first.' });
          return;
        }
      }
    }
    let dispatcher = dispatchers.get(binding);
    if (!dispatcher || dispatcher.workspaceId !== workspaceId) {
      const commands = installationCommands();
      let provider: SpokeHosting | undefined;
      if (typeof picked.createSpoke === 'function' && connection && workspaceId) {
        const bao = connection.projectId ? worker.bao : {
          ...worker.bao,
          async readGrant() {
            const saved = await worker.bao.readGrant();
            if (saved.grant && 'kind' in saved.grant && saved.grant.workspaceId !== workspaceId) {
              throw new Error('The Railway workspace changed during verification.');
            }
            return saved;
          },
        };
        const selected = picked.createSpoke({ ...worker.providerOptions, bao,
          connection: { ...connection, workspaceId, release } });
        provider = selected;
        commands.register(on => registerHosting(on, { ...worker, hosting: selected.hosting, deploymentDependencies }, target => selected.hosting.bindInstance?.(target)));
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
      dispatcher = { commands, workspaceId, ...(provider ? { provider } : {}) };
      if (!initialWorkspace) dispatchers.set(binding, dispatcher);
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
