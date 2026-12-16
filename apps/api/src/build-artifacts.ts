import { validateAgainst, validateRequestBody, validateResponse } from '@platfolio/api-contract';
import { readBoundedBody } from '@platfolio/api-contract/avatars';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { sourceBuilds } from '@platfolio/deployments/builds';
import { githubActionsIdentity, githubBuildTokenAssignment, matchesGithubBuildRun } from '../../control-plane/src/github-actions-identity.ts';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import type { Store } from '../../../packages/contracts/src/persistence.ts';
import { productProblem } from './product-problem.ts';
import { declaredParameters, operationPath } from './public-operations.ts';

export function bindBuildArtifacts(contract: ProductContract, origin: string,
  builds: ReturnType<typeof sourceBuilds>, keys: typeof fetch,
  scoped?: { teamId: string; store: Pick<Store, 'readAppBuild'>; runtime: ReturnType<typeof runtimeIntegrations> }) {
  const name = 'recordBuildArtifacts';
  const operation = contract.operations.get(name)!;
  const path = operationPath(contract.base, operation);
  if (operation.method !== 'POST' || operation.installation !== 'spoke' || !operation.security.includes('WorkerGrant')) {
    throw new Error('Build artifact ingress requires the private worker contract.');
  }
  const idempotency = declaredParameters(contract.api, operation).find(({ in: place, name }) =>
    place === 'header' && name === 'Idempotency-Key')!;
  const identity = githubActionsIdentity(keys);
  return {
    method: operation.method, path,
    async request(request: Request) {
      const token = request.headers.get('Authorization');
      if (!token?.startsWith('Bearer ')) return productProblem(401);
      const bearer = token.slice(7);
      // Use unverified claims only to locate the stored build and select its verifier.
      const assignment = githubBuildTokenAssignment(origin + path, bearer);
      if (!assignment) return productProblem(401);
      let matches = matchesGithubBuildRun;
      let claims;
      if (scoped) {
        const build = await scoped.store.readAppBuild(assignment.buildId);
        if (build?.teamId !== scoped.teamId || build.attempt !== assignment.attempt) return productProblem(401);
        const verified = await scoped.runtime.use({ kind: 'platform', teamId: build.teamId, platformId: build.appId },
          '@platfolio/github', 'api', 'workload-identity', async binding => {
            const adapter = binding as { verifier?: typeof githubActionsIdentity; matchesRun?: typeof matchesGithubBuildRun };
            if (!adapter.verifier || !adapter.matchesRun) return;
            return { claims: await adapter.verifier(keys).verify(bearer, assignment.audience), matches: adapter.matchesRun };
          }, build.githubBinding).catch(() => undefined);
        claims = verified?.claims;
        if (verified) matches = verified.matches;
      } else claims = await identity.verify(bearer, assignment.audience);
      if (!claims) return productProblem(401);
      const key = request.headers.get('Idempotency-Key');
      if (!key || !validateAgainst(contract.api, idempotency.schema, key).ok) return productProblem(400);
      let body: unknown;
      try {
        const bytes = await readBoundedBody(request.body, 64 * 1024);
        body = bytes && JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      } catch { return productProblem(400); }
      if (!validateRequestBody(contract.api, name, body).ok) return productProblem(400);
      try {
        const status = await builds.recordArtifacts(assignment, ({ source, runId, repositoryId }) =>
          runId !== undefined && repositoryId !== undefined && matches(claims, {
            repo: source.repository, workflow: source.workflow, commit: source.commit, ...(source.tag ? { ref: 'refs/tags/' + source.tag } : {}), runId, repositoryId: String(repositoryId),
          }), body as components['schemas']['RegistryPushEvidence'], key);
        if (status !== 200) return productProblem(status);
        const accepted = { accepted: true };
        return validateResponse(contract.api, name, 200, accepted).ok
          ? Response.json(accepted, { headers: { 'Cache-Control': 'no-store' } }) : productProblem(503);
      } catch { return productProblem(503); }
    },
  };
}
