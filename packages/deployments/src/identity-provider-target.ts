import type { Store } from '@platfolio/contracts';
import { serviceMatchesDependency } from '../../contracts/src/deployment-dependency.ts';
import { railwayIngress } from '../../contracts/src/railway-app-domains.ts';
import type { ServiceAddress } from '../../contracts/src/service-drafts.ts';
import { verifiedDeployment } from './image-rollback.ts';

export async function identityProviderTarget(store: Pick<Store, 'findAppDraft' | 'listAppEnvironments' | 'hasAppRemovalFence' |
  'latestAppDeployment' | 'readAppDeploymentEvidence' | 'readSpokeAcquisition' | 'readAppBuild' | 'serviceDrafts'>, address: ServiceAddress) {
  const { teamId, appId, environment } = address;
  if (environment !== 'production' && environment !== 'staging') return { status: 404 } as const;
  const app = await store.findAppDraft(teamId, { id: appId });
  if (!app || !(await store.listAppEnvironments(teamId, appId)).some(({ name }) => name === environment)) return { status: 404 } as const;
  const workspaceOffer = app.kind === 'hosted_application' && (await store.serviceDrafts.list(address))?.some(({ input, publication, retirement }) =>
    Boolean(publication) && !retirement && input.audience === 'workspace' && input.availability === 'connect_running' &&
    serviceMatchesDependency(input.capability, input.version, 'oidc@1'));
  if (app.kind !== 'shared_service' && !workspaceOffer) return { status: 404 } as const;
  const current = await store.latestAppDeployment(address);
  if (!current?.providerHostname || !railwayIngress(current.providerHostname) || current.action === 'remove' || current.action === 'stop_keep_data' ||
      await store.hasAppRemovalFence(appId, environment)) return { status: 200, state: 'needs_deployment' } as const;
  const matched = await verifiedDeployment(store, address, current.id);
  const plan = matched?.review.providerPlan;
  const domains = plan?.environments[0]?.domains;
  if (!matched || matched.record.revision !== current.revision || plan?.provider !== 'railway' || !domains?.length ||
      domains.some(({ service }) => service !== 'keycloak') || !current.observed?.some(({ service }) => service === 'keycloak')) {
    return { status: 200, state: 'needs_deployment' } as const;
  }
  return { status: 200, target: { teamId, appId, environment, deploymentId: current.id, origin: 'https://' + current.providerHostname } } as const;
}
