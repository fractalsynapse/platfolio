import { verifyBuildImages } from '@platfolio/deployments/hosting/customer-build-images';
import { customerRegistryStatus } from '@platfolio/deployments/artifacts/customer-registry-upstream';
import type { RegisterCommand } from '../commands.ts';
import type { InstallationRuntime } from '../runtime.ts';

type Dependencies = Pick<InstallationRuntime,
  'marketplaceCopy' | 'marketplace' | 'registryReleaseStatus' | 'registryRetention' | 'registryBackend' | 'gatewayOrigin' | 'team' | 'retainedUser' | 'upstreamRegistry' | 'localGatewayHost' | 'gatewayPort' | 'registryCommands'>;

export function registerRegistry(on: RegisterCommand, dependencies: Dependencies) {
  const { marketplaceCopy, marketplace, registryReleaseStatus, registryRetention, registryBackend, gatewayOrigin, team, retainedUser, upstreamRegistry, localGatewayHost, gatewayPort, registryCommands } = dependencies;
  on('marketplace-copy-status', async (command, reply) => {
    reply(200, await marketplaceCopy.status(command.body));
  });
  on('marketplace-copy-start', async (command, reply) => {
    const { platformId, version, descriptorDigest } = command.body.release;
    reply(200, await marketplaceCopy.start(command.body, () => marketplace.pullGrant({ platformId, version, descriptorDigest })));
  });
  on('registry-release-status', async (command, reply) => {
    reply(200, registryReleaseStatus(await registryRetention?.status(command.body)));
  });
  on('registry-verify-build', async (command, reply) => {
    if (!registryBackend || !gatewayOrigin) { reply(503, null); return; }
    const verified = await verifyBuildImages(team!, registryBackend, gatewayOrigin, command.body).catch(() => undefined);
    reply(verified ? 200 : 409, verified ?? null);
  });
  on('registry-status', async (_command, reply) => {
    const mode = retainedUser ? 'existing' : 'included';
    reply(200, await customerRegistryStatus({ mode, ...(gatewayOrigin && registryBackend ? { gateway: gatewayOrigin } : {}),
      upstream: upstreamRegistry, storageHealth: `http://${localGatewayHost}:${gatewayPort}/status` }));
  });
  on('registry-upstream-attach', async (command, reply) => {
    const attached = await upstreamRegistry.attach(command.body).catch(() => undefined);
    reply(attached ? 200 : 422, attached ?? null);
  });
  on('registry-release-sync', async (command, reply) => {
    const { platformId, version, descriptorDigest } = command.body.release;
    const status = await registryRetention?.start(command.body, () => marketplace.pullGrant({ platformId, version, descriptorDigest }));
    reply(200, registryReleaseStatus(status));
  });
  on([
    'registry-keys-list',
    'registry-key-create',
    'registry-key-revoke',
    'registry-ci-keys-list',
    'registry-ci-key-create',
    'registry-ci-key-revoke',
    'registry-managed-keys',
    'registry-managed-key-issue',
    'registry-managed-key-revoke',
  ], async (command, reply) => {
    return await registryCommands(command, reply);
  });
}
