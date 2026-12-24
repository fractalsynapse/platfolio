import type { Store } from '@platfolio/contracts';
import { sameServiceEnvironment, type ServiceEnvironment } from '../../contracts/src/service-drafts.ts';
import { incomingServiceRequestId } from '../../contracts/src/service-binding-peer.ts';
import type { SharedDependencyApproval } from '../../contracts/src/deployment-dependency-placement.ts';

type LocalServices = Pick<Store, 'serviceDrafts' | 'latestAppDeployment' | 'hasAppRemovalFence'>;
type DependencyRequests = Pick<Store, 'serviceRequests' | 'latestAppDeployment'> &
  Partial<Pick<Store, 'serviceDrafts' | 'hasAppRemovalFence'>>;

export async function localDependencyService(store: LocalServices, scope: ServiceEnvironment, serviceId: string, version: string) {
  const service = await store.serviceDrafts.publishedService(scope.installationId, serviceId);
  if (!service?.publication || service.retirement || service.teamId !== scope.teamId ||
      service.input.audience !== 'workspace' || service.input.availability !== 'connect_running' ||
      service.input.version !== version || sameServiceEnvironment(service, scope)) return;
  const deployment = await store.latestAppDeployment(service);
  if (!deployment?.observed?.length || !deployment.providerHostname ||
      deployment.action === 'remove' || deployment.action === 'stop_keep_data' ||
      await store.hasAppRemovalFence(service.appId, service.environment)) return;
  return { service, deployment, origin: 'https://' + deployment.providerHostname, publicationId: service.publication.planId };
}

export async function approvedDependencyRequest(store: Partial<DependencyRequests>, scope: ServiceEnvironment,
  requestId: string, capability: string): Promise<(SharedDependencyApproval & {
    local?: { publicationId: string; deploymentId: string; origin: string };
  }) | undefined> {
  const requests = store.serviceRequests;
  const record = await requests?.get({ installationId: scope.installationId, id: requestId });
  if (!record || record.id !== requestId || record.direction !== 'outgoing' ||
      !sameServiceEnvironment(record.scope, scope) || !sameServiceEnvironment(record.consumer, scope) ||
      record.decision?.choice !== 'approve' || record.deliveryFailedAt ||
      record.placement === 'revoking' || record.placement === 'revoked' || record.consumerWork?.revoke) return;
  const { serviceId, contractVersion, peerId: providerId, decision: { messageId: approvalId } } = record;
  const approval = { requestId, serviceId, providerId, contractVersion, approvalId };
  if (providerId !== scope.installationId) return record.receipt ? approval : undefined;
  if (!requests || !store.serviceDrafts || !store.latestAppDeployment || !store.hasAppRemovalFence) return;

  const providerRequest = await requests.get({ installationId: scope.installationId,
    id: incomingServiceRequestId(scope.installationId, providerId, requestId) });
  const provider = await localDependencyService({
    serviceDrafts: store.serviceDrafts, latestAppDeployment: store.latestAppDeployment.bind(store),
    hasAppRemovalFence: store.hasAppRemovalFence.bind(store),
  }, scope, serviceId, contractVersion);
  if (!provider || !providerRequest || providerRequest.direction !== 'incoming' || providerRequest.peerId !== providerId || providerRequest.requestId !== requestId ||
      !sameServiceEnvironment(providerRequest.scope, provider.service) || !sameServiceEnvironment(providerRequest.consumer, scope) ||
      providerRequest.serviceId !== serviceId || providerRequest.contractVersion !== contractVersion ||
      providerRequest.decision?.choice !== 'approve' || providerRequest.decision.messageId !== approvalId ||
      providerRequest.placement === 'revoking' || providerRequest.placement === 'revoked' ||
      providerRequest.decision.providerPublicationId !== provider.publicationId ||
      providerRequest.decision.providerDeployment?.id !== provider.deployment.id ||
      providerRequest.decision.providerDeployment.revision !== provider.deployment.revision) return;

  const [name, generation] = capability.split('@');
  const declared = provider.service.input.capability;
  if (declared !== capability && (declared !== name || contractVersion.split('.')[0] !== generation)) return;
  return { ...approval, local: { publicationId: provider.publicationId, deploymentId: provider.deployment.id, origin: provider.origin } };
}
