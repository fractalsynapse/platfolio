import type { ProductContract } from '@platfolio/api-contract/product';
import type { sourceBuilds } from '@platfolio/deployments/builds';
import type { deploymentExecution } from '@platfolio/deployments/execution';
import { deploymentHistory } from '@platfolio/deployments/history';
import type { KernelContext } from '@platfolio/kernel';
import { bindOperatorReader } from './operator-reader.ts';

export function bindDeploymentReads(contract: ProductContract, context: KernelContext,
  executor: ReturnType<typeof deploymentExecution> | undefined, builds: ReturnType<typeof sourceBuilds> | undefined) {
  type Address = Parameters<NonNullable<typeof executor>['deployment']>[0];
  async function read(address: Address, kind?: 'build' | 'deployment') {
    const build = kind === 'deployment' ? undefined : await builds?.deployment(address);
    return build ?? (kind === 'build' ? undefined : await executor?.deployment(address));
  }
  const list = deploymentHistory(context.store, read);
  return [
    bindOperatorReader(contract, context, 'getDeployment', async (personId, { path }) => {
      const record = await read({ personId, id: String(path.deploymentId), teamId: String(path.teamId),
        appId: String(path.appId), environment: String(path.environment) });
      return record ? { status: 200, body: record.deployment } : { status: 404 };
    }),
    ...(['listDeployments', 'listEnvironmentDeployments'] as const).map((name) =>
      bindOperatorReader(contract, context, name, async (personId, { path, query }) => {
        const appId = path.appId ?? query.appId;
        const environment = path.environment ?? query.environment;
        const page = await list({ personId, teamId: String(path.teamId),
          ...(typeof appId === 'string' ? { appId } : {}), ...(typeof environment === 'string' ? { environment } : {}),
        }, { exactEnvironment: name === 'listEnvironmentDeployments', ...(typeof query.limit === 'number' ? { limit: query.limit } : {}),
          ...(typeof query.cursor === 'string' ? { cursor: query.cursor } : {}) });
        if (!page) return { status: 404 };
        const { items, nextCursor } = page;
        // The approved product contract carries only the deployment projection.
        return { status: 200, body: { items: items.map(({ deployment }) => deployment), ...(nextCursor ? { nextCursor } : {}) } };
      })),
  ];
}
