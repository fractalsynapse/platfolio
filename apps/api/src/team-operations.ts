import { validateAgainst, validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { teamActivity, teamDirectory } from '@platfolio/teams';
import type { KernelContext } from '@platfolio/kernel';
import { identifyOperator } from './operator.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { productProblem } from './product-problem.ts';
import { declaredParameters, operationPath, type Groups } from './public-operations.ts';

type TeamCreate = components['schemas']['TeamCreate'];

export function bindTeamOperations(contract: ProductContract, context: KernelContext, installationId: string, siteOrigin: string) {
  const teams = teamDirectory(context.store);
  const activity = teamActivity(context.store, installationId, siteOrigin);
  const reads = {
    listTeams: (personId: string, { query }: Groups) => teams.list(personId, {
      ...(typeof query.limit === 'number' ? { limit: query.limit } : {}),
      ...(typeof query.cursor === 'string' ? { cursor: query.cursor } : {}),
    }),
    resolveTeam: (personId: string, { path }: Groups) => teams.get(personId, { slug: String(path.teamSlug) }),
    getTeam: (personId: string, { path }: Groups) => teams.get(personId, { id: String(path.teamId) }),
    async listActivity(personId: string, { path, query }: Groups) {
      const body = await activity(personId, String(path.teamId), {
        ...(typeof query.limit === 'number' ? { limit: query.limit } : {}),
        ...(typeof query.cursor === 'string' ? { cursor: query.cursor } : {}),
        ...(typeof query.type === 'string' ? { type: query.type } : {}),
      });
      return body ? { status: 200 as const, body } : { status: 404 as const };
    },
  };
  const { api, base } = contract;
  const routes = Object.entries(reads).map(([name, read]) => bindOperatorReader(contract, context, name, read));
  const create = contract.operations.get('createTeam');
  if (!create || create.method !== 'POST' || create.policy.capability !== 'teams:write') throw new Error('Expected a declared team creation');
  const idempotency = declaredParameters(api, create).find(({ name }) => name === 'Idempotency-Key');
  if (!idempotency) throw new Error('Team creation requires an idempotency key');

  return {
    routes,
    update: bindProtectedOperation(contract, context, 'updateTeam', ({ operator, path, headers, body }) =>
      teams.update(operator.person.id, String(path.teamId), body as components['schemas']['TeamSettings'],
        headers.get('Idempotency-Key')!, headers.get('If-Match')!)),
    create: {
      path: operationPath(base, create),
      async handle(request: Request) {
        try {
          const identity = await identifyOperator(context, request);
          if (identity.status !== 200) return productProblem(identity.status);
          const key = request.headers.get('Idempotency-Key');
          if (!key || !validateAgainst(api, idempotency.schema, key).ok) return productProblem(400, 'An idempotency key is required');
          const body: unknown = await request.json().catch(() => null);
          if (!validateRequestBody(api, create.operationId, body).ok) return productProblem(400, 'Check the team name and address');
          const result = await teams.create(identity.operator.person.id, body as TeamCreate, key);
          if (!('body' in result)) return productProblem(result.status, result.reason);
          if (!validateResponse(api, create.operationId, result.status, result.body).ok) return productProblem(503);
          return Response.json(result.body, { status: result.status, headers: {
            'Cache-Control': 'no-store', ...(result.location ? { Location: result.location } : {}),
          } });
        } catch {
          return productProblem(503, 'Platfolio could not create this team');
        }
      },
    },
  };
}
