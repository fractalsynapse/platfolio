import type { KeyObject } from 'node:crypto';
import { validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import { claimFabricWorkspaceJob, liveFabricBinding, reportFabricWorkspaceJob, workspaceFabricRunner } from '../../../integrations/server/src/fleet/server-fabric-workspace.ts';
import { claimRunnerJob, reportRunnerJob } from '../../../integrations/server/src/fleet/server-runner-jobs.ts';
import { runnerHeartbeat, runnerReceipt, type serverRunnerState } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import { readInstallationRunnerProof, readRunnerProof, runnerDigest, signRunnerJob, verifyRunnerProof, type RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { operationPath, type Groups } from './public-operations.ts';
import { productProblem } from './product-problem.ts';

type Binding = { digest: string; revision: string };
export type ServerAdapter = (teamId: string) => Promise<Binding | undefined>;

export function serverRunnerBridge(contract: ProductContract, state: ReturnType<typeof serverRunnerState>, hubId: string, api: string,
  key: KeyObject, adapter: ServerAdapter, teamName: (team: string) => Promise<string | undefined>, clock = Date.now) {
  const names = ['challengeServerRunnerEnrollment', 'registerServerRunner', 'getServerRunnerEnrollmentStatus',
    'recordServerRunnerHeartbeat', 'claimServerRunnerJob', 'reportServerRunnerJob'] as const;
  const challenges = new Map<string, number>();
  return names.map(name => {
    const op = contract.operations.get(name)!;
    const reply = (outcome: { status: number; body?: object; reason?: string }) => {
      if (outcome.status === 204) return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
      if (!outcome.body) return productProblem(outcome.status as Parameters<typeof productProblem>[0], outcome.reason);
      if (!validateResponse(contract.api, name, outcome.status, outcome.body).ok) return productProblem(503);
      return Response.json(outcome.body, { status: outcome.status, headers: { 'Cache-Control': 'no-store' } });
    };
    return {
      method: op.method, path: operationPath(contract.base, op),
      async request(request: Request, params: Groups) {
        try {
          const token = request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_.-]+)$/i)?.[1];
          if (!token) return productProblem(401);
          const requestKey = request.headers.get('Idempotency-Key') ?? undefined;
          const requiresKey = !['challengeServerRunnerEnrollment', 'getServerRunnerEnrollmentStatus'].includes(name);
          if (requiresKey && (!requestKey || requestKey.length < 16 || requestKey.length > 160)) return productProblem(400);
          const body = await request.text();
          if (Buffer.byteLength(body) > 16384) return productProblem(400);
          const hasPayload = !['getServerRunnerEnrollmentStatus', 'claimServerRunnerJob'].includes(name);
          const payload: unknown = body && hasPayload ? JSON.parse(body) : undefined;
          if (hasPayload ? !validateRequestBody(contract.api, name, payload).ok : body !== '') return productProblem(400);
          if (name === 'challengeServerRunnerEnrollment' || name === 'registerServerRunner') {
            if (!/^[A-Za-z0-9_-]{43}$/.test(token) || Buffer.from(token, 'base64url').toString('base64url') !== token) return productProblem(401);
            if (name === 'registerServerRunner') return reply(await state.register(token, payload as Model['ServerRunnerEnrollmentProof'], requestKey!));
            const now = clock();
            for (const [id, until] of challenges) if (until <= now) challenges.delete(id);
            if (challenges.size >= 256) return productProblem(429);
            // Keep only a verifier in the process-local rate limiter.
            const verifier = runnerDigest(token);
            if (challenges.has(verifier)) return productProblem(429);
            challenges.set(verifier, now + 500);
            return reply(await state.challenge(token, payload as Model['ServerRunnerEnrollmentRequest'], teamName));
          }
          const target = { method: request.method as 'GET' | 'POST', path: new URL(request.url).pathname, body,
            ...(requestKey ? { requestKey } : {}) };
          const proof = readRunnerProof(token, target, hubId, api, clock());
          if (!proof && (name === 'claimServerRunnerJob' || name === 'reportServerRunnerJob')) {
            const installed = readInstallationRunnerProof(token, target, { installationId: hubId, installationRole: 'hub' }, api, clock());
            if (!installed) return productProblem(401);
            const { teamId, sub, targetId, installProfileDigest, exp, jti } = installed.claims;
            const row = (await state.read(teamId)).managed.runners[sub];
            if (!row || !verifyRunnerProof(installed, row.key)) return productProblem(401);
            const report = payload as Model['ServerRunnerJobReport'] | undefined;
            const active = !report || report.phase === 'started' ? await adapter(teamId) : undefined;
            const result = await state.change(teamId, undefined, (ledger, now): { status: number; body?: object } => {
              const current = ledger.managed.runners[sub];
              if (!current || current.key !== row.key || current.receipt.targetId !== targetId ||
                  current.receipt.installProfileDigest !== installProfileDigest || exp * 1000 <= now || Object.hasOwn(ledger.nonces, jti)) {
                return { status: 401 };
              }
              ledger.nonces[jti] = exp * 1000;
              const binding = liveFabricBinding(current, now);
              const runner = workspaceFabricRunner(current, now);
              if (!binding || !runner) return { status: 403 };
              if (report) {
                const jobId = String(params.path.jobId);
                const job = ledger.jobs[jobId];
                if (job?.fabricPlacement) return reportFabricWorkspaceJob(ledger, binding, runner, jobId, report, active, requestKey!, now);
                const original = job && ledger.jobs[job.intent.reviewed.placement.placementId];
                if (!original?.fabricPlacement || original.state !== 'succeeded' || original.intent.spokeId !== job?.intent.spokeId ||
                    original.intent.runnerId !== runner.id) return { status: 404 };
                return reportRunnerJob(ledger, runner, jobId, report, active, requestKey!, now);
              }
              const assigned = [...Object.values(ledger.managed.placements), ...Object.values(ledger.managed.sharedFleet?.placements ?? {})]
                .some(row => row.workspace && row.attempt && row.attempt.assignment.id === requestKey &&
                row.attempt.assignment.runnerId === sub);
              const claim = assigned ? claimFabricWorkspaceJob(ledger, runner, active, requestKey!, now) :
                claimRunnerJob(ledger, runner, active, requestKey!, now);
              return 'body' in claim ? { status: 200, body: { signedJob: signRunnerJob(claim.body, key) } } : claim;
            });
            return reply(result ?? { status: 401 });
          }
          if (!proof) return productProblem(401);
          const team = proof.claims.teamId;
          const row = (await state.read(team)).runners[proof.claims.sub];
          if (!row || !verifyRunnerProof(proof, row.key)) return productProblem(401);
          if (name === 'getServerRunnerEnrollmentStatus') return reply(await state.authenticated(team, proof, row.key,
            (_ledger, binding) => ({ status: 200, body: runnerReceipt(binding) })));
          const active = name === 'claimServerRunnerJob' || name === 'reportServerRunnerJob' && (payload as Model['ServerRunnerJobReport']).phase === 'started'
            ? await adapter(team) : undefined;
          const result = await state.authenticated(team, proof, row.key, (ledger, binding, now): { status: number; body?: object; reason?: string } => {
            if (!binding.runner || binding.runner.state === 'revoked') return { status: 403 };
            if (name === 'recordServerRunnerHeartbeat') {
              return runnerHeartbeat(ledger, binding, payload as Model['ServerRunnerHeartbeat'], requestKey!, now);
            }
            if (name === 'claimServerRunnerJob') {
              const claim = claimRunnerJob(ledger, binding.runner, active, requestKey!, now);
              return 'body' in claim ? { status: 200, body: { signedJob: signRunnerJob(claim.body, key) } } : claim;
            }
            return reportRunnerJob(ledger, binding.runner, String(params.path.jobId), payload as Model['ServerRunnerJobReport'],
              active, requestKey!, now);
          });
          return reply(result);
        } catch (error) {
          return error instanceof SyntaxError ? productProblem(400) : productProblem(503);
        }
      },
    };
  });
}
