import { createHash, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { z } from 'zod';

const key = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const pairingRegistration = z.strictObject({
  spokeId: z.uuid(), workspaceName: z.string().min(1).max(100), signingPublicKey: key, encryptionPublicKey: key,
});
export const pairingChallenge = z.strictObject({ id: z.string().regex(/^[A-Za-z0-9_-]{43}$/), nonce: key, expiresAt: z.iso.datetime() });
export type PairingRegistration = z.infer<typeof pairingRegistration>;
export type PairingChallenge = z.infer<typeof pairingChallenge>;
export type MarketplacePairing = PairingRegistration & PairingChallenge & {
  approval?: { teamId: string; actorId: string; verifiedUntil: string };
  sealedGrant?: string;
};
export interface MarketplacePairingStore {
  register(row: MarketplacePairing, now: string): Promise<boolean>;
  read(id: string, now: string): Promise<MarketplacePairing | undefined>;
  approve(id: string, approval: NonNullable<MarketplacePairing['approval']>, now: string): Promise<boolean>;
  redeem(id: string, input: { registryDigest: string; sealedGrant: string; now: string }): Promise<string | undefined>;
}

const hash = (parts: unknown) => 'sha256:' + createHash('sha256').update(JSON.stringify(parts)).digest('hex');

export function marketplacePairingReview(row: MarketplacePairing, hubTeamId: string) {
  return {
    id: row.id, workspaceName: row.workspaceName, spokeId: row.spokeId, hubTeamId, expiresAt: row.expiresAt,
    keyFingerprint: hash([row.signingPublicKey, row.encryptionPublicKey]),
    reviewDigest: hash([row.id, hubTeamId, row.spokeId, row.workspaceName, row.signingPublicKey, row.encryptionPublicKey, row.expiresAt]),
    state: row.sealedGrant ? 'connected' as const : row.approval ? 'approved' as const : 'pending' as const,
  };
}
function pairingMessage(hub: string, row: PairingChallenge, spokeId: string) {
  return Buffer.from(JSON.stringify(['platfolio-marketplace-pairing/v1', hub, row.id, row.nonce, spokeId, row.expiresAt]));
}
export function newMarketplacePairingSigner() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { publicKey: publicKey.export({ format: 'jwk' }).x!, privateKey: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString() };
}
export function signMarketplacePairing(hub: string, challenge: PairingChallenge, spokeId: string, privateKey: string) {
  return sign(null, pairingMessage(hub, challenge, spokeId), privateKey).toString('base64url');
}
export function verifyMarketplacePairing(hub: string, row: MarketplacePairing, signature: string) {
  try {
    const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: row.signingPublicKey }, format: 'jwk' });
    return verify(null, pairingMessage(hub, row, row.spokeId), key, Buffer.from(signature, 'base64url'));
  } catch { return false; }
}
