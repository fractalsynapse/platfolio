import { ServiceBindingCredentialSchema, type ServiceBindingPeerResult, type ServiceBindingProviderCommand, type ServiceIdentityProviderCommand } from '../../../contracts/src/service-binding-peer.ts';
import { sealServiceBindingCredential } from '../../../contracts/src/service-relay-crypto.ts';
import { IdentityClientRequestSchema } from '../../../contracts/src/shared-identity-execution.ts';
import type { customerOpenBao } from './customer-openbao.ts';
import { customerSharedIdentity } from './customer-shared-identity.ts';
import type { AppAccessGrantsWorker, AppAccessWorkerCommand, AppRecoveryWorker, ProvisionedAppAccessGrantsWorker, ProvisionedAppAccessWorker,
  ServiceBindingConsumerCommand, ServiceBindingSuccessorCommand } from '../../../contracts/src/customer-hosting-commands.ts';
import type { privateRailwayExecution } from './private-railway-execution.ts';
import type { customerMarketplaceConnection } from './customer-marketplace-connection.ts';
import { customerServiceBindingConsumer } from './customer-service-binding-consumer.ts';
import { customerServiceBindingSuccessor } from './customer-service-binding-successor.ts';
import { customerBindingTransport } from './customer-binding-transport.ts';
import { customerIdentityProvider } from './customer-identity-provider.ts';
import { publicHttpsRequest } from './public-https.ts';
import { customerAppAccessAuthority } from './customer-app-access-authority.ts';
import { customerAppRecovery } from './customer-app-recovery.ts';
import type { ManagedIdentityCommand } from './managed-identity-command.ts';

export function customerServiceBindingProvider(team: string, identity: ReturnType<typeof customerSharedIdentity>, bao: ReturnType<typeof customerOpenBao>['identity']) {
  return async (input: ServiceBindingProviderCommand): Promise<ServiceBindingPeerResult | undefined> => {
    const { action, teamId, bindingId, providerAppId, providerEnvironment, consumerEnvironment, controlPlaneIssuer, callback, approvedAt } = input;
    if (teamId !== team) return;
    const placement = await identity({
      action: action === 'check' ? 'status' : action,
      target: { teamId, consumerInstanceId: bindingId, providerInstanceId: providerAppId, environment: consumerEnvironment,
        providerEnvironment, boundAt: approvedAt, clientType: 'confidential' },
      controlPlaneIssuer,
    }, callback);
    if (action !== 'place' || placement?.state !== 'placed') return placement;
    const { grant } = await bao.read<Record<string, string>>('clients', bindingId, consumerEnvironment);
    if (!grant?.OIDC_CLIENT_SECRET || grant.OIDC_CLIENT_ID !== placement.clientId || grant.OIDC_REDIRECT_URI !== callback) return;
    const credential = ServiceBindingCredentialSchema.safeParse({
      requestId: input.requestId, approvalId: input.approvalId, callback, configuration: grant,
    }).data;
    if (!credential) return;
    const credentialEnvelope = await sealServiceBindingCredential(input.recipient, credential);
    return { ...placement, credentialEnvelope };
  };
}

type Reply = (status: number, body: unknown) => void;
export function customerIdentityCommands(team: string, bao: ReturnType<typeof customerOpenBao>, marketplace: ReturnType<typeof customerMarketplaceConnection>,
  hosting: Pick<ReturnType<typeof privateRailwayExecution>, 'configureIdentity' | 'configureIdentitySuccessor' | 'observeIdentity'>) {
  const publicRealm = publicHttpsRequest(['GET', 'POST', 'PUT']);
  const peerIdentity = customerSharedIdentity(bao.identity, (input, init) => {
    // Local Keycloak fixtures use the same realm client without public DNS.
    const endpoint = typeof input === 'string' ? new URL(input) : undefined;
    return endpoint?.protocol === 'http:' && endpoint.hostname === '127.0.0.1'
      ? fetch(input, { ...init, redirect: 'error' }) : publicRealm(input, init);
  });
  const reconcile = customerServiceBindingProvider(team, peerIdentity, bao.identity);
  const setup = customerIdentityProvider(team, bao);
  const identity = customerSharedIdentity(bao.identity, fetch, hosting.configureIdentity, bao.openEnvelope);
  const consume = customerServiceBindingConsumer(team, marketplace, bao.identity, hosting.configureIdentity);
  const successor = customerServiceBindingSuccessor(team, bao.identity, hosting.configureIdentitySuccessor, customerBindingTransport(marketplace));
  const appAccess = customerAppAccessAuthority(team, bao, hosting.observeIdentity);
  const recovery = customerAppRecovery(bao, appAccess);
  return {
    async direct(input: unknown, reply: Reply) {
      const parsed = IdentityClientRequestSchema.safeParse(input);
      if (!parsed.success || parsed.data.target.teamId !== team) return reply(404, null);
      const result = await identity(parsed.data);
      reply(result ? 200 : 409, result ?? null);
    },
    async peer(input: ServiceBindingProviderCommand, reply: Reply) {
      const result = await reconcile(input);
      reply(result ? 200 : 409, result ?? null);
    },
    async consume(input: ServiceBindingConsumerCommand, reply: Reply) {
      const result = await consume(input);
      reply(result.status, 'body' in result ? result.body : null);
    },
    async successor(input: ServiceBindingSuccessorCommand, reply: Reply) {
      const result = await successor(input);
      reply(result.status, 'body' in result ? result.body : null);
    },
    async setup(input: ServiceIdentityProviderCommand | ManagedIdentityCommand, reply: Reply) {
      const result = await setup(input);
      reply(result.status, 'body' in result ? result.body : null);
    },
    async appAccess(input: AppAccessWorkerCommand | ProvisionedAppAccessWorker, reply: Reply) {
      const result = await appAccess(input);
      reply(result.status, 'body' in result ? result.body : null);
    },
    async appAccessGrants({ intent, expectedHostingDeploymentId, ...input }: AppAccessGrantsWorker | ProvisionedAppAccessGrantsWorker, reply: Reply) {
      const result = await appAccess(input, intent, expectedHostingDeploymentId);
      reply(result.status, 'body' in result ? result.body : null);
    },
    async appRecovery(input: AppRecoveryWorker, reply: Reply) {
      const result = await recovery(input);
      reply(result.status, 'body' in result ? result.body : null);
    },
  };
}
