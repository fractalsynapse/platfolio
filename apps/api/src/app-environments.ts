import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { appDrafts, AppDraftScope } from '@platfolio/deployments/drafts';
import { appEnvironments } from '@platfolio/deployments/environments';
import type { appDomains } from '@platfolio/deployments/domains';
import { appConfiguration, type AppSecretWorker } from '@platfolio/deployments/configuration';
import { AppSecretEnvelopeSchema } from '../../../packages/contracts/src/customer-hosting-commands.ts';
import { deploymentReviews } from '@platfolio/deployments/reviews';
import type { DeploymentReview } from '@platfolio/deployments/reviews';
import type { AppAccessRecoveryReview } from '@platfolio/deployments/app-access-reviews';
import type { KernelContext } from '@platfolio/kernel';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { bindRecordTool } from './record-tool.ts';

export function bindDeploymentReviews(contract: ProductContract, context: KernelContext, siteOrigin: string, installationId: string,
  readConnection: Parameters<typeof deploymentReviews>[3], checkRedeploy?: Parameters<typeof deploymentReviews>[4],
  checkRetained?: Parameters<typeof deploymentReviews>[5], checkPromotion?: Parameters<typeof deploymentReviews>[6],
  checkVolumes?: Parameters<typeof deploymentReviews>[7], checkRollback?: Parameters<typeof deploymentReviews>[8],
  checkRestore?: Parameters<typeof deploymentReviews>[9], inspectRetainedLifecycle?: Parameters<typeof deploymentReviews>[10],
  reviewIntegrations?: Parameters<typeof deploymentReviews>[12], localIdentityReady?: Parameters<typeof deploymentReviews>[14]) {
  const preview = deploymentReviews(context.store, siteOrigin, installationId, readConnection, checkRedeploy, checkRetained,
    checkPromotion, checkVolumes, checkRollback, checkRestore, inspectRetainedLifecycle,
    (provider) => context.infra.forProvider(provider), reviewIntegrations, context.deploymentDependencies, localIdentityReady);
  const operation = 'planEnvironmentChange';
  const address = (personId: string, path: Record<string, unknown>) => ({
    personId, teamId: String(path.teamId), appId: String(path.appId), environment: String(path.environment),
  });
  return {
    route: bindProtectedOperation(contract, context, operation, ({ operator, path, body, headers }) => {
      const input = body as components['schemas']['LifecyclePlanInput'];
      if ((input.firstAdministrator || input.approveWorkspaceRequests?.length) && operator.claims.clientId !== 'platfolio-web') {
        return Promise.resolve({ status: 403 });
      }
      return preview(address(operator.person.id, path), input, headers.get('Idempotency-Key')!);
    }),
    invitation: bindOperatorReader(contract, context, 'getAppReviewRecipient', async (personId, { path }, operator) => {
      if (operator?.claims.clientId !== 'platfolio-web') return { status: 403 };
      const stored = await context.store.readWorkspaceReview(String(path.planId), personId);
      const review = stored?.document as DeploymentReview | AppAccessRecoveryReview | undefined;
      if (!stored || !review?.plan || review.plan.scope.installationId !== installationId ||
          review.plan.scope.teamId !== stored.teamId) return { status: 404 };
      const recipient = review.kind === 'app-access-recovery' ? review.address :
        review.kind === 'deployment' && review.plan.action === 'deploy' && review.plan.firstAdministratorRequested ? review.firstAdministrator : undefined;
      const member = await context.store.getTeamMember(stored.teamId, personId);
      return member.ok && member.value.role === 'owner' && recipient ? { status: 200, body: { address: recipient } } : { status: 404 };
    }),
    tool: bindRecordTool(contract, operation, (args, personId) => {
      const input = args.input as components['schemas']['LifecyclePlanInput'];
      if (input.renewDependencyId) return Promise.resolve({ status: 422, reason: 'Review this credential renewal in the browser.' });
      if (input.firstAdministrator || input.approveWorkspaceRequests?.length) {
        return Promise.resolve({ status: 422, reason: 'Review the invitation and workspace service approval in the browser.' });
      }
      return preview(address(personId, args), input, String(args.requestKey));
    }, 'preview'),
  };
}

export function bindAppEnvironments(contract: ProductContract, context: KernelContext,
  inspect: ReturnType<typeof appDrafts>['inspect'],
  hostingConnected: (scope: AppDraftScope, id: string) => Promise<boolean>, checkVolumes?: Parameters<typeof appEnvironments>[3],
  listVolumes?: Parameters<typeof appEnvironments>[4], secretWorker?: AppSecretWorker,
  domains?: Pick<ReturnType<typeof appDomains>, 'activeWebAddress' | 'activeServiceAddress'>) {
  const environments = appEnvironments(context.store, inspect, hostingConnected, checkVolumes, listVolumes,
    domains?.activeWebAddress, domains?.activeServiceAddress, context.deploymentDependencies);
  const configuration = appConfiguration(context.store, secretWorker);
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
      bindOperatorReader(contract, context, 'getConfiguration', (personId, { path }) =>
        configuration.read(target(personId, path))),
    ],
    routes: [
      bindProtectedOperation(contract, context, 'setOpenAppDestination', ({ operator, path, body, headers }) =>
        environments.setOpenAppDestination(target(operator.person.id, path),
          body as components['schemas']['OpenAppDestinationWrite'], headers.get('Idempotency-Key')!)),
      bindProtectedOperation(contract, context, 'createEnvironment', ({ operator, path, body, headers }) =>
        environments.create(app(operator.person.id, path), body as components['schemas']['EnvironmentCreate'], headers.get('Idempotency-Key')!)),
      bindProtectedOperation(contract, context, 'setHostingMappings', ({ operator, path, body, headers }) =>
        environments.saveMappings(target(operator.person.id, path), body as components['schemas']['HostingMappings'],
          headers.get('Idempotency-Key')!, headers.get('If-Match')!)),
      bindProtectedOperation(contract, context, 'setConfiguration', ({ operator, path, body, headers }) =>
        configuration.save(target(operator.person.id, path), body as components['schemas']['ConfigWrite'],
          headers.get('If-Match')!, headers.get('Idempotency-Key')!)),
      bindProtectedOperation(contract, context, 'placeSecret', async ({ operator, path, body, headers }) => {
        const envelope = AppSecretEnvelopeSchema.safeParse((body as components['schemas']['SecretWrite']).value);
        if (!envelope.success) return { status: 422, reason: 'Open Configuration and encrypt the secret for this workspace worker.' };
        return configuration.placeSecret(target(operator.person.id, path), String(path.name), envelope.data,
          headers.get('Idempotency-Key')!);
      }),
    ],
    openAppTool: bindRecordTool(contract, 'setOpenAppDestination', (args, personId) =>
      environments.setOpenAppDestination(target(personId, args), args.input as components['schemas']['OpenAppDestinationWrite'],
        String(args.requestKey))),
    saveTool: bindRecordTool(contract, 'setHostingMappings', (args, personId) =>
      environments.saveMappings(target(personId, args), args.input as components['schemas']['HostingMappings'],
        String(args.requestKey), String(args.revision))),
  };
}
