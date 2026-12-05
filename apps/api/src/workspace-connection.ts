import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { hubInstallationProvider, installationAuthorizationCallback, type BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { workspaceConnections } from '@platfolio/workspaces/connections';
import { productProblem } from './product-problem.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { declaredParameters, operationPath, validateParameters } from './public-operations.ts';

type ConnectionCreate = components['schemas']['ConnectionCreate'];

export function bindWorkspaceConnections(contract: ProductContract, context: KernelContext, config: BootConfig,
  siteOrigin: string, request: typeof fetch) {
  if (config.role !== 'hub') return;
  const installer = hubInstallationProvider(config, request);
  const connections = installer && workspaceConnections(installer.provider);
  const canRead = async ({ teamId, personId }: { teamId: string; personId: string }) => context.store.getTeamMember(teamId, personId);

  const begin = bindProtectedOperation(contract, context, 'beginConnection', async ({ operator, path, body, headers }) => {
    const owner = { personId: operator.person.id, teamId: String(path.teamId) };
    const member = await canRead(owner);
    if (!member.ok) return { status: 404 };
    if (member.value.role !== 'owner') return { status: 403 };
    const input = body as ConnectionCreate;
    if (input.integrationId !== 'railway') return { status: 422, reason: 'Choose Railway as the workspace provider' };
    if (!connections) return { status: 503, reason: 'Railway is not configured for this hub' };
    let destination: string;
    let resource = input.resource;
    if (input.continuation === 'new-spoke') {
      const team = await context.store.getTeam(owner.teamId);
      if (!team.ok) return { status: 404 };
      destination = `/dashboard/teams/${encodeURIComponent(team.value.name)}/spokes/new`;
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
    } else return { status: 422, reason: 'Start Railway authorization from a saved launch action' };
    return connections.begin(owner, { key: headers.get('Idempotency-Key')!, label: input.label,
      path: destination, ...(resource ? { resource } : {}) });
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
    return connections.begin(owner, { key: headers.get('Idempotency-Key')!, label: connection.label ?? 'Railway',
      resource: workspace, path: destination });
  });

  const operation = contract.operations.get('completeIntegration')!;
  const callbackPath = operationPath(contract.base, operation);
  const parameters = declaredParameters(contract.api, operation);
  const callback = async (input: Request, integrationId: string) => {
    if (!connections || integrationId !== 'railway') return productProblem(404);
    const query = new URL(input.url).searchParams;
    const keys = ['state', 'code', 'error', 'iss'];
    if (keys.some((key) => query.getAll(key).length > 1) || (query.get('iss')?.length ?? 0) > 1024) return productProblem(400);
    const checked = validateParameters(contract.api, parameters, { path: { integrationId }, query: Object.fromEntries(query) });
    if (!checked.valid) return productProblem(400);
    const destination = await connections.complete({ state: String(checked.input.query.state),
      code: String(checked.input.query.code ?? ''), error: String(checked.input.query.error ?? ''), issuer: query.get('iss') ?? '',
    }, async (owner) => {
      const member = await canRead(owner);
      return member.ok && member.value.role === 'owner';
    });
    if (!destination) return productProblem(404);
    return new Response(null, { status: 303, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
      Location: new URL(destination, siteOrigin).href } });
  };

  return { begin, reauthorize, callbackPath, callbackAlias: installationAuthorizationCallback, callback, connections,
    close() { connections?.retire(); } };
}
