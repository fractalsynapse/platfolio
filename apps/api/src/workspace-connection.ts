import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { installationAuthorizationCallback, type BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import type { InstallationTarget } from '../../../packages/contracts/src/installation-provider.ts';
import { railwayProjectConnectionId, workspaceConnections } from '@platfolio/workspaces/connections';
import { bindProtectedOperation } from './protected-operation.ts';
import { integrationCallback } from './integration-callback.ts';
import { isManagedWorkspaceUpdate } from './managed-workspace-updates.ts';
import { beginWorkspaceMarketplaceConnection } from './workspace-marketplace-connection.ts';
import { authorizeInstallation } from '../../control-plane/src/scoped-installation-authorization.ts';
import { retainedRailwayUpdateConnection } from './railway-workspace-update.ts';

type ConnectionCreate = components['schemas']['ConnectionCreate'];

export function bindWorkspaceConnections(contract: ProductContract, context: KernelContext, config: BootConfig,
  siteOrigin: string, env: NodeJS.ProcessEnv = process.env) {
  const providerId = config.installationProvider?.provider.id ?? 'railway';
  const provider = context.infra.installation(providerId);
  const installer = provider?.workspace;
  const connections = installer && workspaceConnections(installer, Date.now, retainedRailwayUpdateConnection(env, provider));
  const canRead = async ({ teamId, personId }: { teamId: string; personId: string }) => context.store.getTeamMember(teamId, personId);
  async function railwayProject(owner: { teamId: string; personId: string }, spokeId: string): Promise<InstallationTarget | undefined> {
    const row = (await context.store.readTeamSpokeJournals(owner.teamId, owner.personId))?.find(({ id }) => id === spokeId);
    if (!row?.projectId || row.provider !== 'railway' || row.removedAt || !row.packageReleaseId ||
        !row.environments.some(({ name }) => name === 'production')) return;
    return { id: row.id, projectId: row.projectId, workspaceId: row.workspaceId, name: row.name, requested: ['production'] };
  }

  const begin = bindProtectedOperation(contract, context, 'beginConnection', async ({ operator, path, body, headers }) => {
    const owner = { personId: operator.person.id, teamId: String(path.teamId) };
    const member = await canRead(owner);
    if (!member.ok) return { status: 404 };
    if (member.value.role !== 'owner') return { status: 403 };
    const input = body as ConnectionCreate;
    if (input.integrationId === 'marketplace') {
      if (!config.marketplaceEnabled || !config.hubBootstrapKey) return { status: 503, reason: 'Marketplace enrollment is unavailable.' };
      return beginWorkspaceMarketplaceConnection(context, owner, input, headers.get('Idempotency-Key')!);
    }
    if (input.integrationId !== 'railway') return { status: 422, reason: 'Choose Railway as the workspace provider' };
    if (!connections) return { status: 503, reason: 'Railway is not configured for this hub' };
    let destination: string;
    let resource = input.resource;
    let project: InstallationTarget | undefined;
    let resumeDomains = false;
    let resumeManagedUpdate = false;
    if (input.continuation === 'new-spoke') {
      const team = await context.store.getTeam(owner.teamId);
      if (!team.ok) return { status: 404 };
      destination = `/dashboard/teams/${encodeURIComponent(team.value.name)}/spokes/new`;
    } else if (input.continuation.startsWith('removal-review-')) {
      const id = input.continuation.slice('removal-review-'.length);
      const saved = await context.store.readWorkspaceReview(id, owner.personId);
      const review = saved?.document as { kind?: string; target?: { workspaceId: string } } | undefined;
      if (saved?.teamId !== owner.teamId || review?.kind !== 'workspace-removal' || !review.target?.workspaceId || saved.operation) {
        return { status: 404 };
      }
      resource = review.target.workspaceId;
      destination = '/dashboard/changes/' + encodeURIComponent(id);
    } else if (input.continuation.startsWith('managed-update-')) {
      const match = /^managed-update-(changes|operations)-([a-f0-9-]{36})$/.exec(input.continuation);
      const saved = match && await context.store.readWorkspaceReview(match[2]!, owner.personId);
      if (!match || !saved || saved.teamId !== owner.teamId || !isManagedWorkspaceUpdate(saved.document) ||
          (match[1] === 'operations' && !saved.managedUpdateSubmission)) return { status: 404 };
      const row = await context.store.managedUpdateJournal(saved.document.target.id);
      if (!row || row.teamId !== owner.teamId || row.personId !== owner.personId ||
          row.workspaceId !== saved.document.target.workspaceId || row.projectId !== saved.document.target.projectId) return { status: 404 };
      project = await railwayProject(owner, row.id);
      if (!project) return { status: 404 };
      destination = '/dashboard/' + match[1] + '/' + saved.id;
      resumeManagedUpdate = true;
    } else if (input.continuation.startsWith('resume-')) {
      const id = input.continuation.slice('resume-'.length);
      const saved = await context.store.readWorkspaceReview(id, owner.personId);
      const row = saved?.operation;
      if (!row?.packageReleaseId || row.removedAt || saved?.teamId !== owner.teamId) return { status: 404 };
      const review = saved.document as { intent?: { action?: string } };
      if (review.intent?.action === 'update') {
        project = await railwayProject(owner, row.id);
        if (!project || project.projectId !== row.projectId || project.workspaceId !== row.workspaceId) return { status: 404 };
      } else resource = row.workspaceId;
      destination = '/dashboard/operations/' + encodeURIComponent(id);
    } else if (input.continuation.startsWith('workspace-update-')) {
      const id = input.continuation.slice('workspace-update-'.length);
      project = await railwayProject(owner, id);
      const team = await context.store.getTeam(owner.teamId);
      if (!project || !team.ok) return { status: 404 };
      destination = `/dashboard/teams/${encodeURIComponent(team.value.name)}/spokes/${encodeURIComponent(id)}`;
    } else if (input.continuation.startsWith('workspace-') || input.continuation.startsWith('domains-')) {
      const domains = input.continuation.startsWith('domains-');
      const id = input.continuation.slice(domains ? 'domains-'.length : 'workspace-'.length);
      const row = (await context.store.readTeamSpokeJournals(owner.teamId, owner.personId))?.find((item) => item.id === id);
      const team = await context.store.getTeam(owner.teamId);
      if (!row?.projectId || !team.ok) return { status: 404 };
      resource = row.workspaceId;
      destination = `/dashboard/teams/${encodeURIComponent(team.value.name)}/spokes/${encodeURIComponent(id)}${domains ? '/domains' : ''}`;
      resumeDomains = domains;
    } else return { status: 422, reason: 'Start Railway authorization from a saved launch action' };
    const authorization = installer && await authorizeInstallation(installer, owner.teamId, project);
    if (!authorization) return { status: 503, reason: project
      ? 'Enable a Railway release that supports project reconnect for this team.' : 'Enable Railway for this team before connecting a workspace.' };
    return connections.begin(owner, { key: headers.get('Idempotency-Key')!, label: input.label,
      path: destination, ...(project ? { project } : resource ? { resource } : {}),
      ...(resumeDomains ? { resumeDomains } : {}), ...(resumeManagedUpdate ? { resumeManagedUpdate } : {}) }, authorization);
  });

  const reauthorize = bindProtectedOperation(contract, context, 'reauthorizeConnection', async ({ operator, path, body, headers }) => {
    const owner = { personId: operator.person.id, teamId: String(path.teamId) };
    const member = await canRead(owner);
    if (!member.ok) return { status: 404 };
    if (member.value.role !== 'owner') return { status: 403 };
    const connection = connections?.list(owner).find(({ id }) => id === path.connectionId);
    if (!connection || !connections) return { status: 404 };
    const workspace = connection.allowedResources?.[0];
    const continuation = (body as components['schemas']['FlowStart']).continuation;
    if (!workspace || continuation !== 'connection-detail') return { status: 422, reason: 'Start again from the selected connection.' };
    const team = await context.store.getTeam(owner.teamId);
    if (!team.ok) return { status: 404 };
    const destination = '/dashboard/teams/' + encodeURIComponent(team.value.name) + '/connections/' + encodeURIComponent(connection.id);
    const project = connection.railwayProject && await railwayProject(owner, connection.railwayProject.spokeId);
    if (connection.railwayProject && (!project || railwayProjectConnectionId(owner, project) !== connection.id)) return { status: 404 };
    const authorization = installer && await authorizeInstallation(installer, owner.teamId, project);
    if (!authorization) return { status: 503, reason: project
      ? 'Enable a Railway release that supports project reconnect for this team.' : 'Enable Railway for this team before connecting a workspace.' };
    return connections.begin(owner, { key: headers.get('Idempotency-Key')!, label: connection.label ?? 'Railway',
      ...(project ? { project } : { resource: workspace }), path: destination }, authorization);
  });

  const callback = integrationCallback(contract, siteOrigin, 'railway', async (input) =>
    connections?.complete(input, async (owner, target) => {
      const member = await canRead(owner);
      if (!member.ok || member.value.role !== 'owner') return false;
      if (!target) return true;
      const current = await railwayProject(owner, target.id);
      return current?.projectId === target.projectId && current.workspaceId === target.workspaceId && current.name === target.name;
    }));

  return { begin, reauthorize, ...callback, callbackAlias: installationAuthorizationCallback, connections,
    close() { connections?.retire(); } };
}
