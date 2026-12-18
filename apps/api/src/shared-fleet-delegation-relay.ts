import type { KeyObject } from 'node:crypto';
import { paginateById, validateAgainst, validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import { verifyMarketplaceExtension } from '@platfolio/workspaces/marketplace-enrollment';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import { acceptFleetDelegation, recordFleetDecision, verifyFleetDecision } from '../../../integrations/server/src/fleet/delegation.ts';
import type { readFleetWorkload } from '../../../integrations/server/src/fleet/shared-server-fleet.ts';
import { serverRunnerState } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import {
  fleetDelegationSigner, runnerDocumentDigest, runnerRawKey, verifyFleetDelegationDecision, type RunnerSchemas as Model,
} from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { productProblem } from './product-problem.ts';
import { declaredParameters, operationPath, validateParameters, type Groups } from './public-operations.ts';

const operations = ['listSharedServerFleetDelegationDecisions', 'recordSharedServerFleetDelegationDecision', 'getSharedServerFleetWorkload'] as const;
type ReadWorkload = typeof readFleetWorkload;
type Scope = Model['ServerRunnerIssuerScope'];
type Decision = Model['SharedServerFleetDelegationDecision'];
type Claims = Model['SharedServerFleetDelegationDecisionClaims'];
const localKey = (scope: Scope) => runnerDocumentDigest(scope);

export function bindSharedFleetDelegationRelay(contract: ProductContract, { store }: KernelContext,
  runtime: ReturnType<typeof runtimeIntegrations>, installationId: string, api: string, secret: string, key: KeyObject) {
  const state = serverRunnerState(store.serverRunners, installationId, api);
  const publicKey = runnerRawKey(key);
  const verified = (decision: Decision, expectedKey: string) => {
    const claims = verifyFleetDelegationDecision(decision.signedDecision, expectedKey);
    return validateAgainst(contract.api, { $ref: '#/components/schemas/SharedServerFleetDelegationDecisionClaims' }, claims).ok
      ? claims as Claims : undefined;
  };

  return operations.map(name => {
    const operation = contract.operations.get(name);
    if (!operation?.security.includes('InstallationGrant') || operation.contributionOwner !== '@platfolio/server') {
      throw new Error('Fleet delegation must use the reviewed installation bridge');
    }
    const path = operationPath(contract.base, operation);
    const method = name === operations[1] ? 'POST' : 'GET';
    const parameters = declaredParameters(contract.api, operation);
    const idempotency = parameters.find(parameter => parameter.in === 'header' && parameter.name === 'Idempotency-Key');
    return { method, path, async request(request: Request, groups: Groups) {
      if (request.method !== method) return productProblem(400);
      const token = /^Bearer ([A-Za-z0-9_.-]+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
      if (!token) return productProblem(401);
      const parsed = validateParameters(contract.api, parameters.filter(parameter => parameter.in !== 'header'), groups);
      if (!parsed.valid) return productProblem(400);
      const cursor = parsed.input.query.cursor as string | undefined;
      const raw = await request.text();
      const requestKey = request.headers.get('Idempotency-Key') ?? undefined;
      if (idempotency && !validateAgainst(contract.api, idempotency.schema, requestKey).ok || method === 'GET' && raw) return productProblem(400);
      const requestPath = new URL(request.url).pathname;
      const grant = verifyMarketplaceExtension(secret, api, token, { method, path: requestPath, cursor, requestKey, body: method === 'POST' ? raw : undefined });
      if (!grant) return productProblem(401);
      const { hubTeamId, spokeId, registryDigest } = grant;
      try {
        const source = await store.readMarketplaceLinkRevision(hubTeamId, spokeId);
        if (source !== registryDigest) return productProblem(404);
        const body = await runtime.use({ kind: 'team', teamId: hubTeamId }, '@platfolio/server', 'api', 'installation',
          async (binding, pin) => {
            const release = await store.runtimeIntegrations.release(pin.releaseId);
            if (!release?.evidence.manifest.platfolioIntegration.productContribution?.operationIds.includes(name)) return;
            if (name === 'getSharedServerFleetWorkload') {
              const managed = (await state.read(hubTeamId)).managed;
              const { fleetId, workloadId } = parsed.input.path as { fleetId: string; workloadId: string };
              const fleet = managed.sharedFleet;
              if (fleet?.id !== fleetId || fleet.activationRevision !== pin.revision) return { status: 404 } as const;
              const workload = fleet.workloads[workloadId];
              const approval = workload && managed.fleetDelegationRelay?.[runnerDocumentDigest([fleet.id, workload.delegationId])];
              const scope = workload?.consumer;
              const approved = scope && scope.installationRole === 'spoke' && scope.installationId === spokeId &&
                approval?.acceptance && !approval.revocation && approval.consumerLink === runnerDocumentDigest([scope, source]) &&
                fleet.delegations[workload.delegationId]?.state === 'active';
              if (!approved) return { status: 404 } as const;
              const read = (binding as { fleet?: { readFleetWorkload?: ReadWorkload } }).fleet?.readFleetWorkload;
              const found = read?.(fleet, scope, workloadId, Date.now());
              return found ? { status: 200, body: found } as const : { status: 404 } as const;
            }
            if (method === 'GET') {
              const managed = (await state.read(hubTeamId)).managed;
              const items = new Map<string, { id: string; decision: Decision; }>();
              function append(decision: Decision, claims: Claims) {
                if (claims.owner.installationId !== spokeId && claims.consumer.installationId !== spokeId) return;
                const order = claims.action === 'offer' ? '1' : claims.action === 'accept' ? '2' : '3';
                const id = claims.delegationId + '-' + order;
                items.set(id, { id, decision });
              }
              for (const decision of Object.values(managed.fleetDelegationOutbox ?? {})) {
                const claims = verified(decision, publicKey);
                if (claims && (claims.owner.installationRole !== 'hub' || claims.action === 'accept' ||
                    managed.fleetOfferLinkRevisions?.[claims.delegationId] === source)) append(decision, claims);
              }
              for (const row of Object.values(managed.fleetDelegationRelay ?? {})) {
                const { owner, consumer } = row.offer.claims;
                const scopedLink = owner.installationId === spokeId ? [owner, row.ownerLink] as const :
                  consumer.installationId === spokeId ? [consumer, row.consumerLink] as const : undefined;
                if (!scopedLink || runnerDocumentDigest([scopedLink[0], source]) !== scopedLink[1]) continue;
                for (const event of [row.offer, row.acceptance, row.revocation]) {
                  if (event) append(event.decision, event.claims);
                }
              }
              const page = paginateById([...items.values()].sort((left, right) => left.id.localeCompare(right.id)), 100, cursor,
                [name, spokeId, hubTeamId, source]);
              return { status: 200, body: { items: page.items.map(item => item.decision),
                ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}) } } as const;
            }
            const decision: Decision = JSON.parse(raw) as Decision;
            if (!validateRequestBody(contract.api, name, decision).ok) return { status: 400 } as const;
            const signerKey = fleetDelegationSigner(decision.signedDecision);
            const claims = signerKey && verified(decision, signerKey);
            if (!claims || !signerKey) return { status: 401 } as const;
            const sender = claims.action === 'accept' ? claims.consumer : claims.owner;
            if (sender.installationRole !== 'spoke' || sender.installationId !== spokeId) return { status: 403 } as const;
            async function participant(scope: Scope) {
              if (scope.installationRole === 'hub') {
                return scope.installationId === installationId && scope.teamId === hubTeamId
                  ? { scope, revision: localKey(scope), publicKey } : undefined;
              }
              const revision = await store.readMarketplaceLinkRevision(hubTeamId, scope.installationId);
              return revision ? { scope, revision, publicKey: scope.installationId === spokeId ? signerKey! : '' } : undefined;
            }
            const [owner, consumer] = await Promise.all([participant(claims.owner), participant(claims.consumer)]);
            if (!owner || !consumer) return { status: 404 } as const;
            const evidence = verifyFleetDecision(contract.api, decision, claims.action === 'accept' ? consumer : owner, api);
            if (!evidence) return { status: 403 } as const;
            return state.change(hubTeamId, undefined, ({ managed }) => {
              const journal = structuredClone(managed.fleetDelegationRelay ?? {});
              const rowKey = runnerDocumentDigest([claims.fleetId, claims.delegationId]);
              if (claims.action === 'accept' && owner.scope.installationRole === 'hub' &&
                  managed.fleetOfferLinkRevisions?.[claims.delegationId] !== source) return { status: 412 } as const;
              if (claims.action === 'accept' && !journal[rowKey] && owner.scope.installationRole === 'hub') {
                for (const offer of Object.values(managed.fleetDelegationOutbox ?? {})) {
                  const local = verifyFleetDecision(contract.api, offer, owner, api);
                  if (local?.claims.action === 'offer' && local.claims.delegationId === claims.delegationId) {
                    const sent = recordFleetDecision(journal, local, owner, consumer);
                    if (sent.status !== 200) return sent;
                    break;
                  }
                }
              }
              const recorded = recordFleetDecision(journal, evidence, owner, consumer);
              if (recorded.status !== 200) return recorded;
              const row = journal[rowKey]!;
              const fleet = managed.sharedFleet;
              if (claims.action === 'accept' && fleet?.id === claims.fleetId && owner.scope.installationRole === 'hub' && !row.revocation) {
                const accepted = acceptFleetDelegation(fleet, row, owner, consumer);
                if (accepted.status !== 200) return { status: 412 } as const;
              }
              if (consumer.scope.installationRole === 'hub') (managed.fleetDelegationInbox ??= {})[rowKey] = row;
              managed.fleetDelegationRelay = journal;
              return recorded;
            });
          });
        if (!body) return productProblem(404);
        if (!('body' in body)) return productProblem(body.status);
        if (!validateResponse(contract.api, name, body.status, body.body).ok) return productProblem(503);
        return Response.json(body.body, { status: body.status, headers: { 'Cache-Control': 'no-store' } });
      } catch (error) { return productProblem(error instanceof SyntaxError ? 400 : 503); }
    } };
  });
}
