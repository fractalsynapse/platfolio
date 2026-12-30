import { InvalidCursor, paginateById, scopedCursor } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import type { workspaceConnections } from '@platfolio/workspaces/connections';
import type { bindPrivateSetup } from './private-setup.ts';
import type { bindSpokeGithubConnection } from './spoke-github-connection.ts';
import type { bindSpokeRailwayConnection } from './spoke-railway-connection.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { listPublicPlatformTags } from '../../../packages/deployments/src/tagged-platform-release.ts';

type Connection = components['schemas']['Connection'];

export function bindConnectionDirectory(contract: ProductContract, context: KernelContext, installationId: string,
  workspace: { connections: ReturnType<typeof workspaceConnections> | undefined } | undefined, spoke: ReturnType<typeof bindPrivateSetup>,
  railway: ReturnType<typeof bindSpokeRailwayConnection>, github: ReturnType<typeof bindSpokeGithubConnection>, server?: (teamId: string) => Promise<Connection | undefined>,
  publicTags = false) {
  const { store } = context;

  async function visible(teamId: string, personId: string, id?: string): Promise<Connection[] | undefined> {
    if (!(await store.getTeamMember(teamId, personId)).ok) return;
    if (workspace) {
      const connections = workspace.connections?.list({ teamId, personId }) ?? [];
      if (!connections.length) return connections;
      const launches = await store.readTeamSpokeJournals(teamId, personId) ?? [];
      return connections.map((item) => ({ ...item, usedBy: launches
        .filter(({ id, workspaceId, projectId, removedAt }) => !removedAt && (item.railwayProject
          ? id === item.railwayProject.spokeId && projectId === item.railwayProject.projectId
          : item.allowedResources?.includes(workspaceId)))
        .slice(0, 100).map((launch) => ({ installationId, teamId, spokeId: launch.id, environment: 'production' })) }));
    }
    if (railway?.teamId !== teamId) {
      const item = (!id || id === 'server') && await server?.(teamId);
      return item ? [item] : [];
    }
    const [marketplace, hosting, source, serverHosting] = await Promise.all([
      !id || id === 'marketplace' ? spoke?.readMarketplace() : undefined,
      !id || id === 'railway' ? railway?.status() : undefined,
      !id || id === 'github' ? github?.status() : undefined,
      !id || id === 'server' ? server?.(teamId) : undefined,
    ]);
    const rows: Connection[] = [];
    if (hosting) rows.push(hosting);
    if (serverHosting) rows.push(serverHosting);
    if (source) rows.push(source);
    if (marketplace?.hubTeamId) rows.push({
      id: 'marketplace', integrationId: 'marketplace', teamId, label: marketplace.evidence?.reference ?? 'Platfolio marketplace',
      status: marketplace.state === 'connected' ? 'verified' : marketplace.state === 'revoked' ? 'revoked' :
        marketplace.state === 'failed' ? 'failed' : 'pending',
      allowedResources: [marketplace.hubTeamId], ...(marketplace.evidence ? { evidence: marketplace.evidence } : {}),
    });
    return rows;
  }
  return [
    bindOperatorReader(contract, context, 'listGithubComposeFiles', async (personId, { path, query }) => {
      const teamId = String(path.teamId);
      if (github?.teamId !== teamId) return { status: 404 };
      const member = await store.getTeamMember(teamId, personId);
      if (!member.ok) return { status: 404 };
      if (member.value.role !== 'owner') return { status: 403 };
      const repository = String(query.repository);
      const tag = String(query.tag);
      const limit = typeof query.limit === 'number' ? query.limit : 30;
      const cursor = scopedCursor(['github-compose-files', teamId, personId, repository.toLowerCase(), tag, limit]);
      const position = typeof query.cursor === 'string' ? cursor.decode(query.cursor) : '';
      const continuation = /^([a-f0-9]{40}(?:[a-f0-9]{24})?):(\d{1,5})$/.exec(position);
      if (position && !continuation) throw new InvalidCursor();
      const offset = continuation ? Number(continuation[2]) : 0;
      if (offset > 10000) throw new InvalidCursor();
      const result = await github.listComposeFiles({ repository, tag, limit, offset,
        ...(continuation ? { commit: continuation[1]! } : {}) });
      if (result.status !== 200) return result;
      const { items, complete, hasNext, commit } = result.body;
      return { status: 200, body: { items, complete,
        ...(hasNext ? { nextCursor: cursor.encode(commit + ':' + (offset + limit)) } : {}) } };
    }),
    bindOperatorReader(contract, context, 'listGithubRepositoryTags', async (personId, { path, query }) => {
      const teamId = String(path.teamId);
      if (!publicTags && github?.teamId !== teamId) return { status: 404 };
      const member = await store.getTeamMember(teamId, personId);
      if (!member.ok) return { status: 404 };
      if (member.value.role !== 'owner') return { status: 403 };
      const repository = String(query.repository);
      const limit = typeof query.limit === 'number' ? query.limit : 30;
      const cursor = scopedCursor(['github-tags', teamId, personId, repository.toLowerCase(), limit]);
      const page = typeof query.cursor === 'string' ? Number(cursor.decode(query.cursor)) : 1;
      if (!Number.isInteger(page) || page < 1 || page > 1000) throw new InvalidCursor();
      const publicPage = publicTags ? await listPublicPlatformTags(repository, page, limit).catch(() => undefined) : undefined;
      const result = publicTags ? (publicPage ? { status: 200 as const, body: publicPage } : { status: 404 as const })
        : await github!.listTags(repository, page, limit);
      if (result.status !== 200) return result;
      return { status: 200, body: { items: result.body.items,
        ...(result.body.hasNext ? { nextCursor: cursor.encode(String(page + 1)) } : {}) } };
    }),
    bindOperatorReader(contract, context, 'listConnections', async (personId, { path, query }) => {
      const teamId = String(path.teamId);
      const items = await visible(teamId, personId, typeof query.integrationId === 'string' ? query.integrationId : undefined);
      if (!items) return { status: 404 };
      const selected = items.filter(({ integrationId }) => !query.integrationId || query.integrationId === integrationId);
      return { status: 200, body: paginateById(selected, typeof query.limit === 'number' ? query.limit : 30,
        typeof query.cursor === 'string' ? query.cursor : undefined, [teamId, personId, query.integrationId]) };
    }),
    bindOperatorReader(contract, context, 'getConnection', async (personId, { path }) => {
      const item = (await visible(String(path.teamId), personId, String(path.connectionId)))?.find(({ id }) => id === path.connectionId);
      return item ? { status: 200, body: item } : { status: 404 };
    }),
  ];
}
