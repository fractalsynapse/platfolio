import { InvalidCursor, paginateById, validateAgainst, validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import { sharedServiceDiscoveryPath, verifySharedServiceDiscovery, verifySharedServicePublication, verifySharedServiceWithdrawal,
  type SharedServiceQuery } from '@platfolio/workspaces/marketplace-enrollment';
import { projectServiceAdvertisement, ServiceAdvertisementSchema, type PublishedServiceAdvertisement } from '../../../packages/contracts/src/service-advertisements.ts';
import { bindOperatorReader } from './operator-reader.ts';
import { productProblem } from './product-problem.ts';
import { declaredParameters, operationPath, validateParameters, type Groups } from './public-operations.ts';

function select(advertisements: PublishedServiceAdvertisement[], { serviceId, capability, contractVersion, cursor, limit = 30 }: SharedServiceQuery,
  scope: unknown) {
  const items = advertisements.filter(({ advertisement: ad }) => (!serviceId || ad.serviceId === serviceId) &&
    (!capability || ad.capability === capability) && (!contractVersion || ad.version === contractVersion))
    .map((record) => ({ ...record, id: record.advertisement.serviceId })).sort((a, b) => a.id.localeCompare(b.id));
  return paginateById(items, limit, cursor, [scope, serviceId, capability, contractVersion, limit]);
}

export function bindSharedServiceBridge(contract: ProductContract, context: KernelContext, secret: string, origin: string) {
  const { store } = context;
  const directory = store.serviceAdvertisements;
  async function project({ advertisement, teamId }: PublishedServiceAdvertisement) {
    const service = projectServiceAdvertisement(advertisement);
    const profile = await store.readTeamPresentation(teamId);
    if (!profile?.public) return service;
    const team = await store.getTeam(teamId);
    if (!team.ok) return service;
    return { ...service, provider: { displayName: profile.displayName, public: true, handle: team.value.name } };
  }
  async function page(rows: PublishedServiceAdvertisement[], query: SharedServiceQuery, scope: unknown) {
    const { items, nextCursor } = select(rows, query, scope);
    return { items: await Promise.all(items.map(project)), ...(nextCursor ? { nextCursor } : {}) };
  }
  function operation(name: string, method: 'GET' | 'PUT' | 'DELETE', expectedPath: string) {
    const entry = contract.operations.get(name)!;
    const path = operationPath(contract.base, entry);
    if (entry.method !== method || path !== expectedPath || entry.installation !== 'hub' || !entry.security.includes('InstallationGrant')) {
      throw new Error('Shared-service bridge does not match its installation grant contract');
    }
    return { method, path, parameters: declaredParameters(contract.api, entry) };
  }
  const discover = operation('discoverSpokeSharedServices', 'GET', sharedServiceDiscoveryPath);
  const publish = operation('receiveSharedService', 'PUT', sharedServiceDiscoveryPath + '/:serviceId');
  const withdraw = operation('withdrawSharedService', 'DELETE', publish.path);
  const key = publish.parameters.find(({ name }) => name === 'Idempotency-Key')!;
  const bearer = (request: Request) => /^Bearer ([A-Za-z0-9_.-]+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  function reply(name: string, body: object) {
    if (!validateResponse(contract.api, name, 200, body).ok) return productProblem(503);
    return Response.json(body, { headers: { 'Cache-Control': 'no-store' } });
  }

  return {
    routes: [
      { method: discover.method, path: discover.path, async request(request: Request, raw: Groups) {
        const token = bearer(request);
        if (!token) return productProblem(401);
        const checked = validateParameters(contract.api, discover.parameters, raw);
        if (!checked.valid) return productProblem(400);
        const query: SharedServiceQuery = checked.input.query;
        const grant = verifySharedServiceDiscovery(secret, origin, token, query);
        if (!grant) return productProblem(401);
        try {
          const results = await directory.forEnrollment(grant);
          if (!results) return productProblem(404);
          return reply('discoverSpokeSharedServices', await page(results, query, ['shared-service-enrollment', grant.spokeId, grant.registryDigest]));
        } catch (error) { return productProblem(error instanceof InvalidCursor ? 400 : 503); }
      } },
      { method: publish.method, path: publish.path, async request(request: Request, raw: Groups) {
        const token = bearer(request);
        if (!token) return productProblem(401);
        const requestKey = request.headers.get('Idempotency-Key');
        const body: unknown = await request.json().catch(() => null);
        if (!requestKey || !validateAgainst(contract.api, key.schema, requestKey).ok ||
            !validateRequestBody(contract.api, 'receiveSharedService', body).ok) return productProblem(400);
        const input = ServiceAdvertisementSchema.safeParse(body);
        if (!input.success || input.data.serviceId !== raw.path.serviceId) return productProblem(422);
        const grant = verifySharedServicePublication(secret, origin, token, { ...input.data, requestKey });
        if (!grant) return productProblem(401);
        try {
          if (!await store.verifyMarketplaceCredential(grant.spokeId, grant.registryDigest)) return productProblem(404);
          const { releaseId } = input.data;
          if (releaseId && !(await store.readMarketplaceCatalogPublications()).some((row) => row.releaseId === releaseId &&
              row.visibility !== 'retired' && row.platform.variant === 'shared-service' && row.platform.publisherTeamId === grant.hubTeamId)) {
            return productProblem(422);
          }
          const result = await directory.publish(grant, input.data);
          if (result.status !== 'published') return productProblem(result.status === 'hidden' ? 404 : 409);
          return reply('receiveSharedService', projectServiceAdvertisement(result.advertisement));
        } catch { return productProblem(503); }
      } },
      { method: withdraw.method, path: withdraw.path, async request(request: Request, raw: Groups) {
        const token = bearer(request);
        if (!token) return productProblem(401);
        const checked = validateParameters(contract.api, withdraw.parameters.filter(({ in: location }) => location === 'path'), raw);
        if (!checked.valid) return productProblem(400);
        const serviceId = String(checked.input.path.serviceId);
        const requestKey = request.headers.get('Idempotency-Key');
        if (!requestKey || !validateAgainst(contract.api, key.schema, requestKey).ok) return productProblem(400);
        const grant = verifySharedServiceWithdrawal(secret, origin, token, { serviceId, requestKey });
        if (!grant) return productProblem(401);
        try {
          const advertisement = await directory.withdraw(grant, serviceId);
          return advertisement ? reply('withdrawSharedService', { ...projectServiceAdvertisement(advertisement), publicationState: 'retired' }) : productProblem(404);
        } catch { return productProblem(503); }
      } },
    ],
    readers: [
      bindOperatorReader(contract, context, 'discoverServices', async (personId, { query }) => {
        const memberships = await store.teamsForPerson(personId);
        const teamId = typeof query.teamId === 'string' ? query.teamId : undefined;
        if (teamId && !memberships.includes(teamId)) return { status: 404 };
        const teams = teamId ? [teamId] : [...memberships].sort();
        return { status: 200, body: await page(await directory.forTeams(teams), query, ['hub-shared-services', personId, teams]) };
      }),
      bindOperatorReader(contract, context, 'getService', async (personId, { path }) => {
        const rows = await directory.forTeams(await store.teamsForPerson(personId));
        const ad = rows.find(({ advertisement }) => advertisement.serviceId === path.serviceId);
        return ad ? { status: 200, body: await project(ad) } : { status: 404 };
      }),
    ],
  };
}
