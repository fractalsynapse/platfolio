import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AppAccessGrantInspectionSchema, AppAccessWorkerReadSchema } from '../../../contracts/src/app-access-authority.ts';
import { appRecoveryPurpose } from '../../../contracts/src/app-recovery-handoff.ts';
import type { AppRecoveryWorker } from '../../../contracts/src/customer-hosting-commands.ts';
import type { customerOpenBao } from './customer-openbao.ts';
import type { customerAppAccessAuthority } from './customer-app-access-authority.ts';
import { applicationRealm, identityResponse, verifyRealmDiscovery } from './keycloak-application-realm.ts';
import { publicHttpsRequest } from './public-https.ts';

const credentials = z.strictObject({
  clientId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  clientSecret: z.string().min(24).max(180),
});
export type RecoveryGrant = z.infer<typeof credentials> & { issuer: string };
type Delegation = RecoveryGrant & { requestDigest: string };
type Receipt = { state: 'dispatching' | 'sent' | 'refused'; issuer: string; subject: string; revision: number };
type OpenBao = ReturnType<typeof customerOpenBao>;
type Vault = Pick<OpenBao, 'decryptHandoff' | 'publicKey'> & { identity: Pick<OpenBao['identity'], 'read' | 'write'> };

function recoverySlot(appId: string) { return 'app-recovery-' + appId; }

export async function retainManagedRecovery(vault: Vault['identity'], appId: string, environment: string, grant: RecoveryGrant) {
  const slot = recoverySlot(appId);
  const current = await vault.read<Delegation | { revoked: true }>('state', slot, environment);
  if (current.grant) return;
  const requestDigest = createHash('sha256').update(JSON.stringify([slot, environment, grant.issuer, grant.clientId])).digest('hex');
  await vault.write('state', slot, environment, { ...grant, requestDigest }, current.version);
}

export async function recoverySession(grant: RecoveryGrant, controlPlaneIssuer: string, request: typeof fetch) {
  const realm = applicationRealm(grant.issuer, controlPlaneIssuer);
  if (!realm || !await verifyRealmDiscovery(realm, request)) return;
  const reply = await identityResponse(await request(realm.token, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: grant.clientId, client_secret: grant.clientSecret }).toString(),
  }));
  const token = z.object({ access_token: z.string().regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/) }).safeParse(reply).data?.access_token;
  if (!token) return;
  const claims = z.object({ iss: z.string(), azp: z.string(), exp: z.number(),
    resource_access: z.object({ 'realm-management': z.object({ roles: z.array(z.string()) }) }) })
    .safeParse(JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8'))).data;
  const roles = claims?.resource_access['realm-management'].roles;
  if (!claims || claims.iss !== grant.issuer || claims.azp !== grant.clientId || claims.exp <= Date.now() / 1000 ||
      !roles?.includes('manage-users') || roles.some(role => !['manage-users', 'query-users', 'view-users'].includes(role))) return;
  const users = realm.clients.replace(/\/clients$/, '/users');
  const headers = { authorization: 'Bearer ' + token };
  return {
    async account(subject: string) {
      const profile = await identityResponse(await request(users + '/' + encodeURIComponent(subject), {
        headers, redirect: 'error', signal: AbortSignal.timeout(8000),
      }));
      return z.object({ id: z.string(), email: z.email(), emailVerified: z.literal(true), enabled: z.literal(true),
        serviceAccountClientId: z.string().optional() }).safeParse(profile).data;
    },
    async send(subject: string) {
      const response = await request(users + '/' + encodeURIComponent(subject) + '/execute-actions-email?lifespan=900', {
        method: 'PUT', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(['UPDATE_PASSWORD']),
      });
      await response.body?.cancel();
      return response.status === 204 ? 'sent' : response.status >= 400 && response.status < 500 ? 'refused' : undefined;
    },
  };
}

export function customerAppRecovery(vault: Vault, access: ReturnType<typeof customerAppAccessAuthority>,
  request = publicHttpsRequest(['GET', 'POST', 'PUT'])) {
  return async (input: AppRecoveryWorker) => {
    try {
      const { binding, deploymentId, mode } = input;
      const { target, environment, controlPlaneIssuer } = binding;
      const observed = AppAccessWorkerReadSchema.safeParse((await access(binding)).body).data;
      if (observed?.state !== 'observed') return { status: 409 } as const;
      const issuer = observed.issuer;
      const slot = recoverySlot(target.id);
      const saved = await vault.identity.read<Delegation | { revoked: true }>('state', slot, environment);
      const grant = saved.grant && 'issuer' in saved.grant && saved.grant.issuer === issuer ? saved.grant : undefined;
      const view = (state: 'ready' | 'unconfigured' | 'unavailable', revision = saved.version) => ({
        status: 200 as const, body: { state, issuer, revision, deploymentId, workerPublicKey: vault.publicKey },
      });
      if (mode === 'read') {
        if (!grant) return view('unconfigured');
        return view(await recoverySession(grant, controlPlaneIssuer, request).catch(() => undefined) ? 'ready' : 'unavailable');
      }
      if (mode === 'configure') {
        const purpose = appRecoveryPurpose({ teamId: target.teamId, appId: target.id, environment, deploymentId, requestKey: input.requestKey });
        const requestDigest = createHash('sha256').update(purpose).update(input.envelope).digest('hex');
        if (grant?.requestDigest === requestDigest) return view('ready');
        if (saved.version !== input.revision) return { status: 412 } as const;
        const { envelope } = input;
        function suppliedCredentials() {
          try { return credentials.safeParse(JSON.parse(vault.decryptHandoff(purpose, envelope))).data; }
          catch { return; }
        }
        const supplied = suppliedCredentials();
        if (!supplied) return { status: 422 } as const;
        const configured = { ...supplied, issuer, requestDigest };
        if (!await recoverySession(configured, controlPlaneIssuer, request).catch(() => undefined)) return { status: 422 } as const;
        await vault.identity.write('state', slot, environment, configured, saved.version);
        return view('ready', saved.version + 1);
      }
      if (mode === 'disconnect') {
        if (saved.version !== input.revision) return { status: 412 } as const;
        await vault.identity.write('state', slot, environment, { revoked: true }, saved.version);
        return view('unconfigured', saved.version + 1);
      }

      if (!grant || input.revision !== saved.version || input.issuer !== issuer) return { status: 412 } as const;
      const inspect = async () =>
        AppAccessGrantInspectionSchema.safeParse((await access(binding, { action: 'inspect_grant', id: input.grantId })).body).data;
      const inspected = await inspect();
      if (!inspected || inspected.revision !== input.grantRevision || inspected.grant.id !== input.grantId ||
          inspected.grant.status !== 'active' || !inspected.subject || inspected.hostingDeploymentId !== input.hostingDeploymentId) {
        return { status: 412 } as const;
      }
      const accountDigest = createHash('sha256').update(JSON.stringify([inspected.subject, inspected.grant.address])).digest('hex');
      if (accountDigest !== input.accountDigest) return { status: 412 } as const;
      const receiptSlot = slot + '-' + input.operationId;
      const receipt = await vault.identity.read<Receipt>('state', receiptSlot, environment);
      if (receipt.grant) {
        if (receipt.grant.issuer !== issuer || receipt.grant.subject !== inspected.subject || receipt.grant.revision !== input.revision) {
          return { status: 412 } as const;
        }
        return { status: 200, body: { outcome: receipt.grant.state === 'dispatching' ? 'unconfirmed' : receipt.grant.state } } as const;
      }
      if (Date.parse(input.approvedUntil) <= Date.now()) return { status: 412 } as const;
      const session = await recoverySession(grant, controlPlaneIssuer, request);
      const account = await session?.account(inspected.subject);
      if (!session || !account || account.id !== inspected.subject || account.serviceAccountClientId ||
          account.email.toLowerCase() !== inspected.grant.address.toLowerCase()) return { status: 422 } as const;
      const [fresh, latest] = await Promise.all([inspect(), vault.identity.read<Delegation>('state', slot, environment)]);
      if (!fresh || fresh.revision !== inspected.revision || fresh.grant.id !== inspected.grant.id || fresh.grant.status !== 'active' ||
          fresh.hostingDeploymentId !== inspected.hostingDeploymentId || fresh.subject !== inspected.subject ||
          fresh.grant.address !== inspected.grant.address || latest.version !== saved.version ||
          Date.parse(input.approvedUntil) <= Date.now()) return { status: 412 } as const;
      const dispatch: Receipt = { state: 'dispatching', issuer, subject: inspected.subject, revision: input.revision };
      // The issuer cannot deduplicate sends. A lost response leaves a receipt which prevents replay.
      await vault.identity.write('state', receiptSlot, environment, dispatch, receipt.version);
      const outcome = await session.send(inspected.subject).catch(() => undefined);
      if (outcome) await vault.identity.write('state', receiptSlot, environment, { ...dispatch, state: outcome }, receipt.version + 1);
      return { status: 200, body: { outcome: outcome ?? 'unconfirmed' } } as const;
    } catch {
      return { status: 503 } as const;
    }
  };
}
