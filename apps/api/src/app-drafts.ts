import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { starterReviews } from '@platfolio/deployments/starter-review';
import { appDrafts, type AppDraftInputs } from '@platfolio/deployments/drafts';
import type { KernelContext } from '@platfolio/kernel';
import { bindOperatorReader } from './operator-reader.ts';
import { bindRecordTool } from './record-tool.ts';
import { bindProtectedOperation } from './protected-operation.ts';

export function bindAppDrafts(contract: ProductContract, context: KernelContext, installationId: string, siteOrigin: string, inputs: AppDraftInputs, starters?: ReturnType<typeof starterReviews>) {
  const drafts = appDrafts(context.store, siteOrigin, installationId, inputs);
  const scope = (personId: string, teamId: unknown) => ({ personId, teamId: String(teamId) });
  const prepare = (owner: ReturnType<typeof scope>, input: components['schemas']['AppCreate'], key: string) =>
    input.source.kind === 'starter' && starters ? starters.prepare(owner, { slug: input.slug, displayName: input.displayName }, input.source, key)
      : drafts.prepare(owner, input, key);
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
      prepare(scope(operator.person.id, path.teamId), body as components['schemas']['AppCreate'], headers.get('Idempotency-Key')!)),
    bindProtectedOperation(contract, context, 'getAppComposeSource', ({ operator, path }) =>
      drafts.source(scope(operator.person.id, path.teamId), String(path.appId))),
  ];

  return { readers, routes, readOperation: drafts.readOperation, inspect: drafts.inspect,
    prepareTool: bindRecordTool(contract, 'prepareApp', (args, personId) =>
      prepare(scope(personId, args.teamId), args.input as components['schemas']['AppCreate'], String(args.requestKey))),
  };
}
