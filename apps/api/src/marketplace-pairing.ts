import { randomBytes } from 'node:crypto';
import { validateRequestBody, validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { KernelContext } from '@platfolio/kernel';
import { bootstrapDisclosureExpiry } from '@platfolio/workspaces/bootstrap';
import { marketplaceCredentialDigest, marketplaceEnrollmentPlacement, spokeMarketplaceEnrollment } from '@platfolio/workspaces/marketplace-enrollment';
import { marketplacePairingReview, pairingRegistration, verifyMarketplacePairing } from '../../../packages/contracts/src/marketplace-pairing.ts';
import { sealServiceBindingCredential } from '../../../packages/contracts/src/service-relay-crypto.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { productProblem } from './product-problem.ts';
import { operationPath, type Groups } from './public-operations.ts';

const minute = 60_000;
const code = () => randomBytes(32).toString('base64url');
function pairingId() {
  let result = code();
  while (!/^[A-Za-z0-9]/.test(result)) result = code();
  return result;
}

export function bindHubMarketplacePairing(contract: ProductContract, context: KernelContext, secret: string, origin: string) {
  const { store } = context;
  const repository = store.marketplacePairings;
  const review = (name: 'getMarketplacePairingReview' | 'approveMarketplacePairing') =>
    bindProtectedOperation(contract, context, name, async ({ operator, path, body }) => {
      const teamId = String(path.teamId);
      const member = await store.getTeamMember(teamId, operator.person.id);
      if (!operator.claims.emailVerified || !member.ok || member.value.role !== 'owner') return { status: 404 };
      const now = Date.now();
      const timestamp = new Date(now).toISOString();
      const row = await repository.read(String(path.pairingId), timestamp);
      if (!row || (row.approval && row.approval.teamId !== teamId)) return { status: 404 };
      const result = marketplacePairingReview(row, teamId);
      if (name === 'getMarketplacePairingReview') return { status: 200, body: result };
      const verifiedUntil = bootstrapDisclosureExpiry(operator.claims.authenticatedAt, now);
      if (!verifiedUntil) return { status: 403, reason: 'Confirm your hub sign-in before approving.' };
      if (result.reviewDigest !== (body as { reviewDigest: string }).reviewDigest) return { status: 409 };
      if (!row.approval && !await repository.approve(row.id, { teamId, actorId: operator.person.id, verifiedUntil }, timestamp)) {
        return { status: 409 };
      }
      return { status: 200, body: { ...result, state: row.sealedGrant ? 'connected' : 'approved' } };
    });

  let lastMinute = 0;
  let requests = 0;
  const bridge = (name: 'registerMarketplacePairing' | 'redeemMarketplacePairing') => {
    const operation = contract.operations.get(name)!;
    const reply = (status: 200 | 201, data: object) => validateResponse(contract.api, name, status, data).ok
      ? Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } }) : productProblem(503);
    return {
      path: operationPath(contract.base, operation), method: operation.method,
      async request(request: Request, { path }: Groups) {
        const now = Date.now();
        const timestamp = new Date(now).toISOString();
        const window = Math.floor(now / minute);
        if (window !== lastMinute) { lastMinute = window; requests = 0; }
        if (++requests > 300) return productProblem(429);
        const input: unknown = await request.json().catch(() => null);
        if (!validateRequestBody(contract.api, name, input).ok) return productProblem(400);
        try {
          if (name === 'registerMarketplacePairing') {
            const registration = pairingRegistration.safeParse(input);
            if (!registration.success) return productProblem(400);
            const challenge = { id: pairingId(), nonce: code(), expiresAt: new Date(now + 10 * minute).toISOString() };
            if (!await repository.register({ ...registration.data, ...challenge }, timestamp)) return productProblem(429);
            return reply(201, challenge);
          }
          if (!/^[A-Za-z0-9_-]{43}$/.test(String(path.pairingId))) return productProblem(404);
          const row = await repository.read(String(path.pairingId), timestamp);
          if (!row || !verifyMarketplacePairing(origin, row, (input as { signature: string }).signature)) return productProblem(404);
          if (!row.approval) return reply(200, { state: 'pending' });
          const { teamId, actorId, verifiedUntil } = row.approval;
          if (verifiedUntil <= timestamp) return productProblem(403);
          // The existing marketplace bridge uses a UUID intent ID. Bind it to the full challenge.
          const id = Buffer.from(row.id, 'base64url').subarray(0, 16).toString('hex');
          const intentId = id.replace(/^(........)(....)(....)(....)(............)$/, '$1-$2-$3-$4-$5');
          const placement = marketplaceEnrollmentPlacement(secret, { intentId, spokeId: row.spokeId, hubTeamId: teamId, actorId, hub: origin });
          const { credential } = spokeMarketplaceEnrollment(placement, origin);
          const encrypted = row.sealedGrant ?? await sealServiceBindingCredential({
            id: row.id, algorithm: 'x25519-sealed-box-v1', publicKey: row.encryptionPublicKey,
          }, { id: row.id, placement });
          const sealedGrant = await repository.redeem(row.id, { registryDigest: marketplaceCredentialDigest(credential), sealedGrant: encrypted, now: timestamp });
          return sealedGrant ? reply(200, { state: 'connected', sealedGrant }) : productProblem(409);
        } catch { return productProblem(503); }
      },
    };
  };
  return { browser: [review('getMarketplacePairingReview'), review('approveMarketplacePairing')],
    bridge: [bridge('registerMarketplacePairing'), bridge('redeemMarketplacePairing')] };
}
