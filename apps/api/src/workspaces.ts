import type { ProductContract } from '@platfolio/api-contract/product';
import type { BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { spokeDirectory, spokePackage, spokePackagePage } from '@platfolio/workspaces';
import { bindOperatorReader } from './operator-reader.ts';

export function bindWorkspaceReaders(contract: ProductContract, context: KernelContext, config: BootConfig, siteOrigin: string, request: typeof fetch) {
  if (config.role !== 'hub') return [];
  const directory = spokeDirectory(context.store, siteOrigin, Boolean(config.marketplaceEnabled && config.hubBootstrapKey), request);
  const release = spokePackage(config.installation?.configuration, config.build);
  const unavailable = { status: 503, reason: 'The hub has no verified private Platfolio package' } as const;
  return [
    bindOperatorReader(contract, context, 'listSpokePackages', async (_actor, { query }) => release
      ? { status: 200, body: spokePackagePage(release, query) } : unavailable),
    bindOperatorReader(contract, context, 'getSpokePackage', async (_actor, { path }) => {
      if (!release) return unavailable;
      return path.releaseId === release.id ? { status: 200, body: release } : { status: 404 };
    }),
    bindOperatorReader(contract, context, 'listSpokes', async (personId, { path, query }) => {
      const body = await directory.list(personId, String(path.teamId), query);
      return body ? { status: 200, body } : { status: 404 };
    }),
    bindOperatorReader(contract, context, 'getSpoke', async (personId, { path }) => {
      const body = await directory.get(personId, String(path.teamId), String(path.spokeId));
      return body ? { status: 200, body } : { status: 404 };
    }),
  ];
}
