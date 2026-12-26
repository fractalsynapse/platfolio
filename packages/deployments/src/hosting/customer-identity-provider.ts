import { createHash } from 'node:crypto';
import { ServiceRealmCredentialSchema, type ServiceIdentityProviderCommand } from '../../../contracts/src/service-binding-peer.ts';
import { identityBootstrapSetting } from '../../../manifest/src/shared-identity-release.ts';
import { realmMailPurpose, realmManagerPurpose } from '../../../workspaces/src/recovery-crypto.ts';
import type { customerOpenBao } from './customer-openbao.ts';
import { applicationRealm, verifyRealmManager, type RealmManager } from './keycloak-application-realm.ts';
import { publicHttpsRequest } from './public-https.ts';
import { managedRealmIntent, provisionManagedKeycloakRealm, type ManagedRealmIntent } from './managed-keycloak-realm.ts';
import { recoverySession, type RecoveryGrant } from './customer-app-recovery.ts';
import { serviceRealmMail, type ManagedIdentityCommand } from './managed-identity-command.ts';

export type SavedManager = RealmManager & { requestKey: string; requestDigest: string; verifiedAt: string; superseded: string[]; recovery?: RecoveryGrant };
export const realmManagerSlot = (appId: string) => 'realm-manager-' + appId;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
type OpenBao = ReturnType<typeof customerOpenBao>;

export function customerIdentityProvider(team: string, vault: Pick<OpenBao, 'status' | 'publicKey' | 'identity' | 'decryptHandoff'> &
  Partial<Pick<OpenBao, 'appSecrets'>>, request = publicHttpsRequest(['GET', 'POST', 'PUT']), now = Date.now) {
  const busy = new Set<string>();
  return async (input: ServiceIdentityProviderCommand | ManagedIdentityCommand) => {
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
      const saved = await vault.identity.read<SavedManager>('state', slot, environment);
      const manager = saved.grant;
      const bootstrapUser = 'bootstrapUser' in input ? input.bootstrapUser : undefined;
      const password = bootstrapUser && new URL(controlPlaneIssuer).origin !== origin
        ? await vault.appSecrets?.read({ appId, environment, name: identityBootstrapSetting }, 'keycloak') : undefined;
      const placement = { ...summary, workerPublicKey: vault.publicKey, ...(password ? { canProvision: true } : {}),
        ...(manager?.recovery ? { managed: true } : {}) };
      const journalSlot = 'managed-realm-' + appId;
      if (input.action === 'read') {
        if (!manager) {
          const pending = password ? (await vault.identity.read<ManagedRealmIntent>('state', journalSlot, environment)).grant : undefined;
          const pendingRealm = pending && applicationRealm(pending.issuer, controlPlaneIssuer);
          return { status: 200, body: { ...placement, state: 'unconfigured' as const,
            ...(pendingRealm?.origin === origin ? { issuer: pendingRealm.issuer } : {}) } } as const;
        }
        const realm = applicationRealm(manager.issuer, controlPlaneIssuer);
        const available = realm?.origin === origin && await verifyRealmManager(manager, controlPlaneIssuer, request).catch(() => false);
        return { status: 200, body: { ...placement, state: available ? 'ready' as const : 'unavailable' as const, issuer: manager.issuer,
          ...(available ? { verifiedAt: new Date(now()).toISOString() } : {}) } } as const;
      }
      const realm = applicationRealm(origin + '/realms/' + input.realm, controlPlaneIssuer);
      if (!realm || (manager && manager.issuer !== realm.issuer)) return { status: 422 } as const;
      const requestKey = digest(input.requestKey);
      const purpose = input.action === 'configure' ? realmManagerPurpose(input) : realmMailPurpose(input);
      const requestDigest = digest(purpose + '\0' + (input.action === 'configure' ? input.encryptedHandoff : (input.smtpHandoff ?? '')));
      if (manager?.superseded.includes(requestKey)) return { status: 409 } as const;
      if (manager?.requestKey === requestKey && manager.requestDigest !== requestDigest) return { status: 409 } as const;
      const replay = manager?.requestKey === requestKey;
      let target: RealmManager | undefined = replay ? manager : undefined;
      let recovery = manager?.recovery;
      if (!replay && input.action === 'provision') {
        if (!password) return { status: 422 } as const;
        let mail;
        if (input.smtpHandoff) {
          try { mail = serviceRealmMail.parse(JSON.parse(vault.decryptHandoff(purpose, input.smtpHandoff))); }
          catch { return { status: 422 } as const; }
        }
        const prior = await vault.identity.read<ManagedRealmIntent>('state', journalSlot, environment);
        if (prior.grant && prior.grant.issuer !== realm.issuer) return { status: 409 } as const;
        const intent = prior.grant ?? managedRealmIntent(realm.issuer);
        try {
          await provisionManagedKeycloakRealm({ origin, realm: input.realm, user: input.bootstrapUser, password, intent,
            async beforeCreate() { if (!prior.grant) await vault.identity.write('state', journalSlot, environment, intent, prior.version); },
            ...(input.branded ? { branded: true } : {}),
            ...(mail ? { mail } : {}) }, request);
          if (!await recoverySession(intent.recovery, controlPlaneIssuer, request)) return { status: 422 } as const;
        } catch { return { status: 422 } as const; }
        target = intent.manager;
        recovery = intent.recovery;
      } else if (!replay && input.action === 'configure') {
        try {
          const credential = ServiceRealmCredentialSchema.parse(JSON.parse(vault.decryptHandoff(purpose, input.encryptedHandoff)));
          target = { ...credential, issuer: realm.issuer };
        } catch { return { status: 422 } as const; }
      }
      if (!target) return { status: 422 } as const;
      if (!await verifyRealmManager(target, controlPlaneIssuer, request).catch(() => false)) return { status: 422 } as const;
      const verifiedAt = replay ? manager.verifiedAt : new Date(now()).toISOString();
      if (!replay) {
        // Commit the replacement and the replay fence in one Vault revision.
        const next = { ...target, ...(recovery ? { recovery } : {}), requestKey, requestDigest, verifiedAt,
          superseded: manager ? [...manager.superseded, manager.requestKey] : [] } satisfies SavedManager;
        await vault.identity.write('state', slot, environment, next, saved.version);
        if ((await vault.identity.read<SavedManager>('state', slot, environment)).grant?.requestDigest !== requestDigest) return { status: 503 } as const;
      }
      return { status: 200, body: { ...placement, ...(recovery ? { managed: true } : {}), state: 'ready' as const, issuer: realm.issuer,
        verifiedAt } } as const;
    } catch { return { status: 503 } as const; }
    finally { busy.delete(key); }
  };
}
