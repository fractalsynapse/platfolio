import { currentIngressBinding, workspaceIngressProfile } from '../../../integrations/server/src/fleet/workspace-ingress.ts';
import { certificateRenewalAgent, observeCertificateRenewal, runnerCertificateAssignment } from '../../../integrations/server/src/fleet/certificate-renewals.ts';
import { challengeDiscoveredRunner, discoveryBinding, fleetEnrollmentPin, registerDiscoveredRunner, runnerFabric } from '../../../integrations/server/src/fleet/server-runner-discovery.ts';
import type { KeyObject } from 'node:crypto';
import { validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import {
  challengeManagedRunner, heartbeatManagedRunner, registerManagedRunner,
} from '../../../integrations/server/src/fleet/managed-server-runners.ts';
import {
  claimFabricPlacement, listFabricPlacementOffers, recordFabricPlacement,
} from '../../../integrations/server/src/fleet/server-fabric-placement.ts';
import { liveFabricBinding } from '../../../integrations/server/src/fleet/server-fabric-workspace.ts';
import type { serverRunnerState } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import {
  readInstallationRunnerProof, runnerDigest, runnerDiscoveryProtocol, signFabricAssignment, verifyRunnerProof, type RunnerSchemas as Model,
} from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { operationPath, type Groups } from './public-operations.ts';
import { productProblem } from './product-problem.ts';
import type { managedRunnerDns } from './managed-runner-dns.ts';
import type { ServerAdapter } from './server-runner-bridge.ts';

type Issuer = Omit<Model['ServerRunnerIssuerScope'], 'teamId'>;
type Bindings = {
  dns?: ReturnType<typeof managedRunnerDns>;
  observedDns?(teamId: string, runnerId: string): Promise<void>;
  useFleetEnrollment?<T>(teamId: string, pin: { releaseId: string; activationRevision?: number },
    action: () => Promise<T>): Promise<T | undefined>;
  teamForCredential(verifier: string): Promise<string | undefined>;
  workspacePlacement?: ServerAdapter;
};
const enrollmentOps = ['challengeServerRunnerProfileEnrollment', 'registerServerRunnerProfile'] as const;

export function managedRunnerBridge(contract: ProductContract, ledger: ReturnType<typeof serverRunnerState>,
  issuer: Issuer, api: string, signer: KeyObject, dependencies: Bindings, clock = Date.now) {
  const names = [...enrollmentOps, 'getServerRunnerProfileBinding', 'recordServerRunnerProfileHeartbeat',
    ...(dependencies.workspacePlacement ? ['listServerFabricPlacementOffers', 'claimServerFabricPlacement', 'recordServerFabricPlacementProgress'] as const : []),
    ...(dependencies.dns ? ['applyServerRunnerDnsChallenge' as const] : [])] as const;
  return names.map(name => {
    const op = contract.operations.get(name)!;
    const schema = contract.api.paths[op.path][op.method.toLowerCase()];
    const respond = (result: { status: number; body?: object }) => {
      if (!result.body) return productProblem(result.status as Parameters<typeof productProblem>[0]);
      if (!validateResponse(contract.api, name, result.status, result.body).ok) return productProblem(503);
      return Response.json(result.body, { status: result.status, headers: { 'Cache-Control': 'no-store' } });
    };
    return { method: op.method, path: operationPath(contract.base, op), async request(request: Request, params: Groups) {
      try {
        const token = request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_.-]+)$/i)?.[1];
        if (!token) return productProblem(401);
        const raw = await request.text();
        if (Buffer.byteLength(raw) > 16384) return productProblem(400);
        const body: unknown = raw ? JSON.parse(raw) : undefined;
        const requestKey = request.headers.get('Idempotency-Key') ?? undefined;
        if (op.method === 'POST' && name !== 'challengeServerRunnerProfileEnrollment' && (!requestKey || requestKey.length < 16 || requestKey.length > 160)) {
          return productProblem(400);
        }
        if (schema.requestBody ? !validateRequestBody(contract.api, name, body).ok : raw !== '') return productProblem(400);
        if (name === 'challengeServerRunnerProfileEnrollment' || name === 'registerServerRunnerProfile') {
          if (!/^[A-Za-z0-9_-]{43}$/.test(token) || Buffer.from(token, 'base64url').toString('base64url') !== token) return productProblem(401);
          const verifier = runnerDigest(token);
          const team = await dependencies.teamForCredential(verifier);
          if (!team) return productProblem(401);
          const pin = fleetEnrollmentPin((await ledger.read(team)).managed, verifier);
          const enroll = () => ledger.change(team, undefined, ({ managed }, now) => {
            if (name === 'registerServerRunnerProfile') {
              const proof = body as Model['ServerRunnerEnrollmentProof'];
              return registerDiscoveredRunner(managed, token, proof, requestKey!, now) ??
                registerManagedRunner(managed, token, proof, requestKey!, now);
            }
            return body && typeof body === 'object' && 'protocol' in body && body.protocol === runnerDiscoveryProtocol
              ? challengeDiscoveredRunner(managed, token, body as Model['ServerRunnerDiscoveryEnrollment'], now)
              : challengeManagedRunner(managed, token, body as Model['ServerRunnerProfileEnrollment'], now);
          });
          const result = pin ? await dependencies.useFleetEnrollment?.(team, pin, enroll) : await enroll();
          return respond(result ?? { status: 401 });
        }
        const compatibleRenewal = request.headers.get('user-agent') === certificateRenewalAgent;
        const now = clock();
        const proof = readInstallationRunnerProof(token, { method: op.method as 'GET' | 'POST', path: new URL(request.url).pathname, body: raw,
          ...(requestKey ? { requestKey } : {}) }, issuer, api, now);
        const runnerId = String(params.path.runnerId);
        if (!proof || proof.claims.sub !== runnerId) return productProblem(401);
        const { teamId, jti, exp, targetId, installProfileDigest } = proof.claims;
        const { managed: view } = await ledger.read(teamId);
        const row = view.runners[runnerId];
        const emerging = view.discovery.registrations[runnerId];
        const key = name === 'getServerRunnerProfileBinding' ? row?.key ?? emerging?.key : row?.key;
        if (!key || !verifyRunnerProof(proof, key)) return productProblem(401);
        if (name === 'applyServerRunnerDnsChallenge') {
          const input = body as Model['ServerRunnerDnsChallengeWrite'];
          if (input.installProfileDigest !== installProfileDigest) return productProblem(401);
          const allowed = await ledger.change(teamId, undefined, ({ managed, nonces }, at) => {
            const current = managed.runners[runnerId];
            const ingress = currentIngressBinding(managed, runnerId, installProfileDigest);
            const bindingMatches = current?.receipt.targetId === targetId && current.receipt.installProfileDigest === installProfileDigest ||
              ingress?.target.targetId === targetId;
            if (!current || current.key !== key || !bindingMatches || exp * 1000 <= at || Object.hasOwn(nonces, jti)) return false;
            nonces[jti] = exp * 1000;
            return true;
          });
          if (!allowed) return productProblem(401);
          return respond(await dependencies.dns!(teamId, runnerId, input, requestKey!, now));
        }
        const event = name === 'recordServerFabricPlacementProgress' ? body as Model['ServerFabricPlacementEvent'] : undefined;
        const selectedAdapter = name === 'listServerFabricPlacementOffers' || name === 'claimServerFabricPlacement'
          ? await dependencies.workspacePlacement?.(teamId) : undefined;
        const result = await ledger.change(teamId, undefined, ({ managed, nonces, jobs }, at): { status: number; body?: object } => {
          const current = managed.runners[runnerId];
          if (name === 'getServerRunnerProfileBinding') {
            const pending = managed.discovery.registrations[runnerId];
            const binding = discoveryBinding(managed, runnerId, installProfileDigest);
            if (binding && pending?.key === key && binding.targetId === targetId &&
                exp * 1000 > at && !Object.hasOwn(nonces, jti)) {
              nonces[jti] = exp * 1000;
              const profile = workspaceIngressProfile(managed, runnerId, signer, at);
              return { status: 200, body: profile ? { ...binding, pendingChangeProfile: profile } : binding };
            }
          }
          if (!current || current.key !== key || current.receipt.targetId !== targetId ||
              current.receipt.installProfileDigest !== installProfileDigest || exp * 1000 <= at || Object.hasOwn(nonces, jti)) return { status: 401 };
          nonces[jti] = exp * 1000;
          if (name === 'getServerRunnerProfileBinding') {
            const assignment = compatibleRenewal && runnerCertificateAssignment(managed, runnerId, at);
            const profile = workspaceIngressProfile(managed, runnerId, signer, at);
            return { status: 200, body: { ...current.receipt, ...(profile ? { pendingChangeProfile: profile } : {}), ...(assignment ? { certificateRenewalAssignment: assignment } : {}) } };
          }
          if (name === 'recordServerRunnerProfileHeartbeat') {
            const heartbeat = body as Model['ServerRunnerProfileHeartbeat'];
            const response = heartbeatManagedRunner(managed, runnerId, heartbeat, at);
            if (response.status === 200) observeCertificateRenewal(managed, runnerId, heartbeat, compatibleRenewal, at);
            return response;
          }
          if (current.receipt.state !== 'ready') return { status: 403 };
          const binding = liveFabricBinding(current, at);
          if (!binding) return { status: 412 };
          const placements = Object.fromEntries(Object.entries(managed.placements).filter(([, placement]) => placement.workspace &&
            (event || placement.attempt?.started || runnerFabric(managed, placement.review.fabricId)?.revision === placement.review.fabricRevision &&
              selectedAdapter?.digest === placement.review.integrationDigest && selectedAdapter.revision === placement.workspace.adapterRevision)));
          if (name === 'listServerFabricPlacementOffers') {
            return { status: 200, body: { items: listFabricPlacementOffers(placements, binding, at) } };
          }
          if (name === 'claimServerFabricPlacement') {
            const claim = claimFabricPlacement(placements, binding, body as Model['ServerFabricPlacementClaim'], requestKey!, at);
            return 'body' in claim ? { status: claim.status, body: { signedAssignment: signFabricAssignment(claim.body, signer) } } : claim;
          }
          // All workspace writes and verification go through the exact Server job and its typed readback.
          if (event?.state !== 'no_writes' || Object.values(placements).some(row => row.attempt?.assignment.id === event.assignmentId &&
              Object.hasOwn(jobs, row.attempt.assignment.placementId))) return { status: 409 };
          const update = recordFabricPlacement(placements, binding, event, false, at);
          return 'body' in update ? { status: update.status, body: { progress: update.body.progress,
            ...(update.body.assignment ? { renewedLease: { signedAssignment: signFabricAssignment(update.body.assignment, signer) } } : {}) } } : update;
        });
        if (name === 'recordServerRunnerProfileHeartbeat' && result?.status === 200) {
          await dependencies.observedDns?.(teamId, runnerId).catch(() => undefined);
        }
        return respond(result ?? { status: 401 });
      } catch (error) {
        return productProblem(error instanceof SyntaxError ? 400 : 503);
      }
    } };
  });
}
