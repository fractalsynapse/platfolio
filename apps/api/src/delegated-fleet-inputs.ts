import { validateAgainst, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import type { createDelegatedFleetApps } from './delegated-fleet-apps.ts';
import { productProblem } from './product-problem.ts';
import { serverRunnerState } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import { fleetAppWorkloadId } from '../../../integrations/server/src/fleet/app-deployments.ts';
import {
  readFleetRunnerProof, readFleetTransport, runnerDocumentDigest, verifyFabricAssignment, verifyRunnerProof, type RunnerSchemas as Model,
} from '../../../integrations/server/src/fleet/server-runner-wire.ts';

type Seal = (lease: Model['ServerFabricAssignment'], recipe: Model['SharedServerFleetAppRecipe'],
  input: Model['SharedServerFleetInputRequest']) => Promise<unknown>;
export type DelegatedInputRequest = { fleetId: string; runnerId: string; placementId: string; token: string; path: string; body: string;
  requestKey: string; authority: string; signedLease: string; input: Model['SharedServerFleetInputRequest'] };

export function bindDelegatedFleetInputs(contract: ProductContract, context: KernelContext, runtime: ReturnType<typeof runtimeIntegrations>,
  id: string, teamId: string, api: string, delegated: ReturnType<typeof createDelegatedFleetApps>, seal: Seal) {
  const state = serverRunnerState(context.store.serverRunners, id, api);
  return async (request: DelegatedInputRequest) => {
    const { fleetId, runnerId, placementId, token, path, body, requestKey, authority, signedLease, input } = request;
    const proof = readFleetRunnerProof(token, { method: 'POST', path, body, requestKey }, fleetId, runnerId, api, Date.now());
    if (!proof) return productProblem(401);
    const { managed } = await state.read(teamId);
    const grant = delegated.grants(managed).find(row => row.fleet === fleetId);
    if (!grant) return productProblem(404);
    const verified = readFleetTransport('inputs', authority, grant.ownerKey);
    const assignment = verifyFabricAssignment(signedLease, grant.ownerKey);
    if (!validateAgainst(contract.api, { $ref: '#/components/schemas/DelegatedServerFleetInputAuthorityClaims' }, verified).ok ||
      !validateAgainst(contract.api, { $ref: '#/components/schemas/ServerFabricAssignment' }, assignment).ok) return productProblem(401);
    const claims = verified as Model['DelegatedServerFleetInputAuthorityClaims'];
    const lease = assignment as Model['ServerFabricAssignment'];
    if (claims.audience !== api || claims.fleetId !== fleetId || claims.placementId !== placementId ||
        claims.runnerId !== runnerId || claims.runnerId !== lease.runnerId || claims.bindingRevision !== proof.claims.bindingRevision ||
        claims.bindingRevision !== lease.bindingRevision || claims.delegationId !== grant.id || claims.delegationRevision !== grant.revision ||
        claims.assignmentId !== lease.id || claims.operationId !== lease.operationId || lease.placementId !== placementId ||
        claims.servicePlanDigest !== lease.servicePlanDigest || claims.servicePlanDigest !== input.servicePlanDigest || lease.mode !== 'execute' ||
        claims.consumer.installationRole !== 'spoke' || claims.consumer.installationId !== id || claims.consumer.teamId !== teamId ||
        runnerDocumentDigest(claims.consumer) !== runnerDocumentDigest(lease.scope) ||
        Date.parse(claims.expiresAt) <= Date.now() || Date.parse(claims.expiresAt) > Date.parse(lease.expiresAt) ||
        !verifyRunnerProof(proof, claims.runnerPublicKey)) return productProblem(403);
    const saved = await delegated.approvedRecipe(lease.operationId);
    const subject = lease.subject;
    if (!saved || subject.kind !== 'app_environment' || saved.recipe.appId !== subject.appId ||
        saved.recipe.environment !== subject.environment || saved.recipe.releaseId !== subject.releaseId ||
        saved.review.plan.digest !== lease.planDigest || saved.review.plan.serverFabricPlacement?.fabricId !== fleetId ||
        runnerDocumentDigest(saved.recipe) !== claims.servicePlanDigest ||
        runnerDocumentDigest(input.inputRefs.toSorted()) !== runnerDocumentDigest(saved.recipe.inputs.map(ref => ref.ref).sort())) {
      return productProblem(412);
    }

    return await runtime.use({ kind: 'platform', teamId, platformId: saved.recipe.appId }, '@platfolio/server', 'api', 'installation',
      async (_, pin) => {
        if (saved.review.plan.serverFabricPlacement?.integrationDigest !== pin.bundleDigest) return productProblem(412);
        const release = await context.store.runtimeIntegrations.release(pin.releaseId);
        if (!release?.evidence.manifest.platfolioIntegration.productContribution?.operationIds.includes('resolveSharedServerFleetInputs')) {
          return productProblem(404);
        }
        async function isCurrent() {
          const status = await delegated.workload(grant!, fleetAppWorkloadId(saved!.recipe));
          const live = status?.inputLease;
          return status?.operationId === claims.operationId && status.placement.placementId === placementId &&
            live?.assignmentId === claims.assignmentId && live.runnerId === runnerId && live.bindingRevision === claims.bindingRevision &&
            live.servicePlanDigest === claims.servicePlanDigest && Date.parse(live.expiresAt) >= Date.parse(claims.expiresAt) &&
            Date.parse(claims.expiresAt) > Date.now();
        }
        if (!await isCurrent()) return productProblem(412);
        const nonce = 'delegated-input:' + proof.claims.jti;
        const replayKey = runnerDocumentDigest(['delegated-input', lease.id, requestKey]);
        const digest = runnerDocumentDigest(input);
        const reserved = await state.change(teamId, undefined, ({ managed, nonces, requests }, now) => {
          if (proof.claims.exp * 1000 <= now || nonces[nonce] || !delegated.grants(managed).some(row => row.id === grant.id && row.revision === grant.revision && row.ownerKey === grant.ownerKey)) {
            return { status: 401 } as const;
          }
          nonces[nonce] = proof.claims.exp * 1000;
          const previous = requests[replayKey];
          if (previous?.digest !== undefined && previous.digest !== digest) return { status: 409 } as const;
          requests[replayKey] ??= { digest, expiresAt: Date.parse(claims.expiresAt) };
          return { status: 200, reply: previous?.reply } as const;
        });
        if (!reserved || reserved.status !== 200) return productProblem(reserved?.status ?? 412);
        const response = reserved.reply ?? await seal({ ...lease, expiresAt: claims.expiresAt }, saved.recipe, input);
        if (!response || !validateResponse(contract.api, 'resolveSharedServerFleetInputs', 200, response).ok || !await isCurrent()) return productProblem(412);
        const published = await state.change(teamId, undefined, ({ managed, requests }, now) => {
          if (Date.parse(claims.expiresAt) <= now ||
              !delegated.grants(managed).some(row => row.id === grant.id && row.revision === grant.revision && row.ownerKey === grant.ownerKey)) return;
          const current = requests[replayKey];
          if (current?.digest !== digest) return;
          return current.reply ??= response;
        });
        return published ? Response.json(published, { headers: { 'Cache-Control': 'no-store' } }) : productProblem(412);
      }) ?? productProblem(404);
  };
}
