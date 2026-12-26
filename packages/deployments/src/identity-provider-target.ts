import type { Store } from '@platfolio/contracts';
import { serviceMatchesDependency } from '../../contracts/src/deployment-dependency.ts';
import { railwayIngress } from '../../contracts/src/railway-app-domains.ts';
import type { ServiceAddress } from '../../contracts/src/service-drafts.ts';
import { SHARED_IDENTITY_RELEASE } from '../../manifest/src/index.ts';
import { brandedSharedIdentityImage, identityBootstrapSetting } from '../../manifest/src/shared-identity-release.ts';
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
  const keycloak = plan.environments[0]?.services.find(({ name }) => name === 'keycloak');
  const branded = keycloak?.digest === brandedSharedIdentityImage.split('@')[1];
  const bootstrap = keycloak && (branded || keycloak.digest === SHARED_IDENTITY_RELEASE.image.split('@')[1]) &&
    keycloak.secrets?.some(({ name }) => name === identityBootstrapSetting);
  const username = bootstrap ? keycloak.env?.find(({ name }) => name === 'KC_BOOTSTRAP_ADMIN_USERNAME')?.literal ?? 'temp-admin' : undefined;
  return { status: 200, target: { teamId, appId, environment, deploymentId: current.id, origin: 'https://' + current.providerHostname },
    ...(username && /^[A-Za-z0-9_.-]{1,100}$/.test(username) ? { bootstrapUser: username, branded } : {}) } as const;
}
