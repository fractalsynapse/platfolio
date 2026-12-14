import type { components } from '../packages/api-contract/src/generated/product.d.ts';
import { newMarketplacePairingSigner, pairingChallenge, signMarketplacePairing,
  type PairingChallenge } from '../packages/contracts/src/marketplace-pairing.ts';
import { createServiceRelayKey, openServiceBindingCredential, type ServiceRelayKeyPair } from '../packages/contracts/src/service-relay-crypto.ts';
import { spokeMarketplaceEnrollment } from '../packages/workspaces/src/marketplace-enrollment.ts';
import type { customerOpenBao } from './customer-openbao.ts';

export type PendingMarketplacePairing = { challenge: PairingChallenge; signer: ReturnType<typeof newMarketplacePairingSigner>;
  encryption: ServiceRelayKeyPair };
type Vault = Pick<ReturnType<typeof customerOpenBao>, 'status' | 'readMarketplacePairing' | 'writeMarketplacePairing' |
  'readMarketplaceGrant' | 'writeMarketplaceGrant'>;
type Connection = components['schemas']['MarketplaceConnection'];

export function customerMarketplacePairing(options: {
  hub: string; hubSite: string; spokeId: string; workspaceName: string; vault: Vault; request?: typeof fetch;
}) {
  const { hub, hubSite, spokeId, workspaceName, vault, request = fetch } = options;
  const endpoint = '/api/v2/bridge/marketplace/pairings';
  const registered = async (suffix: string, body: object) => request(new URL(endpoint + suffix, hub), {
    method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
    redirect: 'error', signal: AbortSignal.timeout(6_000),
  });
  let polling: Promise<Connection['state'] | undefined> | undefined;
  async function refresh() {
    if (await vault.status() !== 'ready') return;
    const [pending, current] = await Promise.all([vault.readMarketplacePairing(), vault.readMarketplaceGrant()]);
    if (current.grant?.claimed && !current.grant.revokedBy) return;
    const saved = pending.pairing;
    if (!saved) return;
    const { challenge, signer, encryption } = saved;
    if (Date.parse(challenge.expiresAt) <= Date.now()) return 'failed' as const;
    const signature = signMarketplacePairing(hub, challenge, spokeId, signer.privateKey);
    const response = await registered('/' + encodeURIComponent(challenge.id) + '/redemption', { signature });
    if (response.status === 403 || response.status === 404 || response.status === 409) return 'failed' as const;
    if (!response.ok) return 'connecting' as const;
    const result = await response.json() as components['schemas']['MarketplacePairingRedemption'];
    if (result.state !== 'connected') return 'connecting' as const;
    const grant = await openServiceBindingCredential(result.sealedGrant, encryption) as { id?: string; placement?: string } | undefined;
    if (grant?.id !== challenge.id || typeof grant.placement !== 'string') return 'failed' as const;
    const placement = spokeMarketplaceEnrollment(grant.placement, hub);
    if (placement.spokeId !== spokeId) return 'failed' as const;
    await vault.writeMarketplaceGrant({ hub, installationId: spokeId, credential: placement.credential,
      claimed: true, independentPlacement: grant.placement }, current.version);
  }
  return {
    async start(): Promise<components['schemas']['BrowserFlow'] | undefined> {
      if (await vault.status() !== 'ready') return;
      const current = await vault.readMarketplaceGrant();
      if (current.grant?.claimed) return;
      const saved = await vault.readMarketplacePairing();
      let challenge = saved.pairing?.challenge;
      if (!challenge || Date.parse(challenge.expiresAt) <= Date.now()) {
        const signer = newMarketplacePairingSigner();
        const encryption = await createServiceRelayKey();
        const response = await registered('', { spokeId, workspaceName, signingPublicKey: signer.publicKey,
          encryptionPublicKey: encryption.public.publicKey });
        if (response.status !== 201) return;
        challenge = pairingChallenge.parse(await response.json());
        await vault.writeMarketplacePairing({ challenge, signer, encryption }, saved.version);
      }
      const destination = new URL('/dashboard', hubSite);
      destination.searchParams.set('marketplacePairing', challenge.id);
      return { id: challenge.id, expiresAt: challenge.expiresAt, href: destination.href };
    },
    state() {
      polling ??= refresh().catch(() => 'connecting' as const).finally(() => { polling = undefined; });
      return polling;
    },
  };
}
