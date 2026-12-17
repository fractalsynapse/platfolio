import type { ProductContract } from '@platfolio/api-contract/product';
import type { BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { spokeDirectory } from '@platfolio/workspaces';
import { workspacePackages } from '@platfolio/workspaces/spoke-packages';
import type { bindServerRunners } from './server-runners.ts';
import { bindOperatorReader } from './operator-reader.ts';

export function bindWorkspaceReaders(contract: ProductContract, context: KernelContext, config: BootConfig, siteOrigin: string, request: typeof fetch, serverSpokes?: ReturnType<typeof bindServerRunners>['spokes']) {
  const directory = spokeDirectory(context.store, siteOrigin, Boolean(config.marketplaceEnabled && config.hubBootstrapKey), request, serverSpokes);
  const packages = workspacePackages(context.store, config.installation?.configuration, config.build);
  const unavailable = { status: 503, reason: 'The hub has no verified private Platfolio package' } as const;
  return [
    bindOperatorReader(contract, context, 'listSpokePackages', async (personId, { query }) => {
      const body = await packages.list(query.teamId ? { teamId: String(query.teamId), personId } : undefined, query);
      if (!body) return { status: 404 };
      return body.items.length || packages.standard ? { status: 200, body } : unavailable;
    }),
    bindOperatorReader(contract, context, 'getSpokePackage', async (personId, { path, query }) => {
      const selected = await packages.get(query.teamId ? { teamId: String(query.teamId), personId } : undefined, String(path.releaseId));
      if (selected) return { status: 200, body: selected.release };
      return !query.teamId && !packages.standard && !String(path.releaseId).startsWith('spoke-custom-') ? unavailable : { status: 404 };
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
