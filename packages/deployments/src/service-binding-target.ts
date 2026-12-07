import type { Store } from '@platfolio/contracts';
import type { ServiceAddress } from '../../contracts/src/service-drafts.ts';
import { bindingCallback } from '../../contracts/src/service-binding-peer.ts';
import { rollbackDeployment } from './image-rollback.ts';

type Evidence = Pick<Store, 'latestAppDeployment' | 'readAppDeploymentEvidence' | 'readSpokeAcquisition' | 'readAppBuild' | 'hasAppRemovalFence'>;
const names = ['OIDC_CLIENT_ID', 'OIDC_ISSUER', 'OIDC_JWKS_URI', 'OIDC_REDIRECT_URI'];

export async function bindingConsumerTarget(store: Evidence, address: ServiceAddress) {
  const current = await store.latestAppDeployment(address);
  if (!current?.providerHostname || current.action === 'remove' || current.action === 'stop_keep_data' ||
      await store.hasAppRemovalFence(address.appId, address.environment)) return;
  const matched = await rollbackDeployment(store, address, current.id);
  if (!matched || matched.record.revision !== current.revision) return;
  const environment = matched.review.providerPlan.environments[0]!;
  const web = environment.services.find(({ name }) => name === 'web');
  const reference = web?.env.find(({ name }) => name === 'OIDC_REDIRECT_URI');
  const callback = 'https://' + current.providerHostname + '/auth/callback';
  if (!web || !environment.domains.some(({ service }) => service === web.name) || !bindingCallback(callback) ||
      reference?.literal && reference.literal !== callback || !names.every((name) => web.env.some((row) => row.name === name)) ||
      !web.secrets.some(({ name, source }) => name === 'OIDC_CLIENT_SECRET' && (source === 'customer-held' || source === 'preserve'))) return;
  return { callback, ...matched };
}
