import type { IntegrationRevision } from '../../../packages/contracts/src/integration-state.ts';
import type { admittedFleetRelease } from '../../../integrations/server/src/fleet/admitted-release.ts';
import { paginateById } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import { type convergeFleetRelease, type fleetInventory, type fleetRollout } from '../../../integrations/server/src/fleet/shared-server-fleet.ts';
import type { RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { serverRunnerState } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { runnerIntegrationScope } from './server-native-release.ts';

type Installation = Omit<Model['ServerRunnerIssuerScope'], 'teamId'>;

export function bindSharedServerFleet(contract: ProductContract, context: KernelContext,
  runtime: ReturnType<typeof runtimeIntegrations>, installation: Installation, site: string, clock = Date.now) {
  const state = serverRunnerState(context.store.serverRunners, installation.installationId, site, clock);
  const reads = ['getSharedServerFleet', 'getSharedServerFleetRollout'].map(name => bindOperatorReader(contract, context, name, async (actor, { path, query }, operator) => {
    const teamId = String(path.teamId);
    const membership = await context.store.getTeamMember(teamId, actor);
    if (!membership.ok) return { status: 404 } as const;
    if (membership.value.role !== 'owner' || operator && operator.claims.clientId !== 'platfolio-web' &&
        !operator.claims.scope.includes('server-runners:read')) return { status: 403 } as const;
    const scope = { ...installation, teamId };
    const view = await runtime.use(runnerIntegrationScope(scope), '@platfolio/server', 'api', 'installation', async (binding, pin) => {
      const release = await context.store.runtimeIntegrations.release(pin.releaseId);
      if (!release?.evidence.manifest.platfolioIntegration.productContribution?.operationIds.includes(name)) return;
      const { fleetInventory: inventory, fleetRollout: rollout } = binding as { fleetInventory?: typeof fleetInventory; fleetRollout?: typeof fleetRollout };
      const { managed } = await state.read(teamId);
      if (!managed.sharedFleet || managed.sharedFleet.activationRevision !== pin.revision) return;
      if (name === 'getSharedServerFleetRollout') return rollout?.(managed.sharedFleet, managed, scope, String(path.rolloutId), clock());
      const inventoryView = inventory?.(managed.sharedFleet, managed, scope, clock());
      if (!inventoryView) return;
      // Released adapters may list an approved discovery receipt until the runner acknowledges its profile.
      return { ...inventoryView, awaitingApproval: inventoryView.awaitingApproval.filter(row => !managed.runners[row.id]) };
    });
    if (!view) return { status: 404 } as const;
    if (!('mode' in view)) return { status: 200, body: view } as const;
    const rows = [
      ...view.servers.map(row => ({ id: row.id, server: row })),
      ...view.awaitingApproval.map(row => ({ id: row.id, pending: row })),
    ].sort((left, right) => left.id.localeCompare(right.id));
    const page = paginateById(rows, typeof query.limit === 'number' ? query.limit : 30,
      typeof query.cursor === 'string' ? query.cursor : undefined, [installation.installationId, teamId, actor, view.id]);
    return { status: 200, body: { ...view,
      servers: page.items.flatMap(row => 'server' in row ? [row.server] : []),
      awaitingApproval: page.items.flatMap(row => 'pending' in row ? [row.pending] : []),
      ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
    } satisfies Model['SharedServerFleet'] } as const;
  }));
  return { reads, async activated(revision: IntegrationRevision, teamId: string, actor: string) {
    if (revision.package !== '@platfolio/server' || revision.state !== 'enabled' || revision.scope.kind === 'platform') return true;
    const release = await context.store.runtimeIntegrations.release(revision.releaseId);
    if (!release?.evidence.manifest.platfolioIntegration.productContribution) return true;
    const scope = { ...installation, teamId };
    const result = await runtime.use(runnerIntegrationScope(scope), '@platfolio/server', 'api', 'installation', async (binding, current) => {
      if (current.changeId !== revision.changeId) return false;
      const { fleet } = binding as { fleet?: { admittedFleetRelease: typeof admittedFleetRelease; convergeFleetRelease: typeof convergeFleetRelease } };
      const desired = fleet?.admittedFleetRelease(release.id, release.evidence);
      if (!fleet || !desired) return false;
      return await state.change(teamId, actor, ({ managed }, now) => Boolean(fleet.convergeFleetRelease(managed, scope, desired, revision.revision, now)));
    });
    return result === true;
  } };
}
