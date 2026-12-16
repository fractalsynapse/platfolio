import type { RequestListener } from 'node:http';
import { matchesWorkerCredential, type ExtensionDescriptor } from '@platfolio/kernel';
import { privateIntegrationNpmSelection } from '../../../packages/contracts/src/private-integration-npm.ts';
import { fetchIntegrationPackage, IntegrationPackageUnavailable, IntegrationPackageInvalid } from '../../../packages/integration-marketplace/src/index.ts';
import type { InstallationRuntime } from './runtime.ts';

export function privateIntegrationNpm(worker: Pick<InstallationRuntime, 'workerKey' | 'team' | 'bao'>, request: typeof fetch = fetch): ExtensionDescriptor {
  const handler: RequestListener = (incoming, response) => {
    function reply(status: number, body: unknown = null) {
      response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      response.end(JSON.stringify(body));
    }
    if (incoming.method !== 'POST' || !matchesWorkerCredential(incoming.headers.authorization, worker.workerKey)) return reply(404);
    void (async () => {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of incoming) {
        size += chunk.length;
        if (size > 8192) return reply(422);
        chunks.push(chunk);
      }
      const selection = privateIntegrationNpmSelection.safeParse(JSON.parse(Buffer.concat(chunks).toString()));
      if (!selection.success) return reply(422);
      const { teamId, name, version } = selection.data;
      if (teamId !== worker.team) return reply(404);
      const token = await worker.bao.readPrivateIntegrationNpmGrant(name);
      if (!token) return reply(404);
      const artifact = await fetchIntegrationPackage({ name, version }, { token, fetch: request });
      return reply(200, { bytes: Buffer.from(artifact.tarball).toString('base64'), integrity: artifact.evidence.integrity });
    })().catch(error => {
      if (!response.headersSent) reply(error instanceof IntegrationPackageUnavailable ? 404 : error instanceof IntegrationPackageInvalid ? 422 : 503);
      else response.destroy();
    });
  };
  return {
    id: 'runtime-private-npm',
    requires: ['server'],
    onBoot({ server }) { return server.mountGateway('/runtime-integrations/npm', handler); },
  };
}
