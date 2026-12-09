import { createHash } from 'node:crypto';
import type { ServiceBindingConsumerCommand } from '../packages/contracts/src/customer-hosting-commands.ts';
import { ServiceBindingCredentialSchema, ServiceBindingPeerResultSchema, signServiceBindingPeer,
  type ServiceBindingPeerIntent, type ServiceBindingPeerResult } from '../packages/contracts/src/service-binding-peer.ts';
import { openServiceBindingCredential } from '../packages/contracts/src/service-relay-crypto.ts';
import type { customerMarketplaceConnection } from './customer-marketplace-connection.ts';
import { applicationRealm, identityResponse, verifyRealmDiscovery } from './keycloak-application-realm.ts';
import { publicHttpsRequest } from './public-https.ts';

export type BindingCheckpoint = { scope: string; state: 'placing' | 'placed' | 'revoking' | 'revoked'; clientId?: string;
  placement?: { operationKey: string; deploymentId: string } };
export type BindingTransportInput = Omit<ServiceBindingConsumerCommand, 'action'>;
export function customerBindingScope({ installationId, requestId, approvalId, providerApiOrigin, callback, environment, target }: BindingTransportInput) {
  return createHash('sha256').update(JSON.stringify([installationId, requestId, approvalId, providerApiOrigin, callback,
    environment, target.teamId, target.id, target.projectId, target.workspaceId, ...(target.service ? [target.service] : [])])).digest('hex');
}

export function customerBindingTransport(marketplace: Pick<ReturnType<typeof customerMarketplaceConnection>, 'serviceRelayIdentity' | 'serviceBindingSigningKey'>,
  request = publicHttpsRequest(['GET', 'POST'])) {
  async function credentials(installationId: string) {
    const identity = await marketplace.serviceRelayIdentity();
    const keys = identity?.installationId === installationId && await marketplace.serviceBindingSigningKey(identity.credential);
    if (identity && keys) return { identity, privateKey: keys.privateKey };
  }

  async function send(input: BindingTransportInput, action: ServiceBindingPeerIntent['action'], privateKey: string) {
    const { approvalId, installationId, requestId, operationKey, callback, providerApiOrigin: origin } = input;
    const intent: ServiceBindingPeerIntent = { action, approvalId, consumerInstallationId: installationId, callback,
      expiresAt: new Date(Date.now() + 60_000).toISOString() };
    const proof = signServiceBindingPeer({ origin, requestId, operationKey, intent }, privateKey);
    const response = await request(origin + '/api/v2/bridge/service-bindings/' + encodeURIComponent(requestId) + '/reconcile', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(45_000),
      headers: { authorization: 'Bearer ' + proof, 'content-type': 'application/json', 'Idempotency-Key': operationKey },
      body: JSON.stringify(intent),
    });
    return { status: response.status, output: ServiceBindingPeerResultSchema.safeParse(await identityResponse(response, 20_480)).data };
  }

  async function open(input: BindingTransportInput, output: ServiceBindingPeerResult, auth: NonNullable<Awaited<ReturnType<typeof credentials>>>) {
    const { approvalId, requestId, callback } = input;
    if (!output.credentialEnvelope || !output.clientId || output.state !== 'placed') return;
    const credential = ServiceBindingCredentialSchema.safeParse(await openServiceBindingCredential(output.credentialEnvelope, auth.identity.keys)).data;
    if (!credential || credential.requestId !== requestId || credential.approvalId !== approvalId || credential.callback !== callback ||
        credential.configuration.OIDC_REDIRECT_URI !== callback || credential.configuration.OIDC_CLIENT_ID !== output.clientId) return;
    const { OIDC_ISSUER: issuer, OIDC_JWKS_URI: jwks } = credential.configuration;
    const realm = applicationRealm(issuer, input.controlPlaneIssuer);
    if (realm && issuer.startsWith('https://') && !new URL(realm.origin).port && jwks === realm.jwks && await verifyRealmDiscovery(realm, request)) {
      return credential.configuration;
    }
  }

  async function verifyApp(callback: string, issuer: string, clientId: string) {
    const response = await request(new URL('/login', callback).href, { redirect: 'manual', signal: AbortSignal.timeout(12_000) });
    await response.body?.cancel();
    const location = URL.parse(response.headers.get('location') ?? '');
    if (![302, 303, 307].includes(response.status) || !location ||
        location.origin + location.pathname !== issuer + '/protocol/openid-connect/auth' ||
        location.searchParams.get('client_id') !== clientId || location.searchParams.get('redirect_uri') !== callback ||
        !/^[A-Za-z0-9_-]{43}$/.test(location.searchParams.get('code_challenge') ?? '') || !location.searchParams.get('state') ||
        !location.searchParams.get('scope')?.split(' ').includes('openid') ||
        location.searchParams.get('code_challenge_method') !== 'S256' || location.searchParams.get('response_type') !== 'code') {
      throw new Error('The application did not confirm its reviewed sign-in path');
    }
  }

  return { credentials, send, open, verifyApp, request };
}
