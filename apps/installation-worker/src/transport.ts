import type { RequestListener } from 'node:http';
import { matchesWorkerCredential, type ExtensionDescriptor } from '@platfolio/kernel';
import { pluginProfileHeader } from '../../../packages/kernel/src/plugin-loader.ts';
import { CustomerHostingCommandSchema } from '../../../packages/contracts/src/customer-hosting-commands.ts';
import { installationWorkerReadiness } from '../../../packages/contracts/src/installation-runtime.ts';
import { SharedIdentityWorkerError } from '@platfolio/deployments/hosting/customer-shared-identity';
import { createRegistryGateway } from '@platfolio/deployments/artifacts/artifact-gateway';
import { setupUnavailable, type installationCommands } from './commands.ts';
import { spokeHosting, type InstallationRuntime } from './runtime.ts';
import { checkedR2 } from './app-integration-hosting.ts';
import { objectStorageBindingHeader, providerBindingHeader, registryBindingHeader, scopedBucketCommand, scopedProviderCommand } from '../../../packages/contracts/src/scoped-provider-command.ts';
import type { GithubRegistryPull } from '@platfolio/deployments/artifacts/customer-registry-upstream';
import { IdentityClientRequestSchema } from '../../../packages/contracts/src/shared-identity-execution.ts';
import type { installationIntegrationWorker } from './runtime-integrations.ts';
import { scopedProviderDispatch } from './scoped-provider-dispatch.ts';

export function installationTransport(runtime: InstallationRuntime, commands: ReturnType<typeof installationCommands>, profileDigest: string,
  integrations?: ReturnType<typeof installationIntegrationWorker>): ExtensionDescriptor {
  const scopedDispatch = scopedProviderDispatch(runtime);
  const accept = (identityCommands: InstallationRuntime['provider']['identityCommands']): RequestListener => (request, response) => {
    const reply = (status: number, body: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      response.end(JSON.stringify(body));
    };
    const identity = request.url === '/identity';
    if (request.method !== 'POST' || (!identity && request.url !== '/launch') ||
        !matchesWorkerCredential(request.headers.authorization, runtime.workerKey)) {
      reply(404, null);
      return;
    }
    if (!integrations && (request.headers[providerBindingHeader] || request.headers[registryBindingHeader] || request.headers[objectStorageBindingHeader])) {
      reply(503, { message: 'The worker cannot accept this scoped integration binding.' });
      return;
    }
    void (async () => {
      let text = '';
      for await (const chunk of request) {
        text += String(chunk);
        if (text.length > 512 * 1024) { reply(400, null); return; }
      }
      const input: unknown = JSON.parse(text);
      if (identity) {
        if (!integrations) { await identityCommands.direct(input, reply); return; }
        const parsed = IdentityClientRequestSchema.safeParse(input);
        if (!parsed.success || parsed.data.target.teamId !== runtime.team) { reply(404, null); return; }
        const command = { action: 'hosting-identity' as const, body: parsed.data };
        const selected = scopedProviderCommand(command)!;
        const called = await integrations.withBinding(request.headers[providerBindingHeader], selected,
          (bindings, release, digest) => scopedDispatch(bindings, release, selected.capability, digest, command, reply));
        if (!called) reply(503, { message: 'Enable Railway for this platform to continue.' });
        return;
      }
      const parsed = CustomerHostingCommandSchema.safeParse(input);
      if (!parsed.success) { reply(400, null); return; }
      if (integrations && parsed.data.action === 'server-connection-info') {
        const configured = await runtime.bao.readServerGrant(runtime.team);
        if (!configured) return reply(404, null);
        const { grant } = configured;
        return reply(200, { id: 'server', integrationId: 'server', label: grant.label, teamId: runtime.team,
          status: 'pending', allowedResources: [grant.targetId] });
      }
      const selection = integrations && scopedProviderCommand(parsed.data);
      if (selection) {
        const command = parsed.data;
        const dispatch = () => integrations!.withBinding(request.headers[providerBindingHeader], selection,
          (bindings, release, digest) => scopedDispatch(bindings, release, selection.capability, digest, command, reply));
        const invoke = async () => {
          const scope = scopedBucketCommand(command);
          if (!scope || !selection.target) return dispatch();
          const called = await integrations!.withBinding(request.headers[objectStorageBindingHeader],
            { package: '@platfolio/cloudflare', capability: 'object-storage', target: selection.target },
            async (bindings, _release, digest) => {
              const attachment = scope.target.appIntegrations?.r2 &&
                await checkedR2(runtime, bindings['object-storage']!, digest, scope.target, scope.plan).catch(() => undefined);
              if (!attachment) {
                reply(409, { message: 'Verify the reviewed R2 bucket grant and request a fresh review.' });
                return;
              }
              if (!await runtime.runWithBucket(attachment, dispatch)) reply(503, { message: 'Enable the selected hosting integration.' });
            });
          if (!called) reply(503, { message: 'Enable Cloudflare for this platform before attaching the reviewed R2 bucket.' });
          return true;
        };
        const registry = request.headers[registryBindingHeader];
        if (registry && selection.package === '@platfolio/railway' && selection.target) {
          const called = await integrations!.withBinding(registry, {
            package: '@platfolio/github', capability: 'registry', target: selection.target,
          }, async bindings => {
            const { pull } = bindings.registry as { pull: GithubRegistryPull };
            if (!await runtime.runWithGithubRegistry(pull, invoke)) {
              reply(503, { message: 'Enable Railway for this platform to continue.' });
            }
          });
          if (!called) reply(503, { message: 'Enable GitHub for this platform before requesting a registry operation.' });
          return;
        }
        const called = await invoke();
        if (!called) reply(503, { message: 'Enable the required integration for this workspace or platform to continue.' });
        return;
      }
      await commands.dispatch(parsed.data, reply);
    })().catch((error: unknown) => reply(503, identity
      ? { message: error instanceof SharedIdentityWorkerError ? error.message : 'The identity operation could not read or write OpenBao or Keycloak.' }
      : setupUnavailable));
  };
  return {
    id: 'installation-transport',
    requires: ['infra'],
    routes: [
      { method: 'GET', path: installationWorkerReadiness, operationId: 'installationWorkerReady',
        async handle() {
          const state = await runtime.bao.status();
          return { status: state === 'unreachable' ? 503 : 200, body: { status: state } };
        } },
      { method: 'GET', path: '/status', operationId: 'installationWorkerStatus',
        async handle() { return { status: 200, headers: { [pluginProfileHeader]: profileDigest }, body: { status: 'ok' } }; } },
    ],
    onBoot({ server, infra }) {
      const handler = accept(spokeHosting.require(infra).identityCommands);
      const launch = server.mountGateway('/launch', handler);
      const identity = server.mountGateway('/identity', handler);
      return () => { launch(); identity(); };
    },
  };
}

export function installationRegistry(runtime: InstallationRuntime): ExtensionDescriptor[] {
  const { registryKeys, gatewayOrigin, registryBackend, gatewayPort, listenHost } = runtime;
  if (!registryKeys || !gatewayOrigin || !registryBackend) return [];
  return [{
    id: 'installation-oci-registry',
    async onBoot() {
      const registry = createRegistryGateway({
        origin: gatewayOrigin.origin, backend: registryBackend.origin,
        ...(registryBackend.authorization ? { backendAuthorization: registryBackend.authorization } : {}),
      }, registryKeys.authorize);
      await new Promise<void>((ready, reject) => {
        registry.once('error', reject);
        registry.listen(gatewayPort, listenHost, () => {
          registry.off('error', reject);
          ready();
        });
      });
      return () => new Promise<void>((closed, failed) => {
        registry.close(error => error ? failed(error) : closed());
        registry.closeAllConnections();
      });
    },
  }];
}
