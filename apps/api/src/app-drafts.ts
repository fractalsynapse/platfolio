import { validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { appDrafts } from '@platfolio/deployments/drafts';
import type { KernelContext } from '@platfolio/kernel';
import { bindOperatorReader } from './operator-reader.ts';
import { describeProblem } from './product-problem.ts';
import { bindProtectedOperation } from './protected-operation.ts';

export function bindAppDrafts(contract: ProductContract, context: KernelContext, installationId: string, siteOrigin: string) {
  const drafts = appDrafts(context.store, siteOrigin, installationId);
  const scope = (personId: string, teamId: unknown) => ({ personId, teamId: String(teamId) });
  const draftReader = (operation: string, read: (target: ReturnType<typeof scope>, id: string) => Promise<object | undefined>,
    parameter = 'appId') =>
    bindOperatorReader(contract, context, operation, async (personId, { path }) => {
      const body = await read(scope(personId, path.teamId), String(path[parameter]));
      return body ? { status: 200, body } : { status: 404 };
    });
  const readers = [
    bindOperatorReader(contract, context, 'listApps', async (personId, { path, query }) => {
      const body = await drafts.list(scope(personId, path.teamId), {
        ...(typeof query.kind === 'string' ? { kind: query.kind } : {}),
        ...(typeof query.q === 'string' ? { q: query.q } : {}),
        ...(typeof query.limit === 'number' ? { limit: query.limit } : {}),
        ...(typeof query.cursor === 'string' ? { cursor: query.cursor } : {}),
      });
      return body ? { status: 200, body } : { status: 404 };
    }),
    draftReader('getApp', (owner, id) => drafts.read(owner, { id })),
    draftReader('resolveApp', (owner, slug) => drafts.read(owner, { slug }), 'appSlug'),
    draftReader('getAppDeploymentDefinition', drafts.inspect),
  ];

  const routes = [
    bindProtectedOperation(contract, context, 'prepareApp', ({ operator, path, body, headers }) =>
      drafts.prepare(scope(operator.person.id, path.teamId), body as components['schemas']['AppCreate'], headers.get('Idempotency-Key')!)),
    bindProtectedOperation(contract, context, 'getAppComposeSource', ({ operator, path }) =>
      drafts.source(scope(operator.person.id, path.teamId), String(path.appId))),
  ];

  return { readers, routes, readOperation: drafts.readOperation,
    async prepareTool(args: Record<string, unknown>, personId?: string) {
      if (!personId) return { status: 403, body: describeProblem(403) };
      try {
        const result = await drafts.prepare(scope(personId, args.teamId), args.input as components['schemas']['AppCreate'], String(args.requestKey));
        if (!('body' in result)) return { status: result.status, body: describeProblem(result.status, 'reason' in result ? result.reason : undefined) };
        if (validateResponse(contract.api, 'prepareApp', result.status, result.body).ok) return result;
      } catch {
        // Draft storage and failed validation use the same problem as the HTTP gateway.
      }
      return { status: 503, body: describeProblem(503) };
    },
  };
}
