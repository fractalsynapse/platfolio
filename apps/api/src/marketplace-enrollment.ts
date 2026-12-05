import { validateAgainst, validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import { marketplaceCredentialDigest, marketplaceEnrollmentPath, verifyMarketplaceEnrollment } from '@platfolio/workspaces/marketplace-enrollment';
import { productProblem } from './product-problem.ts';
import { declaredParameters, operationPath } from './public-operations.ts';

export function bindMarketplaceEnrollment(contract: ProductContract, { store }: KernelContext, secret: string, origin: string) {
  const name = 'redeemEnrollment';
  const operation = contract.operations.get(name)!;
  const path = operationPath(contract.base, operation);
  if (path !== marketplaceEnrollmentPath || operation.method !== 'POST' || !operation.security.includes('InstallationGrant')) {
    throw new Error('Marketplace enrollment must match the installation bridge contract');
  }
  const idempotency = declaredParameters(contract.api, operation).find(({ in: place, name }) => place === 'header' && name === 'Idempotency-Key')!;
  return {
    method: operation.method, path,
    async request(request: Request) {
      const authorization = request.headers.get('authorization') ?? '';
      const grant = authorization.startsWith('Bearer ') && verifyMarketplaceEnrollment(secret, origin, authorization.slice(7));
      if (!grant) return productProblem(401);
      const body: unknown = await request.json().catch(() => null);
      if (!validateAgainst(contract.api, idempotency.schema, request.headers.get('Idempotency-Key')).ok ||
          !validateRequestBody(contract.api, name, body).ok) return productProblem(400);
      const { intentId, spokeId } = body as components['schemas']['HubEnrollment'];
      if (intentId !== (grant.reauthorizationId ?? grant.intentId) || spokeId !== grant.spokeId) return productProblem(403);
      try {
        const [row, review, owner] = await Promise.all([
          store.getInstallationJournal(grant.hubTeamId, grant.actorId, grant.intentId),
          store.readWorkspaceReview(grant.intentId, grant.actorId),
          store.getTeamMember(grant.hubTeamId, grant.actorId),
        ]);
        if (!row?.packageReleaseId || row.projectId !== spokeId || row.removedAt || row.state !== 'ready' ||
            !row.environments.some(({ name }) => name === 'production') || !review?.approvalId || review.teamId !== grant.hubTeamId) {
          return productProblem(404);
        }
        if (!grant.reauthorizationId && (!owner.ok || owner.value.role !== 'owner')) return productProblem(403);
        const linked = () => store.verifyMarketplaceCredential(spokeId, grant.registryDigest);
        if (!await linked()) {
          const now = new Date().toISOString();
          if (grant.reauthorizationId) {
            await store.redeemMarketplaceReauthorization({ id: grant.reauthorizationId, teamId: grant.hubTeamId,
              installationId: spokeId, registryDigest: grant.registryDigest, now });
          } else {
            const digest = marketplaceCredentialDigest('enrollment:' + grant.registryDigest);
            if (await store.issueMarketplaceEnrollment(grant.hubTeamId, spokeId, digest, grant.expiresAt)) {
              await store.redeemMarketplaceEnrollment(spokeId, digest, grant.registryDigest, now);
            }
          }
          if (!await linked()) return productProblem(409, 'The enrollment could not be verified. Retry from the original workspace.');
        }
        const data: components['schemas']['MarketplaceConnection'] = { state: 'connected', hubTeamId: grant.hubTeamId };
        if (!validateResponse(contract.api, name, 200, data).ok) return productProblem(503);
        return Response.json(data, { headers: { 'Cache-Control': 'no-store' } });
      } catch { return productProblem(503); }
    },
  };
}
