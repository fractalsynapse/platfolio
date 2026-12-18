import type { KeyObject } from 'node:crypto';
import { validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import type { HostingTarget, InfraPlan } from '@platfolio/contracts';
import type { MarketplaceExtensionRequest } from '@platfolio/workspaces/marketplace-enrollment';
import type { DeploymentReview } from '../../../packages/deployments/src/deployment-reviews.ts';
import { fleetAppHostname } from '../../../integrations/server/src/fleet/app-recipe.ts';
import { fleetAppSnapshot, fleetAppWorkloadId, fleetRecipeFor, reviewFleetAppCandidates } from '../../../integrations/server/src/fleet/app-deployments.ts';
import type { ManagedServerRunners } from '../../../integrations/server/src/fleet/managed-server-runners.ts';
import { runnerDocumentDigest, signFleetTransport, type RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';

type Exchange = (input: MarketplaceExtensionRequest) => Promise<{ status: number; body?: unknown }>;
const equal = (left: unknown, right: unknown) => runnerDocumentDigest(left) === runnerDocumentDigest(right);

export function createDelegatedFleetApps(contract: ProductContract, { store }: KernelContext,
  scope: Model['ServerRunnerIssuerScope'], api: string, signingKey: KeyObject, exchange: Exchange) {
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
    const recipe = fleetRecipeFor(scope, review.providerPlan);
    const digest = recipe && runnerDocumentDigest(recipe);
    if (!recipe || review.plan.serverFabricPlacement?.servicePlanDigest !== digest || review.appIntegrations?.server?.planDigest !== digest) return;
    return { approvalId: saved.approvalId, recipe, review, deployment };
  }

  async function capacity(grant: Grant) {
    const data = await call<Model['DelegatedServerFleetCapacity']>(grant, 'getDelegatedServerFleetCapacity',
      '/delegations/' + encodeURIComponent(grant.id) + '/capacity');
    return data?.fleetId === grant.fleet && data.delegationRevision === grant.revision ? data : undefined;
  }

  return {
    grants, workload, approvedRecipe,
    async connection(managed: ManagedServerRunners, bundleDigest: string) {
      const [grant, other] = grants(managed);
      if (!grant || other) return;
      const view = await capacity(grant);
      return view?.desiredRelease.bundleDigest === bundleDigest ? grant.fleet : undefined;
    },
    async review(grant: Grant, target: HostingTarget, plan: InfraPlan, bundleDigest: string, revision: number) {
      const recipe = fleetRecipeFor(scope, plan);
      if (!recipe || recipe.appId !== target.id) return;
      const current = await capacity(grant);
      if (current?.desiredRelease.bundleDigest !== bundleDigest) return;
      const serving = await workload(grant, fleetAppWorkloadId(recipe));
      const candidates = serving?.placement.runnerId
        ? current.candidates.filter(row => row.runnerId === serving.placement.runnerId) : current.candidates;
      return reviewFleetAppCandidates(recipe, { ...current, candidates }, revision);
    },
    async submit(grant: Grant, target: HostingTarget, review: DeploymentReview, rollback: boolean) {
      const approved = await approvedRecipe(review.plan.id);
      const { id, digest, proposed, serverFabricPlacement: placement } = review.plan;
      if (!approved || !placement || !proposed || approved.review.plan.digest !== digest ||
          placement.fabricId !== grant.fleet || target.serverOperation?.id !== id) return;
      const { recipe, deployment } = approved;
      const workloadId = fleetAppWorkloadId(recipe);
      const current = await workload(grant, workloadId);
      if (current?.operationId === id) return true;
      const prior = deployment.previous ? await approvedRecipe(deployment.previous, true) : undefined;
      const predecessor = prior?.review.plan;
      if (predecessor && (!current?.placement.placementId || current.operationId !== predecessor.id ||
          current.verifiedServicePlanDigest !== target.serverOperation.previous) ||
          !predecessor && (target.serverOperation.previous || current)) return;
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
      const recipe = fleetRecipeFor(scope, plan);
      if (!recipe) return;
      const status = await workload(grant, fleetAppWorkloadId(recipe));
      if (!status || operation && status.operationId !== operation || status.placement.state === 'blocked') return;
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
