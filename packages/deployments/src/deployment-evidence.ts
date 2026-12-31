import { sharedCredentialProvisionerInput } from '../../contracts/src/deployment-dependency.ts';
import { fleetRegistryProfile } from '../../contracts/src/fleet-registry-pull.ts';
import { serverHostname } from '../../contracts/src/app-provider-integrations.ts';
import { ImageSwitchPinSchema, physicalServiceName, type InfraPlan, type StateSnapshot, type Store } from '@platfolio/contracts';
import type { components } from '@platfolio/api-contract/product-types';
import { AppDeploymentDatabaseSchema, type AppDeploymentRecord as Record } from '../../contracts/src/app-deployment.ts';
import { railwayIngress } from '../../contracts/src/railway-app-domains.ts';
import type { DeploymentReview } from './deployment-reviews.ts';

type Operation = components['schemas']['Operation'];
type Deployment = components['schemas']['Deployment'];
export type DeploymentRead = { deployment: Deployment; summary: {
  change: Record['action'] | 'build_source'; requestedBy: string; updatedAt: string; blocker?: string;
} };

export function deploymentRead(deployment: Deployment, record: Pick<Record, 'actorId' | 'updatedAt'>,
  change: DeploymentRead['summary']['change'], blocker: string | undefined): DeploymentRead {
  const needsAttention = deployment.state === 'failed' || deployment.state === 'uncertain';
  return { deployment, summary: { change, requestedBy: record.actorId, updatedAt: record.updatedAt,
    ...(needsAttention && blocker ? { blocker } : {}) } };
}

export function deploymentEvidence(record: Record, review?: DeploymentReview): Operation['evidence'] {
  const { action, state, updatedAt: observedAt } = record;
  const verified = { source: 'provider', freshness: 'current', result: 'verified', observedAt } as const;
  if (action === 'stop_keep_data' && state === 'succeeded') return [{ ...verified, reference: 'Workloads stopped and storage retained' }];
  if (action === 'remove' && review?.unusedEnvironmentRemoval) {
    return [{ ...verified, source: 'platfolio', result: state === 'succeeded' ? 'verified' : 'pending',
      reference: state === 'succeeded' ? 'Unused environment removed from Portfolio' : 'Unused environment removal' }];
  }
  if (action === 'remove' && review?.plan.serverFabricPlacement) {
    return [{ ...verified, result: state === 'succeeded' ? 'verified' : 'pending',
      reference: state === 'succeeded' ? 'Server Fleet verified removal of the reviewed workloads, local disks and route'
        : 'Server Fleet placement removal' }];
  }
  if (action === 'remove' && record.removal) {
    if (state === 'succeeded') return [{ ...verified, reference: record.removal.projectRemoval?.confirmedAt
      ? 'Railway verified the project is gone' : 'Railway verified the reviewed workloads and volumes are gone' }];
    const { workloadsRemaining, volumesRemaining, volumesPendingDeletion } = record.removal;
    return [{ ...verified, result: 'pending', reference: `Remaining workloads ${workloadsRemaining.length} · ` +
      `Remaining volumes ${volumesRemaining.length} · Volumes pending deletion ${volumesPendingDeletion.length}` }];
  }
  const evidence = (record.observed ?? []).map(({ service, digest }) => ({ ...verified, reference: service + ' · ' + digest }));
  if (state === 'succeeded' && action === 'restore') evidence.push({ ...verified, reference: 'Replacement volume, application data and health' });
  if (state === 'succeeded' && review?.stagingRecovery) evidence.unshift({ ...verified, reference: 'Restored checkpoint, new schema and original application record' });
  if (state === 'succeeded' && action === 'resume') evidence.unshift({ ...verified, reference: 'Same storage and release verified after resume' });
  if (state === 'succeeded' && review?.memoryResize) {
    evidence.unshift({ ...verified, reference: review.redeployService + ' · ' + review.memoryResize.memoryMiB + ' MiB per replica' });
  }
  return evidence.slice(0, 100);
}

export function deploymentPlacementEvidence(record: Record): Operation['evidence'][number] | undefined {
  const { placement, projectId } = record;
  if (record.state !== 'succeeded' || !placement || !projectId || !/^[a-zA-Z0-9][a-zA-Z0-9-]{0,159}$/.test(projectId)) return;
  return { source: 'provider', freshness: 'current', result: 'verified', observedAt: record.updatedAt,
    reference: placement.workspaceName + ' / ' + placement.projectName,
    link: { rel: 'railway-project', href: 'https://railway.com/project/' + projectId, label: 'Open Railway project' } };
}

export function receiptEvidenceLink(siteOrigin: string, teamSlug: string, receiptId: string, label: string) {
  const path = '/dashboard/teams/' + encodeURIComponent(teamSlug) + '/marketplace/acquisitions/' + encodeURIComponent(receiptId);
  return { rel: 'receipt', href: new URL(path, siteOrigin).href, label };
}

export async function deploymentReceiptEvidence(store: Pick<Store, 'getTeam' | 'readSpokeAcquisition'>,
  siteOrigin: string, record: Record, review: DeploymentReview): Promise<Operation['evidence'][number] | undefined> {
  const { artifactReceiptId, plan } = review;
  const applied = plan.proposed;
  if (record.state !== 'succeeded' || record.action === 'stop_keep_data' || record.action === 'remove' ||
      !record.observed?.length || !artifactReceiptId || applied?.kind !== 'release') return;
  // The store scopes ownership to the spoke team. The signed receipt carries the hub's team ID.
  const [found, team] = await Promise.all([store.readSpokeAcquisition(record.teamId, artifactReceiptId), store.getTeam(record.teamId)]);
  if (!found || !team.ok) return;
  const { receipt, acquisition } = found;
  if (receipt.id !== artifactReceiptId || receipt.releaseId !== applied.releaseId ||
      receipt.pin.kind !== 'release' || receipt.pin.digest !== applied.digest || receipt.pin.recipeDigest !== applied.recipeDigest) return;
  return { source: 'platfolio', freshness: 'current', result: 'verified', observedAt: record.updatedAt,
    reference: acquisition.release.version, link: receiptEvidenceLink(siteOrigin, team.value.name, receipt.id, 'View acquisition') };
}

function serviceEvidence(plan: InfraPlan, result: StateSnapshot): Record['observed'] {
  if (result.instanceId !== plan.instanceId) return;
  const observed = plan.environments.flatMap(({ name, services }) => services.map(({ name: service, digest }) => {
    const expected = plan.provider === 'server' ? service : physicalServiceName(service, name);
    const actual = result.services.find((entry) => entry.name === expected && entry.environment === name);
    if (actual?.status === 'live' && actual.numReplicas > 0 && actual.deployedDigest === digest && actual.deploymentId) {
      return { service, digest, deploymentId: actual.deploymentId };
    }
  }));
  if (observed.length && observed.length <= 100 && observed.every((entry) => entry !== undefined)) return observed;
}

function managedDatabaseEvidence(environment: InfraPlan['environments'][number], snapshot: StateSnapshot, provider: string) {
  const services = snapshot.services.filter((service) => service.environment === environment.name);
  return environment.databases.flatMap(({ name, kind }) => {
    const physical = provider === 'server' ? name : physicalServiceName(name, environment.name);
    const matches = services.filter((service) => service.name === physical);
    const service = matches[0];
    if (matches.length !== 1 || service?.status !== 'live' || service.numReplicas < 1 ||
      services.some((other) => other !== service && other.externalId === service.externalId)) return [];
    const evidence = AppDeploymentDatabaseSchema.safeParse({ name, kind, instanceId: service.externalId, observedAt: snapshot.capturedAt });
    return evidence.success ? [evidence.data] : [];
  }).slice(0, 100);
}

type DeploymentObservation = Pick<Record, 'providerHostname' | 'providerService' | 'providerIssuesCredentials' | 'serverHostname' | 'placement' | 'managedDatabases'> & {
  observed: NonNullable<Record['observed']>;
  projectId: string;
};

export function deploymentObservation(plan: InfraPlan, snapshot: StateSnapshot, workspaceId?: string): DeploymentObservation | undefined {
  const observed = serviceEvidence(plan, snapshot);
  if (!observed) return;
  const placement = plan.environments.length === 1 ? plan.environments[0] : undefined;
  const publicServices = new Set(placement?.domains.map(({ service }) => service));
  const service = publicServices.size === 1 ? [...publicServices][0] : undefined;
  const name = placement && service && (plan.provider === 'server' ? service : physicalServiceName(service, placement.name));
  const domains = name
    ? snapshot.domains.filter((row) => row.targetService === name && row.environment === placement?.name && row.dnsStatus === 'verified' &&
      row.certificateStatus === 'issued' && row.host.length <= 253 && (plan.provider === 'server' ? serverHostname.safeParse(row.host).success : railwayIngress(row.host))) : [];
  const hostname = domains.length === 1 ? domains[0]?.host : undefined;
  const issuedHostname = hostname && !snapshot.domains.some((row) => row.host === hostname &&
    (row.targetService !== name || row.environment !== placement?.name))
    ? hostname : undefined;
  if (plan.provider === 'server' && publicServices.size && !issuedHostname) return;
  const verifiedPlacement = placement && workspaceId && snapshot.placement?.workspaceId === workspaceId
    ? snapshot.placement : undefined;
  const providerIssuesCredentials = Boolean(issuedHostname && plan.provider === 'railway' &&
    placement?.services.find(entry => entry.name === service)?.secrets.some(
      secret => secret.name === sharedCredentialProvisionerInput && secret.source === 'customer-held'));
  const managedDatabases = placement && (plan.provider === 'railway' || plan.provider === 'server')
    ? managedDatabaseEvidence(placement, snapshot, plan.provider) : [];
  if (plan.provider === 'server' && placement && managedDatabases.length !== placement.databases.length) return;
  return {
    observed, projectId: snapshot.projectExternalId,
    ...(issuedHostname && plan.provider === 'server' ? { serverHostname: issuedHostname } : {}),
    ...(issuedHostname && plan.provider === 'railway' ? { providerHostname: issuedHostname, providerService: service } : {}),
    ...(providerIssuesCredentials ? { providerIssuesCredentials: true as const } : {}),
    ...(verifiedPlacement ? { placement: verifiedPlacement } : {}),
    ...(managedDatabases.length ? { managedDatabases } : {}),
  };
}

export function privateFleetReleasePin(review: DeploymentReview) {
  const pin = review.plan.proposed;
  if (review.plan.scope.environment === 'staging' && review.providerPlan?.provider === 'server' &&
      review.plan.serverFabricPlacement?.appExecutionProfile === fleetRegistryProfile &&
      !review.buildId && !review.artifactReceiptId && pin?.kind === 'release' &&
      pin.digest === review.plan.serverFabricPlacement.servicePlanDigest && pin.composeDigest) return pin;
}

export function switchEvidence(record: Record, plan: InfraPlan) {
  return ImageSwitchPinSchema.safeParse({
    environment: record.environment, projectId: record.projectId, planHash: plan.planHash,
    verifiedAt: record.updatedAt,
    services: record.observed?.map(({ service: name, digest, deploymentId }) => ({ name, digest, deploymentId })),
  }).data;
}
