import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { appDrafts, AppDraftScope } from '@platfolio/deployments/drafts';
import { appEnvironments } from '@platfolio/deployments/environments';
import type { KernelContext } from '@platfolio/kernel';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { bindRecordTool } from './record-tool.ts';

export function bindAppEnvironments(contract: ProductContract, context: KernelContext,
  inspect: ReturnType<typeof appDrafts>['inspect'], siteOrigin: string,
  hostingConnected: (scope: AppDraftScope, id: string) => Promise<boolean>) {
  const environments = appEnvironments(context.store, inspect, hostingConnected, siteOrigin);
  const app = (personId: string, path: Record<string, unknown>) =>
    ({ personId, teamId: String(path.teamId), appId: String(path.appId) });
  const target = (personId: string, path: Record<string, unknown>) =>
    ({ ...app(personId, path), environment: String(path.environment) });
  return {
    readers: [
      bindOperatorReader(contract, context, 'listEnvironments', async (personId, { path, query }) => {
        const body = await environments.list(app(personId, path), {
          ...(typeof query.limit === 'number' ? { limit: query.limit } : {}),
          ...(typeof query.cursor === 'string' ? { cursor: query.cursor } : {}),
        });
        return body ? { status: 200, body } : { status: 404 };
      }),
      bindOperatorReader(contract, context, 'getEnvironment', async (personId, { path }) => {
        const body = await environments.read(target(personId, path));
        return body ? { status: 200, body } : { status: 404 };
      }),
      bindOperatorReader(contract, context, 'getHostingMappings', (personId, { path }) =>
        environments.readMappings(target(personId, path))),
    ],
    routes: [
      bindProtectedOperation(contract, context, 'createEnvironment', ({ operator, path, body, headers }) =>
        environments.create(app(operator.person.id, path), body as components['schemas']['EnvironmentCreate'], headers.get('Idempotency-Key')!)),
      bindProtectedOperation(contract, context, 'setHostingMappings', ({ operator, path, body, headers }) =>
        environments.saveMappings(target(operator.person.id, path), body as components['schemas']['HostingMappings'],
          headers.get('Idempotency-Key')!, headers.get('If-Match')!)),
    ],
    saveTool: bindRecordTool(contract, 'setHostingMappings', (args, personId) =>
      environments.saveMappings(target(personId, args), args.input as components['schemas']['HostingMappings'],
        String(args.requestKey), String(args.revision))),
  };
}
