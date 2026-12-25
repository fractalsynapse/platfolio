import { z } from 'zod';
import type { InstallationDeploymentProvider } from '../../../packages/contracts/src/installation-deployment.ts';
import type { InstallationTarget } from '../../../packages/contracts/src/installation-provider.ts';
import type { ExistingWorkspaceUpdateConnection } from '@platfolio/workspaces/connections';

const placement = z.strictObject({ teamId: z.string().min(1).max(128), workspaceId: z.uuid(), projectId: z.uuid(), spokeId: z.uuid() });
export const parseRailwayUpdateScope = (value: string) => placement.parse(JSON.parse(value));

export function retainedRailwayUpdateConnection(env: NodeJS.ProcessEnv, provider: InstallationDeploymentProvider | undefined): ExistingWorkspaceUpdateConnection | undefined {
  const configured = env.PLATFOLIO_RAILWAY_SPOKE_UPDATE_SCOPE;
  const token = env.PLATFOLIO_RAILWAY_SPOKE_UPDATE_TOKEN;
  if (!configured) return;
  const target = parseRailwayUpdateScope(configured);
  const bindWorkspace = provider?.id === 'railway' && provider.bindWorkspace?.bind(provider);
  if (!token || !bindWorkspace) {
    throw new Error('A retained spoke update connection requires the Railway workspace credential and installer');
  }
  const matches = (current: InstallationTarget) => current.id === target.spokeId &&
    current.projectId === target.projectId && current.workspaceId === target.workspaceId;
  const maintain: NonNullable<ReturnType<ExistingWorkspaceUpdateConnection>>['maintain'] = async (current, action, observe, beforeWrite) => {
    if (action.action !== 'update' || action.environment !== 'production' || !matches(current)) {
      throw new Error('The retained Railway connection is limited to the reviewed spoke update');
    }
    const grant = await bindWorkspace(token, target.workspaceId);
    if (!grant.maintain || grant.workspaces.length !== 1 || grant.workspaces[0]?.id !== target.workspaceId) {
      throw new Error('The existing Railway workspace connection could not be verified');
    }
    await grant.maintain(current, action, observe, beforeWrite);
  };
  return (owner, current) => owner.teamId === target.teamId && matches(current) ? { label: current.name, maintain } : undefined;
}
