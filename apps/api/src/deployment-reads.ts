import type { ProductContract } from '@platfolio/api-contract/product';
import type { sourceBuilds } from '@platfolio/deployments/builds';
import type { deploymentExecution } from '@platfolio/deployments/execution';
import { deploymentHistory } from '@platfolio/deployments/history';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import { bindOperatorReader } from './operator-reader.ts';

export function bindDeploymentReads(contract: ProductContract, context: KernelContext, installationId: string,
  executor: ReturnType<typeof deploymentExecution> | undefined, builds: ReturnType<typeof sourceBuilds> | undefined) {
  type Address = Parameters<NonNullable<typeof executor>['deployment']>[0];
  async function read(address: Address, kind?: 'build' | 'deployment') {
    const build = kind === 'deployment' ? undefined : await builds?.deployment(address);
    const result = build ?? (kind === 'build' ? undefined : await executor?.deployment(address));
    if (result?.deployment.scope.installationId === installationId) return result;
  }
  const list = deploymentHistory(context.store, read, installationId);
  async function present({ deployment, summary }: NonNullable<Awaited<ReturnType<typeof read>>>, personId: string) {
    const { requestedBy, ...display } = summary;
    const origin = deployment.buildRun ? 'github_actions' as const : undefined;
    const profile = origin && (await context.store.readPersonProfile(requestedBy))?.profile;
    const actorName = profile && (profile.public || requestedBy === personId) && profile.displayName.trim();
    return { ...deployment, summary: { ...display, ...(origin ? { origin } : {}), ...(actorName ? { actorName } : {}) } };
  }
  return [
    bindOperatorReader(contract, context, 'getDeployment', async (personId, { path }) => {
      const record = await read({ personId, id: String(path.deploymentId), teamId: String(path.teamId),
        appId: String(path.appId), environment: String(path.environment) });
      return record ? { status: 200, body: await present(record, personId) } : { status: 404 };
    }),
    ...(['listDeployments', 'listEnvironmentDeployments'] as const).map((name) =>
      bindOperatorReader(contract, context, name, async (personId, { path, query }) => {
        const appId = path.appId ?? query.appId;
        const environment = path.environment ?? query.environment;
        const page = await list({ personId, teamId: String(path.teamId),
          ...(typeof appId === 'string' ? { appId } : {}), ...(typeof environment === 'string' ? { environment } : {}),
        }, { exactEnvironment: name === 'listEnvironmentDeployments', ...(typeof query.limit === 'number' ? { limit: query.limit } : {}),
          ...(typeof query.cursor === 'string' ? { cursor: query.cursor } : {}),
          ...(query.state ? { state: query.state as components['schemas']['DeploymentHistoryState'] } : {}) });
        if (!page) return { status: 404 };
        const { items, nextCursor } = page;
        return { status: 200, body: { items: await Promise.all(items.map((item) => present(item, personId))), ...(nextCursor ? { nextCursor } : {}) } };
      })),
  ];
}
