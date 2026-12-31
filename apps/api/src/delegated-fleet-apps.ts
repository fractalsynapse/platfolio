import { fleetRegistryImageAt, fleetRegistryProfile } from '../../../packages/contracts/src/fleet-registry-pull.ts';
import type { KeyObject } from 'node:crypto';
import { validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import type { HostingTarget, InfraPlan } from '@platfolio/contracts';
import type { PrivateRegistryReleaseStatus } from '../../../packages/contracts/src/customer-hosting-commands.ts';
import type { MarketplacePlatformAcquisition } from '../../../packages/contracts/src/marketplace-release.ts';
import type { MarketplaceExtensionRequest } from '@platfolio/workspaces/marketplace-enrollment';
import type { DeploymentReview } from '../../../packages/deployments/src/deployment-reviews.ts';
import { fleetAppHostname } from '../../../integrations/server/src/fleet/app-recipe.ts';
import { fleetAppSnapshot, fleetAppWorkloadId, fleetRecipeFor, reviewFleetAppCandidates, reviewFleetRemovalPlacement } from '../../../integrations/server/src/fleet/app-deployments.ts';
import type { ManagedServerRunners } from '../../../integrations/server/src/fleet/managed-server-runners.ts';
import { runnerDocumentDigest, signFleetTransport, type RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';

type Exchange = (input: MarketplaceExtensionRequest) => Promise<{ status: number; body?: unknown }>;
type RetainedImages = Extract<PrivateRegistryReleaseStatus, { state: 'ready' }>;
const equal = (left: unknown, right: unknown) => runnerDocumentDigest(left) === runnerDocumentDigest(right);

export function createDelegatedFleetApps(contract: ProductContract, { store }: KernelContext,
  scope: Model['ServerRunnerIssuerScope'], api: string, signingKey: KeyObject, exchange: Exchange,
  verifyRegistry?: (images: string[]) => Promise<string | undefined>,
  readRetained?: (acquisition: MarketplacePlatformAcquisition) => Promise<PrivateRegistryReleaseStatus | undefined>) {
  async function retainedImages(receiptId: string): Promise<RetainedImages | undefined> {
    const record = await store.readSpokeAcquisition(scope.teamId, receiptId);
    if (record?.receipt.pin.kind !== 'release') return;
    const status = await readRetained?.(record.acquisition);
    return status?.state === 'ready' ? status : undefined;
  }

  function recipeFor(plan: InfraPlan, origin?: string, retained?: RetainedImages): Model['SharedServerFleetAppRecipe'] | undefined {
    const recipe = fleetRecipeFor(scope, plan);
    if (!recipe || !origin) return recipe;
    try {
      if (retained) {
        if (retained.registry !== origin) return;
        const services: typeof recipe.services = [];
        const privateRegistryServices: string[] = [];
        for (const service of recipe.services) {
          if (service.name === recipe.managedPostgres?.service) {
            services.push(service);
            continue;
          }
          const [match, duplicate] = retained.images.filter(image => image.published === service.image);
          if (!match || duplicate || fleetRegistryImageAt(origin, scope.teamId, match.retained)?.digest !== service.image.slice(service.image.lastIndexOf('@') + 1)) return;
          services.push({ ...service, image: match.retained });
          privateRegistryServices.push(service.name);
        }
        return { ...recipe, services, privateRegistryServices };
      }
      const selected = recipe.services.filter(service => fleetRegistryImageAt(origin, scope.teamId, service.image));
      return selected.length ? { ...recipe, privateRegistryServices: selected.map(service => service.name) } : recipe;
    } catch { return; }
  }
  function grants(managed: ManagedServerRunners) {
    return Object.values(managed.fleetDelegationInbox ?? {}).flatMap(row => {
      const { offer, acceptance, revocation } = row;
      return acceptance && !revocation && managed.fleetRelayOrigin === offer.claims.relay && equal(offer.claims.consumer, scope)
        ? [{ fleet: offer.claims.fleetId, id: offer.claims.delegationId, revision: acceptance.claims.delegationRevision,
          ownerKey: offer.signerKey, relay: offer.claims.relay }] : [];
    });
  }
  type Grant = ReturnType<typeof grants>[number];
  const root = (grant: Grant) => contract.base + '/bridge/extensions/server/fleets/' + encodeURIComponent(grant.fleet);

  async function call<T>(grant: Grant, name: string, path: string, body?: object, operation?: string) {
    const response = await exchange({ path: root(grant) + path, method: body ? 'POST' : 'GET',
      ...(body && operation ? { body: JSON.stringify(body), requestKey: operation } : {}) });
    const envelope = response.body as { relay?: string; result?: unknown } | undefined;
    return envelope?.relay === grant.relay && validateResponse(contract.api, name, response.status, envelope.result).ok &&
      response.status === (body ? 201 : 200) ? envelope.result as T : undefined;
  }

  function workload(grant: Grant, id: string) {
    return call<Model['SharedServerFleetWorkload']>(grant, 'getSharedServerFleetWorkload', '/workloads/' + encodeURIComponent(id));
  }

  async function approvedRecipe(id: string, includeSuccess = false) {
    const deployment = await store.readAppDeployment(id);
    if (!deployment || deployment.teamId !== scope.teamId || !(deployment.state === 'applying' || includeSuccess && deployment.state === 'succeeded')) return;
    const saved = await store.readWorkspaceReview(id, deployment.actorId);
    const review = saved?.document as DeploymentReview | undefined;
    if (!saved?.approvalId || !saved.approvedAt || review?.kind !== 'deployment' ||
      review.plan.id !== deployment.id || review.plan.digest !== saved.digest || !review.providerPlan ||
      review.plan.scope.installationId !== scope.installationId || review.plan.scope.teamId !== scope.teamId ||
      review.plan.scope.appId !== deployment.appId || review.plan.scope.environment !== deployment.environment) return;
    const profiled = review.plan.serverFabricPlacement?.appExecutionProfile === fleetRegistryProfile;
    const origin = profiled ? await verifyRegistry?.([]) : undefined;
    if (profiled && !origin) return;
    const retained = profiled && review.artifactReceiptId ? await retainedImages(review.artifactReceiptId) : undefined;
    if (profiled && review.artifactReceiptId && !retained) return;
    const source = recipeFor(review.providerPlan, origin, retained);
    const host = profiled && review.appIntegrations?.server?.ingress?.hostname;
    const suffix = host && host.split('.').slice(1).join('.');
    const recipe = source && suffix ? { ...source, appIngressDomain: suffix } : source;
    const digest = recipe && runnerDocumentDigest(recipe);
    if (!recipe || review.plan.serverFabricPlacement?.servicePlanDigest !== digest || review.appIntegrations?.server?.planDigest !== digest) return;
    return { approvalId: saved.approvalId, recipe, review, deployment };
  }

  async function capacity(grant: Grant, removing = false) {
    const name = removing ? 'getDelegatedServerFleetRemovalCapacity' : 'getDelegatedServerFleetCapacity';
    const data = await call<Model['DelegatedServerFleetCapacity']>(grant, name,
      '/delegations/' + encodeURIComponent(grant.id) + (removing ? '/removal-capacity' : '/capacity'));
    return data?.fleetId === grant.fleet && data.delegationRevision === grant.revision ? data : undefined;
  }

  return {
    grants, workload, approvedRecipe, verifyRegistry,
    async connection(managed: ManagedServerRunners, bundleDigest: string) {
      const [grant, other] = grants(managed);
      if (!grant || other) return;
      const view = await capacity(grant);
      return view && (view.desiredRelease.bundleDigest === bundleDigest ||
        view.appExecutionProfiles?.includes(fleetRegistryProfile) && await verifyRegistry?.([])) ? grant.fleet : undefined;
    },
    async review(grant: Grant, target: HostingTarget, plan: InfraPlan, bundleDigest: string, revision: number, receiptId?: string) {
      const current = await capacity(grant);
      if (!current) return;
      const profileAvailable = Boolean(current.appExecutionProfiles?.includes(fleetRegistryProfile));
      const registry = await verifyRegistry?.([]);
      if (verifyRegistry && !registry) return { blocker: { code: 'provider_unavailable',
        message: 'The spoke registry could not verify image access. Check the registry service and retry the review.' } } as const;
      const retained = receiptId ? await retainedImages(receiptId) : undefined;
      const base = recipeFor(plan, registry, retained);
      if (receiptId && (!registry || !retained || !base)) return { blocker: { code: 'precondition_failed',
        message: 'Verify the exact acquired images in the spoke registry from the release receipt before deploying.' } } as const;
      if (!base || base.appId !== target.id) return;
      if (base.managedPostgres && !current.managedPostgres) {
        return { blocker: { code: 'unsupported_capability',
          message: 'Update the Server fleet to a release that supports managed PostgreSQL.' } } as const;
      }
      const scopedPull = Boolean(base.privateRegistryServices?.length);
      const exposed = base.services.some(service => service.privatePort);
      const suffix = scopedPull && exposed ? current.appIngressDomain : undefined;
      const recipe = suffix ? { ...base, appIngressDomain: suffix } : base;
      if (scopedPull) {
        if (!profileAvailable) return { blocker: { code: 'unsupported_capability',
          message: 'Update the Server fleet to a release that supports scoped private registry pulls.' } } as const;
        if (exposed && !suffix) return { blocker: { code: 'precondition_failed',
          message: 'Verify the fleet private DNS endpoint and certificate before placing this web app.' } } as const;
        const images = recipe.services.filter(service => recipe.privateRegistryServices?.includes(service.name)).map(service => service.image);
        if (await verifyRegistry?.(images) !== registry) return { blocker: { code: 'precondition_failed',
          message: 'The spoke registry could not verify the pinned private images. Check that their manifests and layers are available.' } } as const;
      } else if (current.desiredRelease.bundleDigest !== bundleDigest) return;
      const serving = await workload(grant, fleetAppWorkloadId(recipe));
      const candidates = serving?.placement.state !== 'blocked' && serving?.placement.runnerId
        ? current.candidates.filter(row => row.runnerId === serving.placement.runnerId) : current.candidates;
      return reviewFleetAppCandidates(recipe, { ...current, candidates }, revision, suffix,
        scopedPull ? { bundleDigest, profile: fleetRegistryProfile } : undefined);
    },
    async reviewRemoval(grant: Grant, infra: InfraPlan, previous: DeploymentReview, bundleDigest: string) {
      const recipe = fleetRecipeFor(scope, infra);
      const placement = previous.plan.serverFabricPlacement;
      if (!recipe || !placement) return;
      const [current, serving] = await Promise.all([capacity(grant, true), workload(grant, fleetAppWorkloadId(recipe))]);
      if (!current || serving?.operationId !== previous.plan.id || serving.placement.state !== 'verified' ||
          serving.removed || serving.verifiedServicePlanDigest !== placement.servicePlanDigest || !serving.placement.placementId) return;
      return reviewFleetRemovalPlacement(placement, current, serving.placement, bundleDigest);
    },
    async submitRemoval(grant: Grant, target: HostingTarget, review: DeploymentReview, infra: InfraPlan) {
      const recipe = fleetRecipeFor(scope, infra);
      const { id, digest, proposed, serverFabricPlacement: placement } = review.plan;
      const deployment = await store.readAppDeployment(id);
      if (!recipe || !deployment || deployment.action !== 'remove' || deployment.state !== 'applying' ||
          deployment.appId !== target.id || deployment.teamId !== scope.teamId || deployment.environment !== recipe.environment ||
          review.plan.action !== 'remove' || !proposed || !placement || placement.fabricId !== grant.fleet || target.serverOperation?.id !== id) return;
      const saved = await store.readWorkspaceReview(id, deployment.actorId);
      if (!saved?.approvalId || !saved.approvedAt || saved.digest !== digest) return;
      const previous = deployment.previous && await store.readAppDeployment(deployment.previous);
      if (!previous || previous.state !== 'succeeded' || previous.appId !== target.id || previous.teamId !== scope.teamId ||
          previous.environment !== deployment.environment) return;
      const predecessor = await store.readWorkspaceReview(previous.id, previous.actorId);
      const applied = predecessor?.document as DeploymentReview | undefined;
      const workloadId = fleetAppWorkloadId(recipe);
      const serving = await workload(grant, workloadId);
      if (serving?.operationId === id) return serving.placement.state !== 'blocked';
      if (!applied || serving?.operationId !== previous.id || serving.placement.state !== 'verified' ||
          !serving.placement.placementId || serving.verifiedServicePlanDigest !== placement.servicePlanDigest ||
          target.serverOperation.previous !== placement.servicePlanDigest || applied.plan.proposed?.digest !== proposed.digest) return;
      const offer: Model['SharedServerFleetOfferInput'] = { delegationId: grant.id, operationId: id, workloadId, planDigest: digest,
        servicePlanDigest: placement.servicePlanDigest, requirements: placement.resources, desiredPin: proposed,
        successor: { action: 'remove', placementId: serving.placement.placementId, predecessorPlanDigest: applied.plan.digest } };
      const signedApproval = signFleetTransport('approval', { fleetId: grant.fleet, delegationId: grant.id, delegationRevision: grant.revision,
        consumer: scope, consumerApi: api, operationId: id, approvalId: saved.approvalId, offerDigest: runnerDocumentDigest(offer),
        placementDigest: runnerDocumentDigest(placement), recipeDigest: placement.servicePlanDigest,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }, signingKey);
      return Boolean(await call<Model['Operation']>(grant, 'submitSharedServerFleetOffer', '/offers', { offer, placement, signedApproval }, id));
    },
    async submit(grant: Grant, target: HostingTarget, review: DeploymentReview, rollback: boolean) {
      const approved = await approvedRecipe(review.plan.id);
      const { id, digest, proposed, serverFabricPlacement: placement } = review.plan;
      if (!approved || !placement || !proposed || approved.review.plan.digest !== digest ||
          placement.fabricId !== grant.fleet || target.serverOperation?.id !== id) return;
      const { recipe, deployment } = approved;
      const workloadId = fleetAppWorkloadId(recipe);
      const current = await workload(grant, workloadId);
      if (current?.operationId === id) return current.placement.state !== 'blocked';
      const prior = deployment.previous ? await approvedRecipe(deployment.previous, true) : undefined;
      const predecessor = prior?.review.plan;
      if (predecessor && (!current?.placement.placementId || current.operationId !== predecessor.id ||
          current.verifiedServicePlanDigest !== target.serverOperation.previous) ||
          !predecessor && (target.serverOperation.previous || current &&
            (current.placement.state !== 'blocked' || !current.placement.placementId || current.verifiedServicePlanDigest))) return;
      const offer: Model['SharedServerFleetOfferInput'] = { delegationId: grant.id, operationId: id, workloadId, planDigest: digest,
        servicePlanDigest: placement.servicePlanDigest, requirements: placement.resources, desiredPin: proposed,
        ...(predecessor && current?.placement.placementId ? { successor: { action: rollback ? 'rollback' : 'update',
          placementId: current.placement.placementId, predecessorPlanDigest: predecessor.digest } } : {}) };
      const signedApproval = signFleetTransport('approval', { fleetId: grant.fleet, delegationId: grant.id, delegationRevision: grant.revision,
        consumer: scope, consumerApi: api, operationId: id, approvalId: approved.approvalId, offerDigest: runnerDocumentDigest(offer),
        placementDigest: runnerDocumentDigest(placement), recipeDigest: runnerDocumentDigest(recipe), expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }, signingKey);
      return Boolean(await call<Model['Operation']>(grant, 'submitSharedServerFleetOffer', '/offers', { offer, placement, recipe, signedApproval }, id));
    },
    async observe(grant: Grant, plan: InfraPlan, operation: string | undefined, probe: (origin: string, healthPath: string) => Promise<boolean>) {
      const preliminary = fleetRecipeFor(scope, plan);
      if (!preliminary) return;
      const status = await workload(grant, fleetAppWorkloadId(preliminary));
      if (!status || operation && status.operationId !== operation) return;
      if (status.removed && status.placement.state === 'verified' && !status.routes.length) return 'removed' as const;
      if (status.placement.state === 'blocked') {
        return operation && status.placement.placementId ? 'released' as const : undefined;
      }
      const saved = await approvedRecipe(status.operationId, true);
      const recipe = saved?.recipe ?? preliminary;
      if (recipe.releaseId !== preliminary.releaseId) return 'pending' as const;
      if (status.placement.state !== 'verified' || !status.placement.placementId ||
        status.verifiedServicePlanDigest !== runnerDocumentDigest(recipe)) return 'pending' as const;
      const publicService = recipe.services.find(service => service.privatePort);
      let hostname: string | undefined;
      if (publicService) {
        const route = status.routes[0];
        const found = route && URL.parse(route.origin);
        const suffix = found?.hostname.split('.').slice(1).join('.');
        if (!found || !suffix || route.https !== 'verified' || found.origin !== route.origin ||
          found.hostname !== fleetAppHostname(scope, recipe.appId, recipe.environment, suffix) ||
          !await probe(found.origin, publicService.healthPath ?? '/')) return 'pending' as const;
        hostname = found.hostname;
      }
      return fleetAppSnapshot(recipe, status.placement.placementId, status.operationId, new Date().toISOString(), hostname);
    },
  };
}
