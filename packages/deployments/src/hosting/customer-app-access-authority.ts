import { randomBytes } from 'node:crypto';
import { readBoundedBody } from '../../../api-contract/src/avatars.ts';
import { AppAccessAuthorityStateSchema, AppAccessDeliveryClaimSchema, AppAccessDependencyCredentialSchema, AppAccessEnrollmentObservationSchema, AppAccessGrantErrorSchema, AppAccessGrantObservationSchema, AppAccessGrantPageSchema,
  AppAccessInviteResultSchema, appAccessAuthorityPath, appAccessAuthoritySignature, appAccessProofHeader,
  appAccessWindowMs, verifyAppAccessAuthoritySignature, type AppAccessGrantIntent } from '../../../contracts/src/app-access-authority.ts';
import type { AppAccessWorkerCommand, ProvisionedAppAccessWorker } from '../../../contracts/src/customer-hosting-commands.ts';
import { bindingCallback, ServiceBindingCredentialSchema } from '../../../contracts/src/service-binding-peer.ts';
import type { privateRailwayExecution } from './private-railway-execution.ts';
import type { customerOpenBao } from './customer-openbao.ts';
import { customerBindingScope, type BindingCheckpoint } from './customer-binding-transport.ts';
import { publicHttpsRequest } from './public-https.ts';
import { applicationRealm, realmRegistrationAvailable } from './keycloak-application-realm.ts';

type Vault = ReturnType<typeof customerOpenBao>;
type AccessVault = { identity: Pick<Vault['identity'], 'read'>; dependency?: Vault['dependency'] };

export function customerAppAccessAuthority(teamId: string, vault: AccessVault,
  verifyHosting: ReturnType<typeof privateRailwayExecution>['observeIdentity'], request = publicHttpsRequest(['GET', 'POST']), now = Date.now) {
  return async (input: AppAccessWorkerCommand | ProvisionedAppAccessWorker, intent?: AppAccessGrantIntent, expectedHostingDeploymentId?: string) => {
    const { target, environment, callback, controlPlaneIssuer } = input;
    const redirect = bindingCallback(callback);
    if (target.teamId !== teamId || redirect?.protocol !== 'https:') return { status: 404 } as const;
    try {
      let credential: { issuer: string; clientId: string; key: string };
      let requiredInputs: string[] | undefined;
      if ('dependencyId' in input) {
        const saved = await vault.dependency?.('oidc@1', { appId: target.id, environment, id: input.dependencyId }).read();
        const grant = saved?.grant;
        const checkpoint = grant && typeof grant === 'object' && 'verified' in grant && grant.verified === true && 'access' in grant
          ? AppAccessDependencyCredentialSchema.safeParse(grant.access).data : undefined;
        if (!checkpoint || checkpoint.callback !== callback) return { status: 409 } as const;
        credential = checkpoint;
        requiredInputs = input.requiredInputs;
      } else {
        const { requestId } = input;
        const [checkpoint, saved] = await Promise.all([vault.identity.read<BindingCheckpoint>('state', requestId, environment),
          vault.identity.read<unknown>('clients', requestId, environment)]);
        const placed = ServiceBindingCredentialSchema.shape.configuration.safeParse(saved.grant).data;
        if (!placed || !checkpoint.grant || checkpoint.grant.scope !== customerBindingScope(input) ||
            checkpoint.grant.state !== 'placed' || checkpoint.grant.clientId !== placed.OIDC_CLIENT_ID ||
            placed.OIDC_REDIRECT_URI !== callback) return { status: 409 } as const;
        credential = { issuer: placed.OIDC_ISSUER, clientId: placed.OIDC_CLIENT_ID, key: placed.OIDC_CLIENT_SECRET };
      }
      const realm = applicationRealm(credential.issuer, controlPlaneIssuer);
      if (!realm) return { status: 409 } as const;
      const observe = () => verifyHosting(target, environment, callback, requiredInputs);
      const current = await observe();
      if ('dependencyId' in input && current !== input.hostingDeploymentId) return { status: 409 } as const;
      if ((intent?.action === 'revoke_grant' || intent?.action === 'change_enrollment') &&
          (!expectedHostingDeploymentId || current !== expectedHostingDeploymentId)) return { status: 409 } as const;
      const registrationRelevant = intent?.action === 'inspect_enrollment' || intent?.action === 'change_enrollment' && intent.mode === 'public';
      const issuerSupportsRegistration = registrationRelevant && await realmRegistrationAvailable(realm, request).catch(() => false);
      if (intent?.action === 'change_enrollment' && intent.mode === 'public' && !issuerSupportsRegistration) {
        return { status: 200, body: { error: 'unsupported' } } as const;
      }
      const binding = { issuer: credential.issuer, clientId: credential.clientId, callback };
      const attempt = { ...(intent ?? { action: 'read' }), nonce: randomBytes(32).toString('base64url'),
        expiresAt: new Date(now() + appAccessWindowMs).toISOString() };
      const body = JSON.stringify(attempt);
      const response = await request(new URL(appAccessAuthorityPath, redirect).href, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { 'content-type': 'application/json', [appAccessProofHeader]: appAccessAuthoritySignature(credential.key, binding, attempt, 'request', body) },
        body,
      });
      if (!response.ok || response.redirected || response.headers.get('content-type')?.split(';')[0] !== 'application/json') {
        await response.body?.cancel();
        return !intent && response.status === 404 && !response.redirected && current === await observe()
          ? { status: 200, body: { state: 'unsupported', issuer: binding.issuer } } as const
          : { status: 503 } as const;
      }
      const bytes = await readBoundedBody(response.body, 16_384);
      if (!bytes) return { status: 503 } as const;
      const payload = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      const confirmed = verifyAppAccessAuthoritySignature(credential.key, binding, attempt, 'response', payload,
        response.headers.get(appAccessProofHeader), now());
      if (!confirmed || current !== await observe()) return { status: 503 } as const;
      const result: unknown = JSON.parse(payload);
      if (!intent) {
        const policy = AppAccessAuthorityStateSchema.safeParse(result).data;
        return policy ? { status: 200, body: { state: 'observed', issuer: binding.issuer, policy } } as const : { status: 503 } as const;
      }
      if (intent.action === 'inspect_grant' || intent.action === 'revoke_grant') {
        const observation = AppAccessGrantObservationSchema.safeParse(result).data;
        if (observation) return { status: 200, body: { ...observation, hostingDeploymentId: current } } as const;
        const error = AppAccessGrantErrorSchema.safeParse(result).data;
        return error ? { status: 200, body: error } as const : { status: 503 } as const;
      }
      if (intent.action === 'inspect_enrollment' || intent.action === 'change_enrollment') {
        const observation = AppAccessEnrollmentObservationSchema.safeParse(result).data;
        const projected = observation ? { ...observation, hostingDeploymentId: current, issuerSupportsRegistration, clientId: binding.clientId, callback }
          : AppAccessGrantErrorSchema.safeParse(result).data;
        return projected ? { status: 200, body: projected } as const : { status: 503 } as const;
      }
      const schema = intent.action === 'list' ? AppAccessGrantPageSchema : intent.action === 'claim_delivery' ? AppAccessDeliveryClaimSchema : AppAccessInviteResultSchema;
      const projected = schema.safeParse(result).data ?? AppAccessGrantErrorSchema.safeParse(result).data;
      return projected ? { status: 200, body: projected } as const : { status: 503 } as const;
    } catch {
      return { status: 503 } as const;
    }
  };
}
