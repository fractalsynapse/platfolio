import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { installationAuthorizationCallback, type BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { workspaceConnections } from '@platfolio/workspaces/connections';
import { bindProtectedOperation } from './protected-operation.ts';
import { integrationCallback } from './integration-callback.ts';
import { isManagedWorkspaceUpdate } from './managed-workspace-updates.ts';
import { beginWorkspaceMarketplaceConnection } from './workspace-marketplace-connection.ts';
import { authorizeInstallation } from '../../control-plane/src/scoped-installation-authorization.ts';

type ConnectionCreate = components['schemas']['ConnectionCreate'];

export function bindWorkspaceConnections(contract: ProductContract, context: KernelContext, config: BootConfig,
  siteOrigin: string) {
  const providerId = config.installationProvider?.provider.id ?? 'railway';
  const installer = context.infra.installation(providerId)?.workspace;
  const connections = installer && workspaceConnections(installer);
  const canRead = async ({ teamId, personId }: { teamId: string; personId: string }) => context.store.getTeamMember(teamId, personId);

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
      resource = row.workspaceId;
      destination = '/dashboard/' + match[1] + '/' + saved.id;
      resumeManagedUpdate = true;
    } else if (input.continuation.startsWith('resume-')) {
      const id = input.continuation.slice('resume-'.length);
      const saved = await context.store.readWorkspaceReview(id, owner.personId);
      const row = saved?.operation;
      if (!row?.packageReleaseId || row.removedAt || saved?.teamId !== owner.teamId) return { status: 404 };
      resource = row.workspaceId;
      destination = '/dashboard/operations/' + encodeURIComponent(id);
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
    const authorization = installer && await authorizeInstallation(installer, owner.teamId);
    if (!authorization) return { status: 503, reason: 'Enable Railway for this team before connecting a workspace.' };
    return connections.begin(owner, { key: headers.get('Idempotency-Key')!, label: input.label,
      path: destination, ...(resource ? { resource } : {}), ...(resumeDomains ? { resumeDomains } : {}), ...(resumeManagedUpdate ? { resumeManagedUpdate } : {}) }, authorization);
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
    const authorization = installer && await authorizeInstallation(installer, owner.teamId);
    if (!authorization) return { status: 503, reason: 'Enable Railway for this team before connecting a workspace.' };
    return connections.begin(owner, { key: headers.get('Idempotency-Key')!, label: connection.label ?? 'Railway',
      resource: workspace, path: destination }, authorization);
  });

  const callback = integrationCallback(contract, siteOrigin, 'railway', async (input) =>
    connections?.complete(input, async (owner) => {
      const member = await canRead(owner);
      return member.ok && member.value.role === 'owner';
    }));

  return { begin, reauthorize, ...callback, callbackAlias: installationAuthorizationCallback, connections,
    close() { connections?.retire(); } };
}
