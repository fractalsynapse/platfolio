import type { KeyObject } from 'node:crypto';
import { validateAgainst, validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import {
  claimFleetOffer, fleetPeerConfiguration, fleetUpdateArtifact, issueFleetUpdate, listFleetOffers, observeFleetRunner, readFleetExecutionPlan, readFleetRecipe,
} from '../../../integrations/server/src/fleet/shared-server-fleet.ts';
import { stageNativeUpdateArtifact, type NativeUpdatePart } from '../../../integrations/server/src/fleet/native-update-artifact.ts';
import { serverRunnerState } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import {
  readFleetRunnerProof, runnerDigest, runnerDocumentDigest, runnerRawKey, signFabricAssignment, signFleetTransport, signFleetRoutes, signFleetUpdate, verifyFabricAssignment, verifyRunnerProof, type RunnerSchemas as Model,
} from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import type { DelegatedInputRequest } from './delegated-fleet-inputs.ts';
import { productProblem } from './product-problem.ts';
import { declaredParameters, operationPath, validateParameters, type Groups } from './public-operations.ts';
import { runnerIntegrationScope } from './server-native-release.ts';
import { matchesWorkspaceOwnerSetup } from './server-owner-setup.ts';

const artifactName = 'downloadSharedServerFleetUpdateArtifact' as const;
const names = ['getSharedServerFleetRunnerWork', 'claimSharedServerFleetWork', 'recordSharedServerFleetObservation', 'getSharedServerFleetExecutionPlan', 'readSharedServerFleetRecipe', 'resolveSharedServerFleetInputs', artifactName] as const;
type Name = typeof names[number];
type Handler = {
  listFleetOffers: typeof listFleetOffers;
  issueFleetUpdate: typeof issueFleetUpdate;
  fleetUpdateArtifact?: typeof fleetUpdateArtifact;
  fleetPeerConfiguration: typeof fleetPeerConfiguration;
  claimFleetOffer: typeof claimFleetOffer;
  observeFleetRunner: typeof observeFleetRunner;
  readFleetExecutionPlan: typeof readFleetExecutionPlan;
  readFleetRecipe: typeof readFleetRecipe;
};

export function sharedServerFleetBridge(contract: ProductContract, context: KernelContext,
  runtime: ReturnType<typeof runtimeIntegrations>, installationId: string, api: string, issuerKey: KeyObject,
  resolveInputs?: (lease: Model['ServerFabricAssignment'], recipe: Model['SharedServerFleetAppRecipe'],
    input: Model['SharedServerFleetInputRequest']) => Promise<unknown>, clock = Date.now,
  delegatedInputs?: (request: DelegatedInputRequest) => Promise<Response>,
  nativeArtifacts?: { publishers: Parameters<typeof stageNativeUpdateArtifact>[2]; request: typeof fetch }) {
  const store = context.store.serverRunners;
  const state = serverRunnerState(store, installationId, api, clock);
  return names.map(name => {
    const operation = contract.operations.get(name);
    if (!operation?.security.includes('ServerFleetRunnerProof') || operation.contributionOwner !== '@platfolio/server') {
      throw new Error('Shared fleet runner routes require the reviewed product contribution');
    }
    const method = operation.method;
    if (method !== 'GET' && method !== 'POST') throw new Error('Invalid shared fleet runner method');
    const parameters = declaredParameters(contract.api, operation);
    const leaseHeader = parameters.find(parameter => parameter.in === 'header' && parameter.name === 'Platfolio-Placement-Lease');
    if (['getSharedServerFleetExecutionPlan', 'readSharedServerFleetRecipe', 'resolveSharedServerFleetInputs'].includes(name) && !leaseHeader) throw new Error('The fleet plan route requires a signed lease');
    const authorityHeader = parameters.find(parameter => parameter.in === 'header' && parameter.name === 'Platfolio-Fleet-Input-Authority');
    const keyHeader = parameters.find(parameter => parameter.in === 'header' && parameter.name === 'Idempotency-Key');
    return { method, path: operationPath(contract.base, operation), async request(request: Request, groups: Groups) {
      try {
        const parametersResult = validateParameters(contract.api, parameters.filter(parameter => parameter.in !== 'header'), groups);
        if (!parametersResult.valid || request.method !== method) return productProblem(400);
        const token = /^Bearer ([A-Za-z0-9_.-]+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
        if (!token) return productProblem(401);
        const requestKey = request.headers.get('Idempotency-Key');
        if (keyHeader && !validateAgainst(contract.api, keyHeader.schema, requestKey).ok) return productProblem(400);
        const body = await request.text();
        const url = new URL(request.url);
        const { fleetId, runnerId } = parametersResult.input.path as { fleetId: string; runnerId: string };
        const payload: unknown = body ? JSON.parse(body) : undefined;
        if (method === 'GET' ? body !== '' : !validateRequestBody(contract.api, name, payload).ok) return productProblem(400);
        const authority = authorityHeader && request.headers.get(authorityHeader.name);
        if (authority) {
          const signedLease = leaseHeader && request.headers.get(leaseHeader.name);
          if (!delegatedInputs || !signedLease || !requestKey || !validateAgainst(contract.api, authorityHeader.schema, authority).ok ||
              !validateAgainst(contract.api, leaseHeader!.schema, signedLease).ok) return productProblem(403);
          return await delegatedInputs({ fleetId, runnerId, placementId: String(parametersResult.input.query.placementId),
            token, path: url.pathname + url.search, body, requestKey, authority, signedLease, input: payload as Model['SharedServerFleetInputRequest'] });
        }
        const proof = readFleetRunnerProof(token, { method, path: url.pathname + url.search, body,
          ...(requestKey ? { requestKey } : {}) }, fleetId, runnerId, api, clock());
        if (!proof) return productProblem(401);
        const team = await store.teamForCode(installationId, runnerDigest('fleet:' + fleetId));
        if (!team) return productProblem(404);
        const saved = (await state.read(team)).managed;
        const fleet = saved.sharedFleet;
        const row = saved.runners[runnerId];
        if (fleet?.id !== fleetId || !row || !verifyRunnerProof(proof, row.key)) return productProblem(401);
        let leasedPlan: { placementId: string; lease: Model['ServerFabricAssignment'] } | undefined;
        if (leaseHeader) {
          const envelope = request.headers.get(leaseHeader.name);
          if (!envelope || !validateAgainst(contract.api, leaseHeader.schema, envelope).ok) return productProblem(400);
          const lease = verifyFabricAssignment(envelope, runnerRawKey(issuerKey));
          if (!validateAgainst(contract.api, { $ref: '#/components/schemas/ServerFabricAssignment' }, lease).ok) return productProblem(401);
          leasedPlan = { placementId: String(parametersResult.input.query.placementId), lease: lease as Model['ServerFabricAssignment'] };
        }
        const outcome = await runtime.use(runnerIntegrationScope(fleet.owner), '@platfolio/server', 'api', 'installation', async (binding, pin) => {
          const release = await context.store.runtimeIntegrations.release(pin.releaseId);
          const operations = release?.evidence.manifest.platfolioIntegration.productContribution?.operationIds;
          // A reviewed predecessor predates the relay operation. Its existing
          // update assignments remain usable while the newer updater restores it.
          if (!operations?.includes(name) && !(name === artifactName && operations?.includes('getSharedServerFleetRunnerWork'))) return;
          const handlers = (binding as { fleet?: Handler }).fleet;
          if (!handlers) return;
          const inputDigest = runnerDigest(body);
          return state.change(team, undefined, (ledger, now) => {
            const { managed, nonces, requests } = ledger;
            const current = managed.sharedFleet;
            const runner = managed.runners[runnerId];
            const jti = 'fleet:' + proof.claims.jti;
            if (!current || current.id !== fleetId || !runner || runner.receipt.state === 'revoked' || runner.key !== row.key ||
                proof.claims.exp * 1000 <= now || proof.claims.bindingRevision !== runner.receipt.bindingRevision || nonces[jti]) {
              return { status: 401 } as const;
            }
            nonces[jti] = proof.claims.exp * 1000;
            if (current.activationRevision !== pin.revision) return { status: 412 } as const;
            if (name === artifactName) {
              const { assignmentId, digest, part } = parametersResult.input.path as { assignmentId: string; digest: string; part: NativeUpdatePart };
              const artifact = (handlers.fleetUpdateArtifact ?? fleetUpdateArtifact)(current, managed, runnerId, assignmentId, digest, now);
              return artifact ? { status: 200, artifact, part } as const : { status: 404 } as const;
            }
            const replayKey = requestKey && runnerDigest(JSON.stringify([name, runnerId, requestKey]));
            const previous = replayKey ? requests[replayKey] : undefined;
            if (previous) return previous.digest === inputDigest ? previous.reply as ReturnType<typeof dispatch> : { status: 409 } as const;
            if (name === 'recordSharedServerFleetObservation') {
              const observation = payload as Model['SharedServerFleetObservation'];
              if (observation.workspaceOwnerSetup) {
                const ids = new Set<string>();
                observation.workspaceOwnerSetup = observation.workspaceOwnerSetup.filter(evidence => {
                  if (ids.has(evidence.spokeId) ||
                      !matchesWorkspaceOwnerSetup(ledger, runnerId, proof.claims.bindingRevision, evidence, now)) return false;
                  ids.add(evidence.spokeId);
                  return true;
                });
              }
            }
            const response = leasedPlan
              ? name === 'getSharedServerFleetExecutionPlan'
                ? handlers.readFleetExecutionPlan(current, managed, runnerId, leasedPlan.placementId, leasedPlan.lease, now)
                : handlers.readFleetRecipe(current, managed, runnerId, leasedPlan.placementId, leasedPlan.lease, now)
              : dispatch(name, handlers, current, managed, runnerId, payload, requestKey, issuerKey, now);
            if (replayKey && 'body' in response && name === 'recordSharedServerFleetObservation') {
              requests[replayKey] = { digest: inputDigest, expiresAt: now + 15 * 60_000, reply: response };
            }
            return response;
          });
        });
        if (!outcome) return productProblem(404);
        if ('artifact' in outcome && outcome.artifact) {
          if (!nativeArtifacts) return productProblem(503);
          const artifact = await stageNativeUpdateArtifact(outcome.artifact, outcome.part, nativeArtifacts.publishers, nativeArtifacts.request);
          // Storage I/O can outlive the grant. Recheck the exact assignment and
          // runner binding before writing bytes to the connection.
          let stream: ReadableStream<Uint8Array> | undefined;
          try {
            const { managed } = await state.read(team);
            const { assignmentId, digest } = parametersResult.input.path as { assignmentId: string; digest: string };
            if (!managed.sharedFleet || managed.sharedFleet.activationRevision !== fleet.activationRevision ||
                !fleetUpdateArtifact(managed.sharedFleet, managed, runnerId, assignmentId, digest, clock())) return productProblem(412);
            stream = artifact.stream();
            return new Response(stream, { headers: {
              'Content-Type': 'application/octet-stream', 'Content-Length': String(artifact.size),
              'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
            } });
          } finally {
            if (!stream) await artifact.close();
          }
        }
        if (!('body' in outcome)) return productProblem(outcome.status);
        let reply: unknown = outcome.body;
        if (name === 'getSharedServerFleetExecutionPlan' && leasedPlan?.lease.subject.kind === 'app_environment') {
          const plan = outcome.body as Model['SharedServerFleetExecutionPlan'];
          const href = new URL(url.pathname.replace(/\/plan$/, '/recipe') + url.search, api);
          const lease = leasedPlan.lease;
          const workload = fleet.workloadOperations?.[lease.operationId];
          const consumerApi = workload?.execution?.consumerApi;
          let inputBroker: Model['SharedServerFleetExecutionPlan']['inputBroker'];
          if (consumerApi && workload && (plan.scopedInputRefs.length || plan.privateRegistryServices?.length)) {
            const delegation = fleet.delegations[workload.delegationId];
            if (!delegation || delegation.state !== 'active') return productProblem(412);
            const broker = new URL(url.pathname.replace(/\/plan$/, '/inputs') + url.search, consumerApi);
            const signedAuthority = signFleetTransport('inputs', { fleetId, delegationId: delegation.id, delegationRevision: delegation.revision,
              consumer: lease.scope, audience: consumerApi, operationId: lease.operationId, placementId: lease.placementId,
              assignmentId: lease.id, runnerId, runnerPublicKey: row.key, bindingRevision: lease.bindingRevision,
              servicePlanDigest: lease.servicePlanDigest, expiresAt: lease.expiresAt,
            }, issuerKey);
            inputBroker = { link: { rel: 'input-broker', href: broker.href }, signedAuthority };
          }
          reply = { ...plan, plan: { rel: 'execution-recipe', href: href.href }, ...(inputBroker ? { inputBroker } : {}) };
        }
        if (name === 'resolveSharedServerFleetInputs') {
          if (!leasedPlan || !resolveInputs || !('recipe' in outcome.body)) return productProblem(503);
          const { recipe, servicePlanDigest } = outcome.body;
          if (recipe.scope.installationId !== installationId || fleet.workloadOperations?.[leasedPlan.lease.operationId]?.execution?.consumerApi) {
            return productProblem(403);
          }
          const input = payload as Model['SharedServerFleetInputRequest'];
          if (input.privateRegistryServices?.length || input.servicePlanDigest !== servicePlanDigest ||
              runnerDocumentDigest([...input.inputRefs].sort()) !== runnerDocumentDigest(recipe.inputs.map(({ ref }) => ref).sort())) {
            return productProblem(422);
          }
          reply = await resolveInputs(leasedPlan.lease, recipe, input);
          if (!reply) return productProblem(412);
          const { managed } = await state.read(team);
          const active = managed.sharedFleet;
          if (!active || active.id !== fleetId ||
              readFleetRecipe(active, managed, runnerId, leasedPlan.placementId, leasedPlan.lease, clock()).status !== 200) return productProblem(412);
        }
        if (!validateResponse(contract.api, name, outcome.status, reply).ok) return productProblem(503);
        return Response.json(reply, { status: outcome.status, headers: { 'Cache-Control': 'no-store',
          ...(name === 'getSharedServerFleetRunnerWork' ? { 'Platfolio-Fleet-App-Removal': 'supported' } : {}) } });
      } catch (error) {
        return productProblem(error instanceof SyntaxError ? 400 : 503);
      }
    } };
  });
}

function dispatch(name: Name, handlers: Handler, fleet: Parameters<typeof listFleetOffers>[0],
  managed: Parameters<typeof listFleetOffers>[1], runnerId: string, payload: unknown, requestKey: string | null,
  issuerKey: KeyObject, now: number) {
  if (name === 'getSharedServerFleetRunnerWork') {
    const update = handlers.issueFleetUpdate(fleet, managed, runnerId, now);
    const routes = handlers.fleetPeerConfiguration?.(fleet, managed, runnerId, now);
    return { status: 200, body: { fleetRevision: fleet.revision, offers: handlers.listFleetOffers(fleet, managed, runnerId, now),
      ...(routes ? { routesRevision: routes.revision, signedRouteConfiguration: signFleetRoutes(routes, issuerKey) } : {}),
      ...(update ? { updateAssignment: signFleetUpdate(update, issuerKey) } : {}) } satisfies Model['SharedServerFleetRunnerWork'] } as const;
  }
  if (name === 'claimSharedServerFleetWork') {
    const result = handlers.claimFleetOffer(fleet, managed, runnerId, payload as Model['ServerFabricPlacementClaim'], requestKey!, now);
    return 'body' in result ? { status: result.status, body: { signedAssignment: signFabricAssignment(result.body, issuerKey) } } as const : result;
  }
  const observation = payload as Model['SharedServerFleetObservation'];
  const deploymentAttempt = observation.deployment && Object.values(fleet.placements)
    .find(row => row.attempt?.assignment.id === observation.deployment?.assignmentId);
  // The host executor reports Docker readback for the reviewed app recipe.
  const appRecipe = deploymentAttempt && fleet.workloadOperations?.[deploymentAttempt.operationId]?.execution?.recipe;
  const predecessor = deploymentAttempt?.predecessor;
  const removal = predecessor?.remove && fleet.placements[predecessor.operationId]?.verified &&
    observation.deployment?.state === 'verified';
  const verified = (Boolean(appRecipe) || removal === true) && observation.proxy.state === 'verified' &&
    (observation.deployment?.state === 'verified' || observation.deployment?.state === 'cleaned_up');
  const result = handlers.observeFleetRunner(fleet, managed, runnerId, observation, verified, now);
  if (!('body' in result)) return result;
  const { deployment, ...receipt } = result.body;
  const body: Model['SharedServerFleetObservationReceipt'] = { ...receipt,
    ...(deployment ? { deployment: { progress: deployment.progress,
      ...(deployment.assignment ? { renewedLease: { signedAssignment: signFabricAssignment(deployment.assignment, issuerKey) } } : {}) } } : {}),
  };
  return { status: 200, body } as const;
}
