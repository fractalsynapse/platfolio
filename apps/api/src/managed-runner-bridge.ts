import type { KeyObject } from 'node:crypto';
import { validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import {
  challengeManagedRunner, heartbeatManagedRunner, registerManagedRunner,
  type ManagedServerRunners,
} from '../../../packages/workspaces/src/managed-server-runners.ts';
import {
  claimFabricPlacement, listFabricPlacementOffers, recordFabricPlacement,
} from '../../../packages/workspaces/src/server-fabric-placement.ts';
import type { serverRunnerState } from '../../../packages/workspaces/src/server-runner-state.ts';
import {
  readInstallationRunnerProof, runnerDigest, signFabricAssignment, verifyRunnerProof, type RunnerSchemas as Model,
} from '../../../packages/workspaces/src/server-runner-wire.ts';
import { operationPath, type Groups } from './public-operations.ts';
import { productProblem } from './product-problem.ts';
import type { managedRunnerDns } from './managed-runner-dns.ts';

type Issuer = Omit<Model['ServerRunnerIssuerScope'], 'teamId'>;
type Bindings = {
  dns?: ReturnType<typeof managedRunnerDns>;
  teamForCredential(verifier: string): Promise<string | undefined>;
  verifyPlacement?(event: Model['ServerFabricPlacementEvent'], runnerId: string, teamId: string): Promise<boolean>;
};
const enrollmentOps = ['challengeServerRunnerProfileEnrollment', 'registerServerRunnerProfile'] as const;

function liveBinding(runnerId: string, runner: ManagedServerRunners['runners'][string], now: number) {
  if (!runner.observed || !runner.receipt.bindingRevision || !runner.receiptEvidenceAt) return;
  return { id: runnerId, revision: runner.receipt.bindingRevision, fabricId: runner.target.fabricId,
    ready: runner.receipt.state === 'ready' && now - runner.receiptEvidenceAt < 90_000 &&
      Date.parse(runner.observed.tls.validUntil ?? '') > now, capacity: runner.observed.capacity };
}

export function managedRunnerBridge(contract: ProductContract, ledger: ReturnType<typeof serverRunnerState>,
  issuer: Issuer, api: string, signer: KeyObject, dependencies: Bindings, clock = Date.now) {
  const names = [...enrollmentOps, 'getServerRunnerProfileBinding', 'recordServerRunnerProfileHeartbeat',
    ...(dependencies.verifyPlacement ? ['listServerFabricPlacementOffers', 'claimServerFabricPlacement', 'recordServerFabricPlacementProgress'] as const : []),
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
          const team = await dependencies.teamForCredential(runnerDigest(token));
          if (!team) return productProblem(401);
          const result = await ledger.change(team, undefined, ({ managed }, now) => name === 'challengeServerRunnerProfileEnrollment'
            ? challengeManagedRunner(managed, token, body as Model['ServerRunnerProfileEnrollment'], now)
            : registerManagedRunner(managed, token, body as Model['ServerRunnerEnrollmentProof'], requestKey!, now));
          return respond(result ?? { status: 401 });
        }
        const now = clock();
        const proof = readInstallationRunnerProof(token, { method: op.method as 'GET' | 'POST', path: new URL(request.url).pathname, body: raw,
          ...(requestKey ? { requestKey } : {}) }, issuer, api, now);
        const runnerId = String(params.path.runnerId);
        if (!proof || proof.claims.sub !== runnerId) return productProblem(401);
        const { teamId, jti, exp, targetId, installProfileDigest } = proof.claims;
        const row = (await ledger.read(teamId)).managed.runners[runnerId];
        if (!row || !verifyRunnerProof(proof, row.key)) return productProblem(401);
        if (name === 'applyServerRunnerDnsChallenge') {
          const allowed = await ledger.change(teamId, undefined, ({ managed, nonces }, at) => {
            const current = managed.runners[runnerId];
            if (!current || current.key !== row.key || current.receipt.targetId !== targetId ||
                current.receipt.installProfileDigest !== installProfileDigest || exp * 1000 <= at || Object.hasOwn(nonces, jti)) return false;
            nonces[jti] = exp * 1000;
            return true;
          });
          if (!allowed) return productProblem(401);
          return respond(await dependencies.dns!(teamId, runnerId, body as Model['ServerRunnerDnsChallengeWrite'], requestKey!, now));
        }
        const event = name === 'recordServerFabricPlacementProgress' ? body as Model['ServerFabricPlacementEvent'] : undefined;
        const observed = event && ['cleaned_up', 'verified'].includes(event.state)
          ? await dependencies.verifyPlacement!(event, runnerId, teamId) : false;
        const result = await ledger.change(teamId, undefined, ({ managed, nonces }, at): { status: number; body?: object } => {
          const current = managed.runners[runnerId];
          if (!current || current.key !== row.key || current.receipt.targetId !== targetId ||
              current.receipt.installProfileDigest !== installProfileDigest || exp * 1000 <= at || Object.hasOwn(nonces, jti)) return { status: 401 };
          nonces[jti] = exp * 1000;
          if (name === 'getServerRunnerProfileBinding') return { status: 200, body: current.receipt };
          if (name === 'recordServerRunnerProfileHeartbeat') {
            return heartbeatManagedRunner(managed, runnerId, body as Model['ServerRunnerProfileHeartbeat'], at);
          }
          if (current.receipt.state !== 'ready') return { status: 403 };
          const binding = liveBinding(runnerId, current, at);
          if (!binding) return { status: 412 };
          if (name === 'listServerFabricPlacementOffers') {
            return { status: 200, body: { items: listFabricPlacementOffers(managed.placements, binding, at) } };
          }
          if (name === 'claimServerFabricPlacement') {
            const claim = claimFabricPlacement(managed.placements, binding, body as Model['ServerFabricPlacementClaim'], requestKey!, at);
            return 'body' in claim ? { status: claim.status, body: { signedAssignment: signFabricAssignment(claim.body, signer) } } : claim;
          }
          const update = recordFabricPlacement(managed.placements, binding, event!, observed, at);
          return 'body' in update ? { status: update.status, body: { progress: update.body.progress,
            ...(update.body.assignment ? { renewedLease: { signedAssignment: signFabricAssignment(update.body.assignment, signer) } } : {}) } } : update;
        });
        return respond(result ?? { status: 401 });
      } catch (error) {
        return productProblem(error instanceof SyntaxError ? 400 : 503);
      }
    } };
  });
}
