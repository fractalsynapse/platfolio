import { namedRailwayHostnames } from '../../../packages/contracts/src/railway-hostname.ts';
import { ApplyResultSchema, CONTRACT_VERSION, KEEP_DATA_FEATURE, PINNED_RELEASE_REDEPLOY_FEATURE, CustomerHostingCommandSchema, DeleteResultSchema, HostingProjectNotFound, RAILWAY_AUTHORIZATION_CALLBACK,
  PrivateLaunchTemplateSchema, RedeployResultSchema, StateSnapshotSchema, planIssues, type CustomerHostingCommand, type HostingTarget } from '@platfolio/contracts';
import type { HostingPlugin } from '@platfolio/kernel';
import { managedIdentityCommand } from '@platfolio/deployments/hosting/managed-identity-command';
import { managedDatabaseIssues, type InfraPlan } from '../../../packages/contracts/src/infra.ts';
import { IdentityClientPlacementSchema, IdentityClientRequestSchema, type IdentityClientRequest } from '../../../packages/contracts/src/shared-identity-execution.ts';
import { objectStorageBindingHeader, providerBindingHeader, registryBindingHeader, scopedProviderCommand,
  type ProviderCommand } from '../../../packages/contracts/src/scoped-provider-command.ts';

export const privateOperationTimeoutMs = 720_000;

export interface CustomerLaunchConfig {
  teamId: string;
  workerUrl: string;
  workerKey: string;
  siteOrigin: string;
  ownerSubject?: string;
}

type WorkerResult = { ok: true; body: unknown; status?: never; detail?: never } |
  { ok: false; status: number | undefined; detail?: unknown; body?: never };
type ProviderRoute = (command: ProviderCommand, send: (handle: string, registry?: string, objectStorage?: string) => Promise<WorkerResult>,
  platformId?: string) => Promise<WorkerResult>;
const providerRoutes = new WeakMap<CustomerLaunchConfig, ProviderRoute>();

export function bindCustomerProviderRoute(config: CustomerLaunchConfig, route: ProviderRoute) {
  providerRoutes.set(config, route);
  return () => { if (providerRoutes.get(config) === route) providerRoutes.delete(config); };
}

export function customerLaunchConfig(env: NodeJS.ProcessEnv, origins: readonly string[]): CustomerLaunchConfig | undefined {
  const workerUrl = env.PLATFOLIO_LAUNCH_WORKER_URL;
  const workerKey = env.PLATFOLIO_LAUNCH_WORKER_KEY;
  const teamId = env.PLATFOLIO_LAUNCH_TEAM;
  const ownerSubject = env.PLATFOLIO_INSTALL_OWNER_SUBJECT;
  if (!workerUrl && !workerKey && !teamId && !ownerSubject) return;
  if (ownerSubject && (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(ownerSubject) || teamId !== 'team-' + ownerSubject)) {
    throw new Error('The installation team must match the bootstrapped owner subject');
  }
  if (!workerUrl || !workerKey || workerKey.length < 32 || !teamId || origins.length !== 1) {
    throw new Error('The launcher requires a customer worker, team and exactly one site origin');
  }
  const worker = new URL(workerUrl);
  if (!['http:', 'https:'].includes(worker.protocol) ||
      !/^[a-z0-9-]+\.railway\.internal$|^127\.0\.0\.1$/.test(worker.hostname) ||
      worker.username || worker.password || worker.pathname !== '/' || worker.search || worker.hash) {
    throw new Error('The customer worker must be on the installation private network');
  }
  return { workerUrl: worker.origin, workerKey, teamId, siteOrigin: origins[0]!, ...(ownerSubject ? { ownerSubject } : {}) };
}

export function customerLaunch(config: CustomerLaunchConfig, request: typeof fetch) {
  return {
    teamId: config.teamId,
    callbackPath: RAILWAY_AUTHORIZATION_CALLBACK,
    returnTo: new URL('/dashboard/launch', config.siteOrigin).href,
    async identity(input: IdentityClientRequest) {
      const command = IdentityClientRequestSchema.parse(input);
      if (command.target.teamId !== config.teamId) return { status: 404 };
      try {
        const send = async (handle?: string): Promise<WorkerResult> => {
          const response = await request(config.workerUrl + '/identity', {
            method: 'POST', redirect: 'error', signal: AbortSignal.timeout(command.action === 'status' ? 120_000 : privateOperationTimeoutMs),
            headers: { authorization: 'Bearer ' + config.workerKey, 'content-type': 'application/json',
              ...(handle ? { [providerBindingHeader]: handle } : {}) },
            body: JSON.stringify(command),
          });
          return response.ok ? { ok: true, body: await response.json() } : { ok: false, status: response.status };
        };
        const route = providerRoutes.get(config);
        const response = route ? await route({ action: 'hosting-identity', body: command }, send) : await send();
        return response.ok ? { status: 200, placement: IdentityClientPlacementSchema.parse(response.body) }
          : { status: response.status ?? 503 };
      } catch { return { status: 503 }; }
    },
    async call(action: CustomerHostingCommand['action'] | 'service-identity-provisioning', body?: object, platformId?: string): Promise<WorkerResult> {
      const schema = action === 'service-identity-provisioning' ? managedIdentityCommand : CustomerHostingCommandSchema;
      const command = schema.safeParse({ action, ...(body === undefined ? {} : { body }) });
      if (!command.success) return { ok: false as const, status: 400 };
      const data = command.data;
      const providerRoute = providerRoutes.get(config);
      if (data.action !== 'service-identity-provisioning' && providerRoute && scopedProviderCommand(data)) return providerRoute(data, send, platformId);
      return send();

      async function send(binding?: string, registry?: string, objectStorage?: string): Promise<WorkerResult> {
        try {
          const recovery = data.action === 'hosting-recovery-inventory';
          const verifyRecoveryImages = data.action === 'hosting-recovery-inventory' && data.body.verifyImages;
          const retainedLifecycle = action === 'hosting-retained-lifecycle' || action === 'hosting-environment-removal';
          const response = await request(config.workerUrl + '/launch', {
            method: 'POST', redirect: 'error', signal: AbortSignal.timeout(action === 'hosting-app-provider' || action === 'hosting-apply' || action === 'hosting-rollback-images' || action === 'hosting-redeploy-reviewed' || action === 'hosting-staging-release' || action === 'hosting-promote-release' || action === 'hosting-promote-build' || action === 'hosting-recovery-apply' ? privateOperationTimeoutMs
              : verifyRecoveryImages || retainedLifecycle || action === 'service-binding-consumer' || action === 'service-binding-successor' || action === 'marketplace-submit-release' ? privateOperationTimeoutMs
              : action === 'service-binding-provider' || action === 'service-identity-provider' ? 45_000
              : action === 'service-identity-provisioning' ? 90_000
              : action === 'hosting-app-backups' ? 120_000
              : action === 'hosting-secret-presence' ? 3500
              : action === 'registry-verify-build' || action === 'registry-fleet-verify' || action === 'registry-upstream-attach' || action === 'registry-collect-source-image' ? 150_000
              : action === 'registry-check-public-image' ? 40_000
              : action === 'github-starter-inspect' || action === 'github-starter-publish' ? 180_000
              : action.startsWith('github-') ? 35_000
              : action === 'railway-workspace-token' || action.startsWith('railway-token-review-') ? 35_000
              : recovery || ['initialize', 'unlock', 'vault-recovery', 'callback', 'hosting-remove', 'marketplace-verify-install', 'marketplace-verify-receipt'].includes(action) ? 120_000 : 15000),
            headers: { authorization: 'Bearer ' + config.workerKey, 'content-type': 'application/json',
              ...(binding ? { [providerBindingHeader]: binding } : {}), ...(registry ? { [registryBindingHeader]: registry } : {}),
              ...(objectStorage ? { [objectStorageBindingHeader]: objectStorage } : {}) },
            body: JSON.stringify(data),
          });
          if (!response.ok) {
            const releaseRequest = action === 'hosting-rollback-images' || action === 'hosting-promote-release' || action === 'hosting-promote-build' || action === 'hosting-staging-release' || action === 'hosting-recovery-apply';
            const detail: unknown = action === 'hosting-app-provider' ? await response.json().catch(() => undefined) : (releaseRequest || recovery || retainedLifecycle || action === 'hosting-app-backups' || action === 'marketplace-verify-install') && response.status === 409
              ? await response.json().catch(() => undefined) : undefined;
            return { ok: false as const, status: response.status, detail };
          }
          const body = response.status === 204 ? undefined : await response.json() as unknown;
          return { ok: true as const, body };
        } catch { return { ok: false as const, status: undefined }; }
      }
    },
  };
}


/** RPC adapter for the customer execution worker. The installation owns the provider grant. */
export function privateHostingPlugin(launch: ReturnType<typeof customerLaunch>,
  loadArtifacts?: (instance: HostingTarget, environment?: string) => Promise<HostingTarget['artifact']>): HostingPlugin {
  const managedDatabases = ['postgres'];
  const validatePlan = (plan: InfraPlan) => {
    const issues = planIssues(plan);
    return issues.length ? issues : managedDatabaseIssues(plan, managedDatabases);
  };
  const info = () => ({
    provider: 'railway', contract: CONTRACT_VERSION,
    operations: ['describe', 'validatePlan', 'applyPlan', 'readState', 'deleteInstance', 'redeploy'] as const,
    features: [KEEP_DATA_FEATURE, 'volumes', PINNED_RELEASE_REDEPLOY_FEATURE, ...managedDatabases.map((kind) => 'managed-' + kind)],
  });
  const refuse = async (): Promise<never> => { throw new Error('Hosting operations require a bound instance'); };
  async function call(action: CustomerHostingCommand['action'], body: object) {
    const outcome = await launch.call(action, body);
    if (!outcome.ok) {
      if (action === 'hosting-apply') console.warn('Private hosting apply worker response:', outcome.status ?? 'unreachable');
      throw new Error('The private hosting worker could not complete the operation');
    }
    return outcome.body;
  }
  return {
    describe: () => ({ ...info(), operations: [...info().operations] }),
    validatePlan, nameGeneratedDomains: namedRailwayHostnames,
    applyPlan: refuse, readState: refuse, deleteInstance: refuse, redeploy: refuse,
    bindInstance(instance) {
      if (instance.teamId !== launch.teamId || instance.provider !== 'railway') return undefined;
      const target: HostingTarget = { id: instance.id, teamId: instance.teamId, name: instance.name, provider: instance.provider };
      async function releaseTarget(environment?: string) {
        const artifact = await loadArtifacts?.(target, environment);
        return artifact ? { ...target, artifact } : target;
      }
      return {
        describe: () => ({ ...info(), operations: [...info().operations] }),
        validatePlan,
        applyPlan: async (plan) => ApplyResultSchema.parse(await call('hosting-apply', { target: await releaseTarget(), plan })),
        readState: async (id) => {
          if (target.id !== id) throw new Error('Hosting instance did not match the bound target');
          const observation = await call('hosting-observe', target);
          if (observation === undefined) throw new HostingProjectNotFound(id);
          return StateSnapshotSchema.parse(observation);
        },
        deleteInstance: async (id, options = { data: 'wipe' }) => {
          if (target.id !== id) throw new Error('Hosting instance did not match the bound target');
          return DeleteResultSchema.parse(await call('hosting-remove', { target, options }));
        },
        redeploy: async ({ instanceId, expectedDeployment, ...input }) => {
          if (target.id !== instanceId) throw new Error('Hosting instance did not match the bound target');
          if (expectedDeployment) {
            if (input.environment !== 'staging' || input.service) throw new Error('The pinned release has one staging target');
            const template = PrivateLaunchTemplateSchema.safeParse(target.name);
            const outcome = template.success
              ? await launch.call('template-redeploy', { template: template.data, ...expectedDeployment })
              : target.name === 'starter-web' ? await launch.call('redeploy', expectedDeployment) : undefined;
            if (!outcome || !outcome.ok && outcome.status !== 409) throw new Error('The private worker could not request redeployment');
            return { instanceId, environment: input.environment, services: [], budgetSkipped: [], verified: false,
              refused: outcome.ok ? [] : [{ service: target.name, code: 'operation-conflict', reason: 'Finish the current setup or refresh the app before trying again.' }] };
          }
          return RedeployResultSchema.parse(await call('hosting-redeploy', { target: await releaseTarget(input.environment), ...input }));
        },
      };
    },
  };
}
