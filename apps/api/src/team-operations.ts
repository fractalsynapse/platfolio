import { InvalidCursor, validateAgainst, validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { teamDirectory } from '@platfolio/teams';
import type { KernelContext } from '@platfolio/kernel';
import { identifyOperator } from './operator.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { describeProblem, productProblem } from './product-problem.ts';
import { declaredParameters, operationPath, validateParameters, type Groups } from './public-operations.ts';

type TeamCreate = components['schemas']['TeamCreate'];

export function bindTeamOperations(contract: ProductContract, context: KernelContext) {
  const teams = teamDirectory(context.store);
  const reads = {
    listTeams: (personId: string, { query }: Groups) => teams.list(personId, {
      ...(typeof query.limit === 'number' ? { limit: query.limit } : {}),
      ...(typeof query.cursor === 'string' ? { cursor: query.cursor } : {}),
    }),
    resolveTeam: (personId: string, { path }: Groups) => teams.get(personId, { slug: String(path.teamSlug) }),
    getTeam: (personId: string, { path }: Groups) => teams.get(personId, { id: String(path.teamId) }),
  };
  const { api, base } = contract;
  const routes = Object.entries(reads).map(([name, read]) => {
    const op = contract.operations.get(name);
    if (!op || op.method !== 'GET' || op.policy.capability !== 'teams:read') throw new Error('Expected a declared team read');
    const parameters = declaredParameters(api, op);
    return {
      name, path: operationPath(base, op),
      async read(personId: string, raw: Groups) {
        const checked = validateParameters(api, parameters, raw);
        if (!checked.valid) return { status: 400 as const, body: describeProblem(400, 'Check the ' + checked.name + ' parameter') };
        try {
          const result = await read(personId, checked.input);
          if (!('body' in result)) return { status: result.status, body: describeProblem(result.status, result.reason) };
          if (!validateResponse(api, op.operationId, result.status, result.body).ok) {
            return { status: 503 as const, body: describeProblem(503) };
          }
          return result;
        } catch (error) {
          return error instanceof InvalidCursor
            ? { status: 400 as const, body: describeProblem(400, 'Restart the team list from its first page') }
            : { status: 503 as const, body: describeProblem(503) };
        }
      },
    };
  });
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
