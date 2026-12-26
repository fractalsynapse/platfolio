import { isDeepStrictEqual } from 'node:util';
import type { Store } from '@platfolio/contracts';
import type { ServiceAddress } from '../../contracts/src/service-drafts.ts';
import type { ServiceBindingConsumerCommand } from '../../contracts/src/customer-hosting-commands.ts';
import { bindingCallback, successorIdentityInputs } from '../../contracts/src/service-binding-peer.ts';
import { buildImagesMatchPlan } from '../../contracts/src/spoke-registry-key.ts';
import { rollbackDeployment } from './image-rollback.ts';
import { acquiredDeployment } from './acquired-release.ts';
import { verifiedBuildPin } from './verified-build.ts';
import { appAccessKeyOutput } from '../../contracts/src/app-access-authority.ts';

type Evidence = Pick<Store, 'latestAppDeployment' | 'readAppDeploymentEvidence' | 'readSpokeAcquisition' | 'readAppBuild' | 'hasAppRemovalFence' | 'findAppDraft'>;
const names = ['OIDC_CLIENT_ID', 'OIDC_ISSUER', 'OIDC_JWKS_URI', 'OIDC_REDIRECT_URI'];

export async function bindingConsumerTarget(store: Evidence, address: ServiceAddress) {
  const current = await store.latestAppDeployment(address);
  if (!current?.providerHostname || current.action === 'remove' || current.action === 'stop_keep_data' ||
      await store.hasAppRemovalFence(address.appId, address.environment)) return;
  const matched = await rollbackDeployment(store, address, current.id);
  if (!matched || matched.record.revision !== current.revision) return;
  const environment = matched.review.providerPlan.environments[0]!;
  const reserved = environment.services.filter(({ sharedIdentity }) => sharedIdentity);
  if (reserved.length > 1) return;
  const web = reserved[0] ?? environment.services.find(({ name }) => name === 'web');
  const reference = web?.env.find(({ name }) => name === 'OIDC_REDIRECT_URI');
  const callback = 'https://' + current.providerHostname + '/auth/callback';
  if (!web || !environment.domains.some(({ service }) => service === web.name) || !bindingCallback(callback) ||
      reference?.literal && reference.literal !== callback) return;
  if (!web.sharedIdentity && (!names.every((name) => web.env.some((row) => row.name === name)) ||
      !web.secrets.some(({ name, source }) => name === 'OIDC_CLIENT_SECRET' && (source === 'customer-held' || source === 'preserve')))) return;
  return { callback, web, ...matched };
}

export async function bindingHostingTarget(store: Evidence, address: ServiceAddress) {
  return hostingTarget(store, address, await bindingConsumerTarget(store, address));
}

async function hostingTarget(store: Evidence, address: ServiceAddress, matched: Awaited<ReturnType<typeof bindingConsumerTarget>>,
  explicitService = false) {
  const app = await store.findAppDraft(address.teamId, { id: address.appId });
  if (!app || !matched || matched.review.providerPlan.provider !== 'railway') return;
  const { review, pin, record, web } = matched;
  if (!review.providerTarget || !record.projectId) return;
  if (!web.image || !web.digest) return;
  const target: ServiceBindingConsumerCommand['target'] = { id: app.id, name: app.slug, teamId: address.teamId,
    provider: 'railway', workspaceId: review.providerTarget, projectId: record.projectId, planHash: review.providerPlan.planHash,
    image: web.image + '@' + web.digest, ...(web.sharedIdentity || explicitService ? { service: web.name } : {}) };
  if (app.acquisition) {
    const acquired = await store.readSpokeAcquisition(address.teamId, review.artifactReceiptId ?? app.acquisition.receiptId);
    if (!acquired || acquiredDeployment(acquired)?.source.digest !== pin.digest || !acquired.acquisition.release.images.includes(target.image)) return;
    const { platformId, version, descriptorDigest, images } = acquired.acquisition.release;
    target.artifact = { receiptId: acquired.receipt.id, selection: { platformId, version, descriptorDigest }, images };
  } else {
    const build = review.buildId ? await store.readAppBuild(review.buildId) : undefined;
    const verified = verifiedBuildPin(build);
    if (!build || !verified || verified.digest !== pin.digest || build.appId !== app.id || build.teamId !== address.teamId ||
        (build.environment !== 'staging' && build.environment !== 'production') ||
        !buildImagesMatchPlan(review.providerPlan, address.environment, verified.images)) return;
    target.build = { id: build.id, environment: build.environment, images: verified.images };
  }
  const supportsSuccessor = web.sharedIdentity || [...successorIdentityInputs, 'OIDC_APP_ACCOUNTS'].every((input) =>
    web.secrets.some(({ name, source }) => name === input && (source === 'customer-held' || source === 'preserve')));
  return { target, callback: matched.callback, pin, digest: web.digest, deploymentId: record.id, revision: record.revision, supportsSuccessor,
    mappingRevision: review.mappingRevision, name: app.displayName, slug: app.slug };
}

export async function provisionedAppAccessTarget(store: Evidence, address: ServiceAddress) {
  const current = await store.latestAppDeployment(address);
  if (!current?.providerHostname || current.action === 'remove' || current.action === 'stop_keep_data' ||
      await store.hasAppRemovalFence(address.appId, address.environment)) return;
  const matched = await rollbackDeployment(store, address, current.id);
  if (!matched || matched.record.revision !== current.revision) return;
  const placements = matched.review.dependencyPlacements?.filter(({ capability, inputs }) =>
    capability === 'oidc@1' && inputs.some(({ output }) => output === appAccessKeyOutput)) ?? [];
  const dependency = placements.length === 1 ? placements[0] : undefined;
  if (!dependency?.callback || dependency.placement.mode === 'bundled' || !dependency.callback.paths.includes('/auth/callback') ||
      dependency.callback.consumerOrigin !== 'https://' + current.providerHostname) return;
  const service = dependency.inputs.find(({ output }) => output === appAccessKeyOutput)?.service;
  const environment = matched.review.providerPlan.environments[0]!;
  const web = environment.services.find(({ name }) => name === service);
  const observed = current.observed?.find((row) => row.service === service);
  if (!web || !observed || !environment.domains.some(({ service: name, host }) => name === service && host === current.providerHostname) ||
      dependency.inputs.some(({ service: name }) => name !== service)) return;
  const callback = dependency.callback.consumerOrigin + '/auth/callback';
  const selection = await hostingTarget(store, address, { ...matched, callback, web }, true);
  if (!selection) return;
  return { ...selection, dependencyId: dependency.id,
    requiredInputs: dependency.inputs.map(({ input }) => input), hostingDeploymentId: observed.deploymentId };
}

export type BindingHostingSelection = NonNullable<Awaited<ReturnType<typeof bindingHostingTarget>>>;

export async function currentBindingDeployment(store: Evidence, address: ServiceAddress, reviewed: BindingHostingSelection, operationId: string) {
  const selected = await bindingHostingTarget(store, address);
  if (isDeepStrictEqual(reviewed, selected)) return true;
  if (!selected || selected.revision !== reviewed.revision + 1 ||
      !isDeepStrictEqual(reviewed, { ...selected, revision: reviewed.revision })) return false;
  // A lost response can leave the verified restart recorded before the binding operation finishes.
  const latest = await store.latestAppDeployment(address);
  return latest?.id === selected.deploymentId && latest.revision === selected.revision && latest.bindingOperationId === operationId;
}

export async function recordBindingDeployment(store: Pick<Store, 'latestAppDeployment' | 'writeAppDeployment'>,
  address: ServiceAddress, selection: BindingHostingSelection, operationId: string, providerDeploymentId: string, observedAt: string) {
  const latest = await store.latestAppDeployment(address);
  if (!latest || latest.id !== selection.deploymentId || latest.state !== 'succeeded') return false;
  const service = latest.observed?.find((row) => row.service === (selection.target.service ?? 'web'));
  if (service?.digest !== selection.digest) return false;
  if (latest.bindingOperationId === operationId) return latest.revision === selection.revision + 1 && service.deploymentId === providerDeploymentId;
  if (latest.revision !== selection.revision || service.deploymentId === providerDeploymentId) return false;
  return Boolean(await store.writeAppDeployment({ ...latest, revision: latest.revision + 1, updatedAt: observedAt, bindingOperationId: operationId,
    observed: latest.observed?.map((row) => row.service === service.service ? { ...row, deploymentId: providerDeploymentId } : row) }));
}
