import { createHash } from 'node:crypto';
import { ServiceRealmCredentialSchema, type ServiceIdentityProviderCommand } from '../packages/contracts/src/service-binding-peer.ts';
import { realmManagerPurpose } from '../packages/workspaces/src/recovery-crypto.ts';
import type { customerOpenBao } from './customer-openbao.ts';
import { applicationRealm, verifyRealmManager, type RealmManager } from './keycloak-application-realm.ts';
import { publicHttpsRequest } from './public-https.ts';

type SavedManager = RealmManager & { requestKey: string; requestDigest: string; verifiedAt: string; superseded: string[] };
export const realmManagerSlot = (appId: string) => 'realm-manager-' + appId;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export function customerIdentityProvider(team: string, vault: Pick<ReturnType<typeof customerOpenBao>, 'status' | 'publicKey' | 'identity' | 'decryptHandoff'>,
  request = publicHttpsRequest(['GET', 'POST']), now = Date.now) {
  const busy = new Set<string>();
  return async (input: ServiceIdentityProviderCommand) => {
    const { appId, environment, origin, deploymentId, controlPlaneIssuer } = input;
    if (input.teamId !== team || !origin.startsWith('https://') || new URL(origin).port) return { status: 404 } as const;
    const slot = realmManagerSlot(appId);
    const key = slot + '/' + environment;
    if (busy.has(key)) return { status: 409 } as const;
    busy.add(key);
    try {
      const summary = { origin, deploymentId };
      if (await vault.status() !== 'ready') return input.action === 'read'
        ? { status: 200, body: { ...summary, state: 'unavailable' as const } } as const : { status: 503 } as const;
      const placement = { ...summary, workerPublicKey: vault.publicKey };
      const saved = await vault.identity.read<SavedManager>('state', slot, environment);
      const manager = saved.grant;
      if (input.action === 'read') {
        if (!manager) return { status: 200, body: { ...placement, state: 'unconfigured' as const } } as const;
        const realm = applicationRealm(manager.issuer, controlPlaneIssuer);
        const available = realm?.origin === origin && await verifyRealmManager(manager, controlPlaneIssuer, request).catch(() => false);
        return { status: 200, body: { ...placement, state: available ? 'ready' as const : 'unavailable' as const, issuer: manager.issuer,
          ...(available ? { verifiedAt: new Date(now()).toISOString() } : {}) } } as const;
      }
      const realm = applicationRealm(origin + '/realms/' + input.realm, controlPlaneIssuer);
      if (!realm || (manager && manager.issuer !== realm.issuer)) return { status: 422 } as const;
      const requestKey = digest(input.requestKey);
      const purpose = realmManagerPurpose(input);
      const requestDigest = digest(purpose + '\0' + input.encryptedHandoff);
      if (manager?.superseded.includes(requestKey)) return { status: 409 } as const;
      if (manager?.requestKey === requestKey && manager.requestDigest !== requestDigest) return { status: 409 } as const;
      const replay = manager?.requestKey === requestKey;
      let credential;
      try {
        credential = replay ? manager : ServiceRealmCredentialSchema.safeParse(JSON.parse(
          vault.decryptHandoff(purpose, input.encryptedHandoff))).data;
      } catch { return { status: 422 } as const; }
      if (!credential) return { status: 422 } as const;
      const target = { clientId: credential.clientId, clientSecret: credential.clientSecret, issuer: realm.issuer };
      if (!await verifyRealmManager(target, controlPlaneIssuer, request).catch(() => false)) return { status: 422 } as const;
      const verifiedAt = replay ? manager.verifiedAt : new Date(now()).toISOString();
      if (!replay) {
        // Commit the replacement and the replay fence in one Vault revision.
        const next = { ...target, requestKey, requestDigest, verifiedAt,
          superseded: manager ? [...manager.superseded, manager.requestKey] : [] } satisfies SavedManager;
        await vault.identity.write('state', slot, environment, next, saved.version);
        if ((await vault.identity.read<SavedManager>('state', slot, environment)).grant?.requestDigest !== requestDigest) return { status: 503 } as const;
      }
      return { status: 200, body: { ...placement, state: 'ready' as const, issuer: realm.issuer,
        verifiedAt } } as const;
    } catch { return { status: 503 } as const; }
    finally { busy.delete(key); }
  };
}
