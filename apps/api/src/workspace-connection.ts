import { paginateById } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { hubInstallationProvider, installationAuthorizationCallback, type BootConfig } from '@platfolio/control-plane';
import type { KernelContext } from '@platfolio/kernel';
import { workspaceConnections } from '@platfolio/workspaces/connections';
import { bindOperatorReader } from './operator-reader.ts';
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
  const reader = bindOperatorReader(contract, context, 'listConnections', async (personId, { path, query }) => {
    const owner = { personId, teamId: String(path.teamId) };
    if (!(await canRead(owner)).ok) return { status: 404 };
    const items = (connections?.list(owner) ?? []).filter(({ integrationId }) => !query.integrationId || query.integrationId === integrationId);
    return { status: 200, body: paginateById(items, typeof query.limit === 'number' ? query.limit : 30,
      typeof query.cursor === 'string' ? query.cursor : undefined, [owner, query.integrationId]) };
  });

  const begin = bindProtectedOperation(contract, context, 'beginConnection', async ({ operator, path, body, headers }) => {
    const owner = { personId: operator.person.id, teamId: String(path.teamId) };
    const member = await canRead(owner);
    if (!member.ok) return { status: 404 };
    if (member.value.role !== 'owner') return { status: 403 };
    const input = body as ConnectionCreate;
    if (input.integrationId !== 'railway' || input.continuation !== 'new-spoke') {
      return { status: 422, reason: 'Choose Railway from the private workspace launch form' };
    }
    if (!connections) return { status: 503, reason: 'Railway is not configured for this hub' };
    const team = await context.store.getTeam(owner.teamId);
    if (!team.ok) return { status: 404 };
    return connections.begin(owner, { key: headers.get('Idempotency-Key')!, label: input.label,
      path: `/dashboard/teams/${encodeURIComponent(team.value.name)}/spokes/new`, ...(input.resource ? { resource: input.resource } : {}) });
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

  return { reader, begin, callbackPath, callbackAlias: installationAuthorizationCallback, callback, connections,
    close() { connections?.retire(); } };
}
