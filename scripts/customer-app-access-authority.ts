import { randomBytes } from 'node:crypto';
import { readBoundedBody } from '../packages/api-contract/src/avatars.ts';
import { AppAccessAuthorityStateSchema, AppAccessDeliveryClaimSchema, AppAccessEnrollmentObservationSchema, AppAccessGrantErrorSchema, AppAccessGrantObservationSchema, AppAccessGrantPageSchema,
  AppAccessInviteResultSchema, appAccessAuthorityPath, appAccessAuthoritySignature, appAccessProofHeader,
  appAccessWindowMs, verifyAppAccessAuthoritySignature, type AppAccessGrantIntent } from '../packages/contracts/src/app-access-authority.ts';
import type { AppAccessWorkerCommand } from '../packages/contracts/src/customer-hosting-commands.ts';
import { bindingCallback, ServiceBindingCredentialSchema } from '../packages/contracts/src/service-binding-peer.ts';
import type { privateRailwayExecution } from '../apps/control-plane/src/private-railway-execution.ts';
import type { customerOpenBao } from './customer-openbao.ts';
import { customerBindingScope, type BindingCheckpoint } from './customer-binding-transport.ts';
import { publicHttpsRequest } from './public-https.ts';
import { applicationRealm, realmRegistrationAvailable } from './keycloak-application-realm.ts';

export function customerAppAccessAuthority(teamId: string, vault: Pick<ReturnType<typeof customerOpenBao>['identity'], 'read'>,
  verifyHosting: ReturnType<typeof privateRailwayExecution>['observeIdentity'], request = publicHttpsRequest(['GET', 'POST']), now = Date.now) {
  return async (input: AppAccessWorkerCommand, intent?: AppAccessGrantIntent, expectedHostingDeploymentId?: string) => {
    const { target, requestId, environment, callback, controlPlaneIssuer } = input;
    const redirect = bindingCallback(callback);
    if (target.teamId !== teamId || redirect?.protocol !== 'https:') return { status: 404 } as const;
    try {
      const [checkpoint, credential] = await Promise.all([vault.read<BindingCheckpoint>('state', requestId, environment),
        vault.read<unknown>('clients', requestId, environment)]);
      const placed = ServiceBindingCredentialSchema.shape.configuration.safeParse(credential.grant).data;
      const realm = placed && applicationRealm(placed.OIDC_ISSUER, controlPlaneIssuer);
      if (!placed || !checkpoint.grant || checkpoint.grant.scope !== customerBindingScope(input) ||
          checkpoint.grant.state !== 'placed' || checkpoint.grant.clientId !== placed.OIDC_CLIENT_ID ||
          placed.OIDC_REDIRECT_URI !== callback || !realm) return { status: 409 } as const;
      const current = await verifyHosting(target, environment, callback);
      if ((intent?.action === 'revoke_grant' || intent?.action === 'change_enrollment') &&
          (!expectedHostingDeploymentId || current !== expectedHostingDeploymentId)) return { status: 409 } as const;
      const registrationRelevant = intent?.action === 'inspect_enrollment' || intent?.action === 'change_enrollment' && intent.mode === 'public';
      const issuerSupportsRegistration = registrationRelevant && await realmRegistrationAvailable(realm, request).catch(() => false);
      if (intent?.action === 'change_enrollment' && intent.mode === 'public' && !issuerSupportsRegistration) {
        return { status: 200, body: { error: 'unsupported' } } as const;
      }
      const binding = { issuer: placed.OIDC_ISSUER, clientId: placed.OIDC_CLIENT_ID, callback };
      const attempt = { ...(intent ?? { action: 'read' }), nonce: randomBytes(32).toString('base64url'),
        expiresAt: new Date(now() + appAccessWindowMs).toISOString() };
      const body = JSON.stringify(attempt);
      const response = await request(new URL(appAccessAuthorityPath, redirect).href, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { 'content-type': 'application/json', [appAccessProofHeader]: appAccessAuthoritySignature(placed.OIDC_CLIENT_SECRET, binding, attempt, 'request', body) },
        body,
      });
      if (!response.ok || response.redirected || response.headers.get('content-type')?.split(';')[0] !== 'application/json') {
        await response.body?.cancel();
        return !intent && response.status === 404 && !response.redirected && current === await verifyHosting(target, environment, callback)
          ? { status: 200, body: { state: 'unsupported', issuer: binding.issuer } } as const
          : { status: 503 } as const;
      }
      const bytes = await readBoundedBody(response.body, 16_384);
      if (!bytes) return { status: 503 } as const;
      const payload = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      const confirmed = verifyAppAccessAuthoritySignature(placed.OIDC_CLIENT_SECRET, binding, attempt, 'response', payload,
        response.headers.get(appAccessProofHeader), now());
      if (!confirmed || current !== await verifyHosting(target, environment, callback)) return { status: 503 } as const;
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
