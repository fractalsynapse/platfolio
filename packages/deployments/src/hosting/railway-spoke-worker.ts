import { join } from 'node:path';
import type { PrivateLaunchTemplate } from '../../../contracts/src/customer-hosting-commands.ts';
import { customerLaunchRun } from './customer-launch-run.ts';
import { customerIdentityCommands } from './customer-service-binding-provider.ts';
import { customerRailwayOAuth } from './customer-railway-oauth.ts';
import { railwayStarterWorkerHosting } from './launch-starter-worker.ts';
import { railwaySharedIdentityHosting } from './launch-shared-identity.ts';
import { railwayStarterHosting } from './launch-starter-app.ts';
import { privateRailwayExecution } from './private-railway-execution.ts';
import type { customerOpenBao } from './customer-openbao.ts';
import type { customerMarketplaceConnection } from './customer-marketplace-connection.ts';

export function railwaySpokeWorker({ connection, bao, directory, team, workerKey, marketplace, sources }: {
  connection: Parameters<typeof customerRailwayOAuth>[0];
  bao: ReturnType<typeof customerOpenBao>;
  marketplace: ReturnType<typeof customerMarketplaceConnection>;
  directory: string; team: string; workerKey: string;
  sources: Parameters<typeof privateRailwayExecution>[2];
}) {
  const oauth = customerRailwayOAuth(connection, bao);
  const sourceHosting = railwayStarterHosting(oauth.credential);
  const launch = customerLaunchRun(team, join(directory, 'launch.json'), sourceHosting);
  const privateProviders = {
    'shared-identity': railwaySharedIdentityHosting(oauth.credential),
    'starter-worker': railwayStarterWorkerHosting(oauth.credential),
  } satisfies Record<PrivateLaunchTemplate, ReturnType<typeof railwayStarterWorkerHosting>>;
  const privateRuns = new Map<PrivateLaunchTemplate, ReturnType<typeof customerLaunchRun>>();
  const privateRun = (template: PrivateLaunchTemplate) => {
    const existing = privateRuns.get(template);
    if (existing) return existing;
    const initialized = customerLaunchRun(team, join(directory, template + '.json'), privateProviders[template]);
    privateRuns.set(template, initialized);
    return initialized;
  };
  const hosting = privateRailwayExecution(team, async () => {
    if (await bao.status() !== 'ready') throw new Error('Unlock the Vault before managing a project');
    return oauth.credential();
  }, sources, undefined, workerKey);
  const identityCommands = customerIdentityCommands(team, bao, marketplace, hosting);
  return { oauth, hosting, identityCommands, privateRun, launch, sourceHosting };
}
