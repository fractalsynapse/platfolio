import { paginateById } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { customerLaunch, type BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import type { workspaceConnections } from '@platfolio/workspaces/connections';
import type { bindPrivateSetup } from './private-setup.ts';
import { bindOperatorReader } from './operator-reader.ts';

type Connection = components['schemas']['Connection'];

export function bindConnectionDirectory(contract: ProductContract, context: KernelContext, config: BootConfig, installationId: string,
  hub: ReturnType<typeof workspaceConnections> | undefined, spoke: ReturnType<typeof bindPrivateSetup>, request: typeof fetch) {
  const { store } = context;
  const customer = config.role === 'private' ? config.customerLaunch : undefined;
  const worker = customer && customerLaunch(customer, request);

  async function visible(teamId: string, personId: string): Promise<Connection[] | undefined> {
    if (!(await store.getTeamMember(teamId, personId)).ok) return;
    if (config.role === 'hub') {
      const connections = hub?.list({ teamId, personId }) ?? [];
      if (!connections.length) return connections;
      const launches = await store.readTeamSpokeJournals(teamId, personId) ?? [];
      return connections.map((item) => ({ ...item, usedBy: launches
        .filter(({ workspaceId, removedAt }) => !removedAt && item.allowedResources?.includes(workspaceId))
        .slice(0, 100).map((launch) => ({ installationId, teamId, spokeId: launch.id, environment: 'production' })) }));
    }
    if (!customer || customer.teamId !== teamId || !worker) return [];
    const [marketplace, hosting] = await Promise.all([spoke?.readMarketplace(), worker.call('setup')]);
    const rows: Connection[] = [];
    if (hosting.ok) {
      const state = (hosting.body as { railway?: unknown } | null)?.railway;
      if (state === 'connected') rows.push({ id: 'railway', integrationId: 'railway', label: 'Railway', teamId, status: 'verified',
        evidence: { source: 'worker', freshness: 'current', result: 'verified' } });
    }
    if (marketplace?.hubTeamId) rows.push({
      id: 'marketplace', integrationId: 'marketplace', teamId, label: marketplace.evidence?.reference ?? 'Platfolio marketplace',
      status: marketplace.state === 'connected' ? 'verified' : marketplace.state === 'revoked' ? 'revoked' :
        marketplace.state === 'failed' ? 'failed' : 'pending',
      allowedResources: [marketplace.hubTeamId], ...(marketplace.evidence ? { evidence: marketplace.evidence } : {}),
    });
    return rows;
  }
  return [
    bindOperatorReader(contract, context, 'listConnections', async (personId, { path, query }) => {
      const teamId = String(path.teamId);
      const items = await visible(teamId, personId);
      if (!items) return { status: 404 };
      const selected = items.filter(({ integrationId }) => !query.integrationId || query.integrationId === integrationId);
      return { status: 200, body: paginateById(selected, typeof query.limit === 'number' ? query.limit : 30,
        typeof query.cursor === 'string' ? query.cursor : undefined, [teamId, personId, query.integrationId]) };
    }),
    bindOperatorReader(contract, context, 'getConnection', async (personId, { path }) => {
      const item = (await visible(String(path.teamId), personId))?.find(({ id }) => id === path.connectionId);
      return item ? { status: 200, body: item } : { status: 404 };
    }),
  ];
}
