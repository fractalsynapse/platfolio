import type { RequestListener } from 'node:http';
import { matchesWorkerCredential, type ExtensionDescriptor } from '@platfolio/kernel';
import { pluginProfileHeader } from '../../../packages/kernel/src/plugin-loader.ts';
import { CustomerHostingCommandSchema } from '../../../packages/contracts/src/customer-hosting-commands.ts';
import { installationWorkerReadiness } from '../../../packages/contracts/src/installation-runtime.ts';
import { SharedIdentityWorkerError } from '@platfolio/deployments/hosting/customer-shared-identity';
import { createRegistryGateway } from '@platfolio/deployments/artifacts/artifact-gateway';
import { setupUnavailable, type installationCommands } from './commands.ts';
import { spokeHosting, type InstallationRuntime } from './runtime.ts';

export function installationTransport(runtime: InstallationRuntime, commands: ReturnType<typeof installationCommands>, profileDigest: string): ExtensionDescriptor {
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
    void (async () => {
      let text = '';
      for await (const chunk of request) {
        text += String(chunk);
        if (text.length > 512 * 1024) { reply(400, null); return; }
      }
      const input: unknown = JSON.parse(text);
      if (identity) { await identityCommands.direct(input, reply); return; }
      const parsed = CustomerHostingCommandSchema.safeParse(input);
      if (!parsed.success) { reply(400, null); return; }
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
