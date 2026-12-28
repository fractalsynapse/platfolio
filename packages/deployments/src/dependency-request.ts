import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Store } from '@platfolio/contracts';
import { sameServiceEnvironment, type ServiceAddress, type ServiceEnvironment } from '../../contracts/src/service-drafts.ts';
import { incomingServiceRequestId } from '../../contracts/src/service-binding-peer.ts';
import type { DependencyPlacement, SharedDependencyApproval } from '../../contracts/src/deployment-dependency-placement.ts';
import { serviceMatchesDependency } from '../../contracts/src/deployment-dependency.ts';

type LocalServices = Pick<Store, 'serviceDrafts' | 'latestAppDeployment' | 'hasAppRemovalFence'>;
type DependencyRequests = Pick<Store, 'serviceRequests' | 'latestAppDeployment'> &
  Partial<Pick<Store, 'serviceDrafts' | 'hasAppRemovalFence'>>;
export type LocalIdentityReadiness = (scope: ServiceAddress, deploymentId: string) => Promise<boolean>;

type LocalReviewStore = Partial<DependencyRequests & Pick<Store, 'getTeamMember' | 'withAppDeploymentExecution'>>;
type RetainedApproval = Omit<Extract<DependencyPlacement['placement'], { mode: 'shared' }>, 'mode' | 'omittedImage'>;
type ApprovedDependency = RetainedApproval;
export type LocalDependencyReview = {
  approval: ApprovedDependency;
  provider: ServiceEnvironment;
  revision: number;
  credentials?: true;
  capability: string;
  name: string;
};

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
  requestId: string, capability: string, retained?: RetainedApproval, credentials = false): Promise<ApprovedDependency | undefined> {
  const requests = store.serviceRequests;
  const record = await requests?.get({ installationId: scope.installationId, id: requestId });
  if (!record || record.id !== requestId || record.direction !== 'outgoing' ||
      !sameServiceEnvironment(record.scope, scope) || !sameServiceEnvironment(record.consumer, scope) ||
      record.decision?.choice !== 'approve' || record.deliveryFailedAt ||
      record.placement === 'revoking' || record.placement === 'revoked' || record.consumerWork?.revoke) return;
  const { serviceId, contractVersion, peerId: providerId, decision: { messageId: approvalId } } = record;
  const approval = { requestId, serviceId, providerId, contractVersion, approvalId };
  if (providerId !== scope.installationId) return !credentials && record.receipt ? approval : undefined;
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
      providerRequest.deliveryFailedAt || providerRequest.consumerWork?.revoke ||
      providerRequest.decision.providerPublicationId !== provider.publicationId) return;

  if (!serviceMatchesDependency(provider.service.input.capability, contractVersion, capability)) return;
  const current = withLocalProvider(approval, provider, capability, credentials);
  const reviewed = providerRequest.decision.providerDeployment;
  if (!credentials && retained?.local && current.local && reviewed?.id === retained.local.deploymentId) {
    // Reuse installed credentials when the approved publication and endpoint are
    // still running. A fresh provisioning request still requires the current deployment.
    const observed = { ...current, local: { ...current.local, deploymentId: reviewed.id } };
    return isDeepStrictEqual(observed, retained) ? observed : undefined;
  }
  if (reviewed?.id !== provider.deployment.id || reviewed.revision !== provider.deployment.revision) return;
  return current;
}

function withLocalProvider(approval: SharedDependencyApproval, provider: NonNullable<Awaited<ReturnType<typeof localDependencyService>>>,
  capability: string, credentials: boolean): ApprovedDependency {
  const { appId, environment } = provider.service;
  const identityProvider = capability === 'oidc@1' && (environment === 'staging' || environment === 'production')
    ? { appId, environment } as const : undefined;
  const { deployment } = provider;
  const service = deployment.providerService ?? (deployment.observed?.length === 1 ? deployment.observed[0]?.service : undefined);
  const credentialProvider = credentials && deployment.providerIssuesCredentials && service && (environment === 'staging' || environment === 'production') &&
    deployment.observed?.some(entry => entry.service === service) ? { appId, environment, service } as const : undefined;
  return { ...approval, local: { publicationId: provider.publicationId, deploymentId: provider.deployment.id, origin: provider.origin,
    ...(identityProvider ? { identityProvider } : {}), ...(credentialProvider ? { credentialProvider } : {}) } };
}

async function reviewLocalRequest(store: LocalReviewStore, scope: ServiceEnvironment, personId: string,
  requestId: string, capability: string, approvalId: string, credentials: boolean) {
  const owner = await store.getTeamMember?.(scope.teamId, personId);
  if (!store.serviceRequests || !store.serviceDrafts || !store.latestAppDeployment || !store.hasAppRemovalFence ||
      !owner?.ok || owner.value.role !== 'owner') return;
  const requests = store.serviceRequests;
  const { installationId } = scope;
  const incomingId = incomingServiceRequestId(installationId, installationId, requestId);
  const [outgoing, incoming] = await Promise.all([requests.get({ installationId, id: requestId }),
    requests.get({ installationId, id: incomingId })]);
  if (!outgoing || !incoming || outgoing.direction !== 'outgoing' || incoming.direction !== 'incoming' ||
      outgoing.requestId !== requestId || incoming.requestId !== requestId ||
      outgoing.peerId !== installationId || incoming.peerId !== installationId ||
      !sameServiceEnvironment(outgoing.scope, scope) || !sameServiceEnvironment(outgoing.consumer, scope) ||
      !sameServiceEnvironment(incoming.consumer, scope) || outgoing.serviceId !== incoming.serviceId ||
      outgoing.contractVersion !== incoming.contractVersion ||
      [outgoing, incoming].some((record) => record.deliveryFailedAt || record.consumerWork?.revoke ||
        record.placement === 'revoking' || record.placement === 'revoked')) return;
  const { serviceId, contractVersion } = outgoing;
  const current = await localDependencyService({ serviceDrafts: store.serviceDrafts,
    latestAppDeployment: store.latestAppDeployment.bind(store), hasAppRemovalFence: store.hasAppRemovalFence.bind(store) },
    scope, serviceId, contractVersion);
  if (!current || !sameServiceEnvironment(incoming.scope, current.service) ||
      !serviceMatchesDependency(current.service.input.capability, contractVersion, capability)) return;
  if ([outgoing, incoming].some(({ decision }) => decision && (decision.choice !== 'approve' || decision.messageId !== approvalId ||
      decision.providerPublicationId !== current.publicationId || decision.providerDeployment?.id !== current.deployment.id ||
      decision.providerDeployment.revision !== current.deployment.revision))) return;
  const { appId, environment, teamId } = current.service;
  const review: LocalDependencyReview = {
    approval: withLocalProvider({ requestId, serviceId, contractVersion, approvalId, providerId: installationId }, current, capability, credentials),
    ...(credentials ? { credentials: true } : {}),
    provider: { installationId, teamId, appId, environment }, revision: current.deployment.revision, capability,
    name: current.service.input.name,
  };
  return { review, incoming, outgoing, requests };
}

export async function previewLocalDependencyReview(store: LocalReviewStore, scope: ServiceEnvironment, personId: string,
  requestId: string, capability: string, approvalId: string, credentials = false) {
  return (await reviewLocalRequest(store, scope, personId, requestId, capability, approvalId, credentials))?.review;
}

export async function applyLocalDependencyReview(store: LocalReviewStore, scope: ServiceEnvironment, personId: string,
  reviewed: LocalDependencyReview, identityReady?: LocalIdentityReadiness) {
  const { requestId, approvalId } = reviewed.approval;
  const approve = async () => {
    const current = await reviewLocalRequest(store, scope, personId, requestId, reviewed.capability, approvalId, Boolean(reviewed.credentials));
    if (!current || !isDeepStrictEqual(current.review, reviewed) || !reviewed.approval.local) return false;
    const { requests, incoming, outgoing } = current;
    if (reviewed.capability === 'oidc@1' && (!identityReady ||
        !await identityReady({ ...reviewed.provider, personId }, reviewed.approval.local.deploymentId))) return false;
    const decision = incoming.decision ?? {
      choice: 'approve' as const, messageId: approvalId, at: new Date().toISOString(),
      digest: createHash('sha256').update(JSON.stringify(['approve', null])).digest('hex'),
      providerPublicationId: reviewed.approval.local.publicationId,
      providerDeployment: { id: reviewed.approval.local.deploymentId, revision: reviewed.revision },
    };
    for (const record of [incoming, outgoing]) {
      const saved = await requests.update({ installationId: scope.installationId, id: record.id }, personId, (row) => {
        if (!isDeepStrictEqual(row, record)) return;
        return { ...row, decision };
      });
      if (!saved) return false;
    }
    return true;
  };
  // The deployment queue owns the consumer lock, which also covers another environment of this app.
  return reviewed.provider.appId === scope.appId ? approve()
    : store.withAppDeploymentExecution?.(reviewed.provider.appId, approve);
}
