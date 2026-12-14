import { HttpRailwayTransport, MintingRailwayCredentials } from '../../../contracts/src/railway-transport.ts';
import { RailwayInfraProvider } from '../../../contracts/src/railway-provider.ts';

const required = ['RAILWAY_TOKEN', 'RAILWAY_WORKSPACE_ID'] as const;

/** Bind the repository runner's CI credentials to the Railway adapter. */
export const railwayManagedRunner = {
  id: 'railway',
  missingCredentials(env: NodeJS.ProcessEnv) {
    return required.filter((name) => !env[name]);
  },
  bind(env: NodeJS.ProcessEnv, dispatchId: string) {
    const instance = (env.INPUT_INSTANCE_ID ?? 'dispatch').slice(0, 24).replace(/[^A-Za-z0-9_-]/g, '-');
    const credentials = new MintingRailwayCredentials({
      workspaceCredential: { kind: 'workspace', token: env.RAILWAY_TOKEN ?? '' },
      transport: new HttpRailwayTransport({ requestTimeoutMs: 25_000 }),
      tokenName: `platfolio-${instance}-${dispatchId.slice(0, 8)}`,
    });
    return {
      provider: new RailwayInfraProvider({
        credentials,
        transport: new HttpRailwayTransport({ requestTimeoutMs: 60_000 }),
        workspaceId: env.RAILWAY_WORKSPACE_ID ?? '',
        deployBudget: Number(env.PLATFOLIO_DEPLOY_BUDGET ?? '12'),
        deployTimeoutMs: Number(env.PLATFOLIO_DEPLOY_TIMEOUT_MS ?? '600000'),
        pollIntervalMs: 10_000,
      }),
      dispose: () => credentials.revokeAll(),
    };
  },
};
