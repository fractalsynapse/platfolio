import { reviewStagingFleetRollout } from '../../../integrations/server/src/fleet/staging-rollout-review.ts';
import { admittedFleetRelease } from '../../../integrations/server/src/fleet/admitted-release.ts';
import type { IntegrationRelease, IntegrationRevision } from '../../../packages/contracts/src/integration-state.ts';
import { paginateById } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import { fleetRollout as projectedRollout, type convergeFleetRelease, type fleetInventory, type fleetRollout } from '../../../integrations/server/src/fleet/shared-server-fleet.ts';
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
  return { reads, async observeStagingRollout(teamId: string, revision: IntegrationRevision) {
    const { managed } = await state.read(teamId);
    const fleet = managed.sharedFleet;
    if (!fleet || fleet.activationRevision !== revision.revision) return;
    const scope = { ...installation, teamId };
    const result = projectedRollout(fleet, managed, scope, revision.releaseId, clock());
    if (!result) return;
    const eligible = result.servers.filter(server => server.state !== 'revoked');
    const complete = eligible.length > 0 && eligible.every(server => server.state === 'ready' &&
      server.observedRelease?.integrationReleaseId === revision.releaseId && server.proxy?.state === 'verified' &&
      server.proxy.imageDigest === result.desiredRelease.proxyDigest);
    const firstBlocker = result.firstBlocker ?? (eligible.some(server => server.state === 'rolled_back' || server.state === 'blocked')
      ? { code: 'service_unreachable' as const, message: 'A runner did not verify its new release. Open the fleet update to review recovery.' } : undefined);
    return { id: result.id, complete, firstBlocker };
  }, async reviewStagingRollout(teamId: string, release: IntegrationRelease, trustedFleets: readonly string[]) {
    const target = admittedFleetRelease(release.id, release.evidence);
    if (!target) return { blocker: 'The selected release has no complete signed native distribution.' } as const;
    const { managed } = await state.read(teamId);
    return reviewStagingFleetRollout(managed, target, trustedFleets, clock());
  }, async activated(revision: IntegrationRevision, teamId: string, actor: string | undefined,
    rehearsal?: { fleetId: string; digest: string }) {
    if (!actor && (!rehearsal || installation.installationRole !== 'hub')) return false;
    if (revision.package !== '@platfolio/server' || revision.state !== 'enabled' || revision.scope.kind === 'platform') return true;
    const release = await context.store.runtimeIntegrations.release(revision.releaseId);
    if (!release?.evidence.manifest.platfolioIntegration.productContribution) return true;
    const scope = { ...installation, teamId };
    const result = await runtime.use(runnerIntegrationScope(scope), '@platfolio/server', 'api', 'installation', async (binding, current) => {
      if (current.changeId !== revision.changeId) return false;
      const { fleet } = binding as { fleet?: { admittedFleetRelease: typeof admittedFleetRelease; convergeFleetRelease: typeof convergeFleetRelease } };
      const desired = fleet?.admittedFleetRelease(release.id, release.evidence);
      if (!fleet || !desired) return false;
      return await state.change(teamId, actor, ({ managed }, now) => {
        if (rehearsal) {
          if (managed.sharedFleet?.id !== rehearsal.fleetId) return false;
          if (managed.sharedFleet.activationRevision !== revision.revision) {
            const review = reviewStagingFleetRollout(managed, desired, [rehearsal.fleetId], now);
            if (!('digest' in review) || review.digest !== rehearsal.digest) return false;
          }
        }
        return Boolean(fleet.convergeFleetRelease(managed, scope, desired, revision.revision, now));
      });
    });
    return result === true;
  } };
}
